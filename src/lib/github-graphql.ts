// GraphQL query documents + pure normalization/pagination helpers for the
// fetch layer. Everything here is side-effect-free and testable without a
// network: the orchestrator (scripts/fetch.ts) injects a `graphql()` primitive.
//
// Design notes:
// - We hand-roll pagination (both the outer PR/issue connection and nested
//   review/comment overflow) so a resumable, budget-limited backfill can
//   checkpoint between pages. Auto-pagination plugins can't checkpoint.
// - The `issues` connection excludes pull requests by definition (unlike the
//   REST issues endpoint), so PRs never leak into the issue set.
// - Backfill crawls a FIXED frontier ordered by CREATED_AT ASC, so activity on
//   old items can't push the frontier ahead indefinitely (convergence, D5).
//   Incremental refresh orders by UPDATED_AT DESC and stops at the watermark.

import type {
  RawActor,
  RawEvent,
  RawIssue,
  RawPR,
  FetchState,
} from "../types.ts";

export const OUTER_PAGE_SIZE = 25;
export const NESTED_PAGE_SIZE = 20;
/** Overlap subtracted from the watermark to absorb clock skew on incremental. */
export const WATERMARK_SKEW_MS = 5 * 60 * 1000;

const EVENT_FIELDS = `author { login __typename avatarUrl } createdAt`;

const PR_NODE_FIELDS = `
  number
  title
  url
  createdAt
  updatedAt
  mergedAt
  closedAt
  state
  isCrossRepository
  author { login __typename avatarUrl }
  mergedBy { login }
  headRepository { isFork }
  reviews(first: ${NESTED_PAGE_SIZE}) {
    pageInfo { hasNextPage endCursor }
    nodes { ${EVENT_FIELDS} }
  }
  comments(first: ${NESTED_PAGE_SIZE}) {
    pageInfo { hasNextPage endCursor }
    nodes { ${EVENT_FIELDS} }
  }
`;

const ISSUE_NODE_FIELDS = `
  number
  title
  url
  createdAt
  updatedAt
  closedAt
  state
  author { login __typename avatarUrl }
  labels(first: 20) { nodes { name } }
  comments(first: ${NESTED_PAGE_SIZE}) {
    pageInfo { hasNextPage endCursor }
    nodes { ${EVENT_FIELDS} }
  }
`;

function outerQuery(
  connection: "pullRequests" | "issues",
  fields: string,
  orderField: "CREATED_AT" | "UPDATED_AT",
  direction: "ASC" | "DESC",
): string {
  return `
    query($owner: String!, $name: String!, $pageSize: Int!, $after: String) {
      repository(owner: $owner, name: $name) {
        ${connection}(
          first: $pageSize
          after: $after
          orderBy: { field: ${orderField}, direction: ${direction} }
        ) {
          pageInfo { hasNextPage endCursor }
          nodes { ${fields} }
        }
      }
    }
  `;
}

export const PR_BACKFILL_QUERY = outerQuery(
  "pullRequests",
  PR_NODE_FIELDS,
  "CREATED_AT",
  "ASC",
);
export const PR_INCREMENTAL_QUERY = outerQuery(
  "pullRequests",
  PR_NODE_FIELDS,
  "UPDATED_AT",
  "DESC",
);
export const ISSUE_BACKFILL_QUERY = outerQuery(
  "issues",
  ISSUE_NODE_FIELDS,
  "CREATED_AT",
  "ASC",
);
export const ISSUE_INCREMENTAL_QUERY = outerQuery(
  "issues",
  ISSUE_NODE_FIELDS,
  "UPDATED_AT",
  "DESC",
);

/** Follow-up query for a single PR's overflowing reviews/comments. */
export const PR_NESTED_OVERFLOW_QUERY = `
  query($owner: String!, $name: String!, $number: Int!, $reviewsAfter: String, $commentsAfter: String, $pageSize: Int!) {
    repository(owner: $owner, name: $name) {
      pullRequest(number: $number) {
        reviews(first: $pageSize, after: $reviewsAfter) {
          pageInfo { hasNextPage endCursor }
          nodes { ${EVENT_FIELDS} }
        }
        comments(first: $pageSize, after: $commentsAfter) {
          pageInfo { hasNextPage endCursor }
          nodes { ${EVENT_FIELDS} }
        }
      }
    }
  }
`;

