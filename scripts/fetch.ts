// GitHub fetch orchestration: full + incremental PR/issue history with nested
// reviews/comments, within rate limits, resumably.
//
// The core `fetchRepoData` takes an injected `graphql()` primitive so it is
// fully testable without a network. `createGraphQLClient` wires the real
// Octokit with throttling + retry plugins (concurrency 1); that wiring is
// exercised by the Unit 6 workflow dry run, not unit tests.

import {
  ISSUE_BACKFILL_QUERY,
  ISSUE_INCREMENTAL_QUERY,
  ISSUE_NESTED_OVERFLOW_QUERY,
  NESTED_PAGE_SIZE,
  OUTER_PAGE_SIZE,
  PR_BACKFILL_QUERY,
  PR_INCREMENTAL_QUERY,
  PR_NESTED_OVERFLOW_QUERY,
  normalizeEvent,
  normalizeIssueNode,
  normalizePRNode,
  watermarkCutoff,
  type GqlConnection,
  type GqlIssueNode,
  type GqlPRNode,
} from "../src/lib/github-graphql.ts";
import type { FetchState, RawIssue, RawPR } from "../src/types.ts";

export type GraphQLFn = <T = unknown>(
  query: string,
  vars: Record<string, unknown>,
) => Promise<T>;

export interface FetchOptions {
  owner: string;
  name: string;
  state: FetchState;
  /** Injected clock (ms since epoch) so runs are deterministic in tests. */
  now: number;
  /**
   * Budget cap: max outer pages per connection per run. When hit during
   * backfill, the run checkpoints (endCursor persisted, backfillComplete stays
   * false). Undefined = crawl until exhausted.
   */
  maxPagesPerRun?: number;
  outerPageSize?: number;
  nestedPageSize?: number;
}

export interface FetchResult {
  /** Items fetched this run (caller upserts into committed raw history). */
  prs: RawPR[];
  issues: RawIssue[];
  /** Advanced fetch state to persist. */
  state: FetchState;
  /** Whether the connections exhausted, checkpointed on budget, or caught up. */
  prStop: OuterStop;
  issueStop: OuterStop;
}

type OuterStop = "exhausted" | "budget" | "caught-up";

interface OuterResult<T> {
  items: T[];
  endCursor: string | null;
  stop: OuterStop;
}

/**
 * Paginate one outer connection (PRs or issues), normalizing each node and
 * resolving any nested review/comment overflow. In incremental mode a
 * `cutoffMs` stops pagination once nodes older than the watermark are reached.
 */
async function paginateOuter<TNode extends { updatedAt: string }, TRaw>(opts: {
  graphql: GraphQLFn;
  query: string;
  owner: string;
  name: string;
  pageSize: number;
  startCursor: string | null;
  maxPages: number | undefined;
  extract: (data: unknown) => GqlConnection<TNode>;
  normalize: (node: TNode) => TRaw;
  resolveOverflow: (raw: TRaw, node: TNode) => Promise<TRaw>;
  cutoffMs: number | undefined;
}): Promise<OuterResult<TRaw>> {
  let cursor = opts.startCursor;
  let pages = 0;
  const items: TRaw[] = [];

  while (true) {
    const data = await opts.graphql(opts.query, {
      owner: opts.owner,
      name: opts.name,
      pageSize: opts.pageSize,
      after: cursor,
    });
    const conn = opts.extract(data);

    let caughtUp = false;
    for (const node of conn.nodes) {
      if (
        opts.cutoffMs !== undefined &&
        new Date(node.updatedAt).getTime() <= opts.cutoffMs
      ) {
        // Ordered UPDATED_AT DESC: once we reach the watermark, everything
        // after is already known. Stop.
        caughtUp = true;
        break;
      }
      items.push(await opts.resolveOverflow(opts.normalize(node), node));
    }
    if (caughtUp) return { items, endCursor: null, stop: "caught-up" };

    pages += 1;
    cursor = conn.pageInfo.endCursor;
    if (!conn.pageInfo.hasNextPage) {
      return { items, endCursor: null, stop: "exhausted" };
    }
    if (opts.maxPages !== undefined && pages >= opts.maxPages) {
      // Budget checkpoint: persist the resume cursor, backfill NOT complete.
      return { items, endCursor: cursor, stop: "budget" };
    }
  }
}