/** Follow-up query for a single issue's overflowing comments. */
export const ISSUE_NESTED_OVERFLOW_QUERY = `
  query($owner: String!, $name: String!, $number: Int!, $commentsAfter: String, $pageSize: Int!) {
    repository(owner: $owner, name: $name) {
      issue(number: $number) {
        comments(first: $pageSize, after: $commentsAfter) {
          pageInfo { hasNextPage endCursor }
          nodes { ${EVENT_FIELDS} }
        }
      }
    }
  }
`;

// ---------------------------------------------------------------------------
// GraphQL response shapes (loose — only the fields we request)
// ---------------------------------------------------------------------------

interface GqlActor {
  login: string;
  __typename: string;
  avatarUrl: string;
}
interface GqlEventNode {
  author: GqlActor | null;
  createdAt: string;
}
export interface GqlPageInfo {
  hasNextPage: boolean;
  endCursor: string | null;
}
export interface GqlConnection<T> {
  pageInfo: GqlPageInfo;
  nodes: T[];
}
export interface GqlPRNode {
  number: number;
  title: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  state: "OPEN" | "CLOSED" | "MERGED";
  isCrossRepository: boolean;
  author: GqlActor | null;
  mergedBy: { login: string } | null;
  headRepository: { isFork: boolean } | null;
  reviews: GqlConnection<GqlEventNode>;
  comments: GqlConnection<GqlEventNode>;
}
export interface GqlIssueNode {
  number: number;
  title: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  state: "OPEN" | "CLOSED";
  author: GqlActor | null;
  labels: { nodes: { name: string }[] };
  comments: GqlConnection<GqlEventNode>;
}

// ---------------------------------------------------------------------------
// Normalization (GraphQL node -> Raw* contract)
// ---------------------------------------------------------------------------

export function normalizeActor(actor: GqlActor | null): RawActor | null {
  if (actor == null) return null;
  return {
    login: actor.login,
    typename: actor.__typename,
    avatarUrl: actor.avatarUrl,
  };
}

export function normalizeEvent(node: GqlEventNode): RawEvent {
  return { author: normalizeActor(node.author), createdAt: node.createdAt };
}

export function normalizePRNode(node: GqlPRNode): RawPR {
  const author = normalizeActor(node.author);
  const selfMerged =
    node.mergedAt != null &&
    node.mergedBy != null &&
    author != null &&
    node.mergedBy.login === author.login;
  return {
    number: node.number,
    title: node.title,
    url: node.url,
    author,
    createdAt: node.createdAt,
    mergedAt: node.mergedAt,
    closedAt: node.closedAt,
    state: node.state,
    isCrossRepository: node.isCrossRepository,
    headRepositoryIsFork: node.headRepository?.isFork ?? null,
    headRepositoryExists: node.headRepository != null,
    selfMerged,
    reviews: node.reviews.nodes.map(normalizeEvent),
    comments: node.comments.nodes.map(normalizeEvent),
  };
}

export function normalizeIssueNode(node: GqlIssueNode): RawIssue {
  return {
    number: node.number,
    title: node.title,
    url: node.url,
    author: normalizeActor(node.author),
    createdAt: node.createdAt,
    closedAt: node.closedAt,
    state: node.state,
    labels: node.labels.nodes.map((l) => l.name),
    comments: node.comments.nodes.map(normalizeEvent),
  };
}

// ---------------------------------------------------------------------------
// Upsert / merge (resume must not double-count; upsert by repo + number)
// ---------------------------------------------------------------------------

/**
 * Merge a freshly fetched batch into an existing set, keyed by `number`.
 * Incoming items replace existing ones with the same number; the result is
 * sorted ascending by number for deterministic output.
 */
export function upsertByNumber<T extends { number: number }>(
  existing: T[],
  incoming: T[],
): T[] {
  const byNumber = new Map<number, T>();
  for (const item of existing) byNumber.set(item.number, item);
  for (const item of incoming) byNumber.set(item.number, item);
  return [...byNumber.values()].sort((a, b) => a.number - b.number);
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export function initialState(repo: string): FetchState {
  return {
    repo,
    endCursor: { prs: null, issues: null },
    updatedAtWatermark: null,
    backfillComplete: false,
    prsBackfillDone: false,
    issuesBackfillDone: false,
    runCount: 0,
    lastRunAt: null,
  };
}

/** ISO timestamp watermark minus the skew overlap, for incremental cutoff. */
export function watermarkCutoff(watermark: string | null): number {
  if (watermark == null) return -Infinity;
  return new Date(watermark).getTime() - WATERMARK_SKEW_MS;
}