async function resolvePROverflow(
  graphql: GraphQLFn,
  owner: string,
  name: string,
  nestedPageSize: number,
  raw: RawPR,
  node: GqlPRNode,
): Promise<RawPR> {
  let reviewsAfter = node.reviews.pageInfo.hasNextPage
    ? node.reviews.pageInfo.endCursor
    : null;
  let commentsAfter = node.comments.pageInfo.hasNextPage
    ? node.comments.pageInfo.endCursor
    : null;

  while (reviewsAfter != null || commentsAfter != null) {
    const data = await graphql<{
      repository: {
        pullRequest: Pick<GqlPRNode, "reviews" | "comments">;
      };
    }>(PR_NESTED_OVERFLOW_QUERY, {
      owner,
      name,
      number: node.number,
      reviewsAfter,
      commentsAfter,
      pageSize: nestedPageSize,
    });
    const pr = data.repository.pullRequest;
    // Only merge the connection we are still paginating; a finished connection
    // is re-fetched from the start by the shared query but intentionally ignored.
    if (reviewsAfter != null) {
      raw.reviews.push(...pr.reviews.nodes.map(normalizeEvent));
      reviewsAfter = pr.reviews.pageInfo.hasNextPage
        ? pr.reviews.pageInfo.endCursor
        : null;
    }
    if (commentsAfter != null) {
      raw.comments.push(...pr.comments.nodes.map(normalizeEvent));
      commentsAfter = pr.comments.pageInfo.hasNextPage
        ? pr.comments.pageInfo.endCursor
        : null;
    }
  }
  return raw;
}

async function resolveIssueOverflow(
  graphql: GraphQLFn,
  owner: string,
  name: string,
  nestedPageSize: number,
  raw: RawIssue,
  node: GqlIssueNode,
): Promise<RawIssue> {
  let commentsAfter = node.comments.pageInfo.hasNextPage
    ? node.comments.pageInfo.endCursor
    : null;
  while (commentsAfter != null) {
    const data = await graphql<{
      repository: { issue: Pick<GqlIssueNode, "comments"> };
    }>(ISSUE_NESTED_OVERFLOW_QUERY, {
      owner,
      name,
      number: node.number,
      commentsAfter,
      pageSize: nestedPageSize,
    });
    const issue = data.repository.issue;
    raw.comments.push(...issue.comments.nodes.map(normalizeEvent));
    commentsAfter = issue.comments.pageInfo.hasNextPage
      ? issue.comments.pageInfo.endCursor
      : null;
  }
  return raw;
}

/**
 * Fetch a slice of PR + issue history for one run. Backfill (state.
 * backfillComplete === false) crawls the CREATED_AT-ASC frontier from the
 * persisted cursors; once both connections exhaust in the same run,
 * backfillComplete flips true. After that, runs are incremental
 * (UPDATED_AT DESC, stopping at the watermark) and upsert by number.
 */
export async function fetchRepoData(
  graphql: GraphQLFn,
  options: FetchOptions,
): Promise<FetchResult> {
  const {
    owner,
    name,
    state,
    now,
    maxPagesPerRun,
    outerPageSize = OUTER_PAGE_SIZE,
    nestedPageSize = NESTED_PAGE_SIZE,
  } = options;

  const incremental = state.backfillComplete;
  const cutoffMs = incremental
    ? watermarkCutoff(state.updatedAtWatermark)
    : undefined;

  // Incremental runs are bounded by the watermark cutoff, not a page budget:
  // applying maxPagesPerRun here would advance the watermark past unfetched
  // (still-newer-than-watermark) pages and silently drop those updates. Only
  // the initial backfill uses the page budget.
  const effectiveMaxPages = incremental ? undefined : maxPagesPerRun;

  // During backfill, skip a connection whose backfill already exhausted so we
  // don't re-crawl it from the start while the other connection catches up.
  const skipPrs = !incremental && state.prsBackfillDone;
  const skipIssues = !incremental && state.issuesBackfillDone;
  const alreadyDone: OuterResult<never> = { items: [], endCursor: null, stop: "exhausted" };

  const prResult = skipPrs
    ? (alreadyDone as OuterResult<RawPR>)
    : await paginateOuter<GqlPRNode, RawPR>({
        graphql,
        query: incremental ? PR_INCREMENTAL_QUERY : PR_BACKFILL_QUERY,
        owner,
        name,
        pageSize: outerPageSize,
        startCursor: incremental ? null : state.endCursor.prs,
        maxPages: effectiveMaxPages,
        extract: (data) =>
          (data as { repository: { pullRequests: GqlConnection<GqlPRNode> } })
            .repository.pullRequests,
        normalize: normalizePRNode,
        resolveOverflow: (raw, node) =>
          resolvePROverflow(graphql, owner, name, nestedPageSize, raw, node),
        cutoffMs,
      });

  const issueResult = skipIssues
    ? (alreadyDone as OuterResult<RawIssue>)
    : await paginateOuter<GqlIssueNode, RawIssue>({
        graphql,
        query: incremental ? ISSUE_INCREMENTAL_QUERY : ISSUE_BACKFILL_QUERY,
        owner,
        name,
        pageSize: outerPageSize,
        startCursor: incremental ? null : state.endCursor.issues,
        maxPages: effectiveMaxPages,
        // The GraphQL `issues` connection excludes pull requests by definition.
        extract: (data) =>
          (data as { repository: { issues: GqlConnection<GqlIssueNode> } })
            .repository.issues,
        normalize: normalizeIssueNode,
        resolveOverflow: (raw, node) =>
          resolveIssueOverflow(graphql, owner, name, nestedPageSize, raw, node),
        cutoffMs,
      });

  // Per-connection completion is persisted so an exhausted connection stays
  // done across resumable runs. Overall backfill is the AND of both.
  const prsBackfillDone =
    incremental || state.prsBackfillDone || prResult.stop === "exhausted";
  const issuesBackfillDone =
    incremental || state.issuesBackfillDone || issueResult.stop === "exhausted";
  const backfillComplete = prsBackfillDone && issuesBackfillDone;

  const nowIso = new Date(now).toISOString();
  const nextState: FetchState = {
    repo: `${owner}/${name}`,
    endCursor: {
      prs: prsBackfillDone ? null : prResult.endCursor,
      issues: issuesBackfillDone ? null : issueResult.endCursor,
    },
    // Advance the watermark to now only once fully backfilled.
    updatedAtWatermark: backfillComplete ? nowIso : state.updatedAtWatermark,
    backfillComplete,
    prsBackfillDone,
    issuesBackfillDone,
    runCount: state.runCount + 1,
    lastRunAt: nowIso,
  };

  return {
    prs: prResult.items,
    issues: issueResult.items,
    state: nextState,
    prStop: prResult.stop,
    issueStop: issueResult.stop,
  };
}

// ---------------------------------------------------------------------------
// Auth + Octokit wiring (not unit-tested; exercised by the Unit 6 dry run)
// ---------------------------------------------------------------------------

export interface ResolvedToken {
  token: string;
  source: "METRICS_FETCH_TOKEN" | "GITHUB_TOKEN";
  /** Approximate hourly request budget for logging. */
  hourlyLimit: number;
}

/**
 * Prefer the fine-grained PAT secret (5,000 req/hr) and fall back to the
 * workflow GITHUB_TOKEN (1,000 req/hr per repo) with a logged warning (D3).
 */
export function resolveToken(
  env: Record<string, string | undefined>,
): ResolvedToken {
  if (env.METRICS_FETCH_TOKEN) {
    return {
      token: env.METRICS_FETCH_TOKEN,
      source: "METRICS_FETCH_TOKEN",
      hourlyLimit: 5000,
    };
  }
  if (env.GITHUB_TOKEN) {
    return {
      token: env.GITHUB_TOKEN,
      source: "GITHUB_TOKEN",
      hourlyLimit: 1000,
    };
  }
  throw new Error(
    "No GitHub token found: set METRICS_FETCH_TOKEN (preferred) or GITHUB_TOKEN.",
  );
}

/**
 * Throttle handlers per GitHub guidance: return true to retry (bounded), so a
 * secondary rate limit is a retry, not a hard failure.
 */
export function makeThrottleHandlers(maxRetries = 3) {
  return {
    onRateLimit: (
      _retryAfter: number,
      _options: unknown,
      _octokit: unknown,
      retryCount: number,
    ) => retryCount < maxRetries,
    onSecondaryRateLimit: (
      _retryAfter: number,
      _options: unknown,
      _octokit: unknown,
      retryCount: number,
    ) => retryCount < maxRetries,
  };
}

/** Build a rate-limit-aware GraphQL client (concurrency 1). */
export async function createGraphQLClient(token: string): Promise<GraphQLFn> {
  const { Octokit } = await import("octokit");
  const { throttling } = await import("@octokit/plugin-throttling");
  const { retry } = await import("@octokit/plugin-retry");

  const ThrottledOctokit = Octokit.plugin(throttling, retry);
  const octokit = new ThrottledOctokit({
    auth: token,
    throttle: makeThrottleHandlers(),
  });

  return (query, vars) => octokit.graphql(query, vars) as Promise<never>;
}
