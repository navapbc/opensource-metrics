import { describe, expect, it } from "vitest";
import {
  fetchRepoData,
  makeThrottleHandlers,
  resolveToken,
  type GraphQLFn,
} from "./fetch.ts";
import {
  initialState,
  type GqlConnection,
  type GqlIssueNode,
  type GqlPRNode,
} from "../src/lib/github-graphql.ts";

// A fixed injected clock keeps runs deterministic.
const NOW = new Date("2026-07-01T06:00:00Z").getTime();

type EventNode = {
  author: { login: string; __typename: string; avatarUrl: string } | null;
  createdAt: string;
};

const gqlActor = (login: string, typename = "User") => ({
  login,
  __typename: typename,
  avatarUrl: `https://a/${login}`,
});

function events(
  nodes: EventNode[] = [],
  hasNextPage = false,
  endCursor: string | null = null,
): GqlConnection<EventNode> {
  return { pageInfo: { hasNextPage, endCursor }, nodes };
}

function prNode(number: number, overrides: Partial<GqlPRNode> = {}): GqlPRNode {
  return {
    number,
    title: `PR ${number}`,
    url: `https://github.com/o/r/pull/${number}`,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-06-10T00:00:00Z",
    mergedAt: null,
    closedAt: null,
    state: "OPEN",
    isCrossRepository: true,
    author: gqlActor(`user${number}`),
    mergedBy: null,
    headRepository: { isFork: true },
    reviews: events(),
    comments: events(),
    ...overrides,
  };
}

function prPage(nodes: GqlPRNode[], hasNextPage: boolean, endCursor: string | null) {
  return { repository: { pullRequests: { pageInfo: { hasNextPage, endCursor }, nodes } } };
}
function issuePage(nodes: GqlIssueNode[], hasNextPage: boolean, endCursor: string | null) {
  return { repository: { issues: { pageInfo: { hasNextPage, endCursor }, nodes } } };
}
const emptyIssues = issuePage([], false, null);

const baseOpts = { owner: "o", name: "r", now: NOW };

describe("fetchRepoData — backfill", () => {
  it("assembles a multi-page PR history (happy path)", async () => {
    const graphql: GraphQLFn = (async (query: string, vars: Record<string, unknown>) => {
      if (query.includes("pullRequests(")) {
        if (vars.after == null) return prPage([prNode(1), prNode(2)], true, "c1");
        if (vars.after === "c1") return prPage([prNode(3)], false, null);
      }
      if (query.includes("issues(")) return emptyIssues;
      throw new Error(`unexpected query: ${query.slice(0, 40)}`);
    }) as GraphQLFn;

    const result = await fetchRepoData(graphql, {
      ...baseOpts,
      state: initialState("o/r"),
    });

    expect(result.prs.map((p) => p.number)).toEqual([1, 2, 3]);
    expect(result.issues).toHaveLength(0);
    expect(result.state.backfillComplete).toBe(true);
    // Both connections exhausted => cursors cleared and watermark set to now.
    expect(result.state.endCursor).toEqual({ prs: null, issues: null });
    expect(result.state.updatedAtWatermark).toBe(new Date(NOW).toISOString());
  });

  it("resolves nested review overflow with a follow-up query (no truncation)", async () => {
    const graphql: GraphQLFn = (async (query: string, vars: Record<string, unknown>) => {
      if (query.includes("pullRequests(")) {
        return prPage(
          [prNode(1, { reviews: events([{ author: gqlActor("a"), createdAt: "2026-06-01T00:00:00Z" }], true, "r1") })],
          false,
          null,
        );
      }
      if (query.includes("pullRequest(number")) {
        // Overflow follow-up for PR #1's reviews.
        expect(vars.number).toBe(1);
        expect(vars.reviewsAfter).toBe("r1");
        return {
          repository: {
            pullRequest: {
              reviews: events([{ author: gqlActor("b"), createdAt: "2026-06-02T00:00:00Z" }], false, null),
              comments: events(),
            },
          },
        };
      }
      if (query.includes("issues(")) return emptyIssues;
      throw new Error(`unexpected query: ${query.slice(0, 40)}`);
    }) as GraphQLFn;

    const result = await fetchRepoData(graphql, { ...baseOpts, state: initialState("o/r") });
    expect(result.prs[0].reviews.map((r) => r.author?.login)).toEqual(["a", "b"]);
  });

  it("handles a null author without crashing", async () => {
    const graphql: GraphQLFn = (async (query: string) => {
      if (query.includes("pullRequests(")) {
        return prPage([prNode(1, { author: null })], false, null);
      }
      if (query.includes("issues(")) return emptyIssues;
      throw new Error("unexpected");
    }) as GraphQLFn;

    const result = await fetchRepoData(graphql, { ...baseOpts, state: initialState("o/r") });
    expect(result.prs[0].author).toBeNull();
  });

  it("checkpoints on budget and resumes from the persisted cursor", async () => {
    const graphql: GraphQLFn = (async (query: string, vars: Record<string, unknown>) => {
      if (query.includes("pullRequests(")) {
        if (vars.after == null) return prPage([prNode(1), prNode(2)], true, "c1");
        if (vars.after === "c1") return prPage([prNode(3)], false, null);
      }
      if (query.includes("issues(")) return emptyIssues;
      throw new Error("unexpected");
    }) as GraphQLFn;

    // Run 1: budget of 1 page — stops with more PR pages remaining.
    const run1 = await fetchRepoData(graphql, {
      ...baseOpts,
      state: initialState("o/r"),
      maxPagesPerRun: 1,
    });
    expect(run1.prStop).toBe("budget");
    expect(run1.state.backfillComplete).toBe(false);
    expect(run1.state.endCursor.prs).toBe("c1");
    expect(run1.prs.map((p) => p.number)).toEqual([1, 2]);

    // Run 2: resumes from "c1", exhausts, flips backfillComplete.
    const run2 = await fetchRepoData(graphql, {
      ...baseOpts,
      state: run1.state,
      maxPagesPerRun: 1,
    });
    expect(run2.prs.map((p) => p.number)).toEqual([3]);
    expect(run2.state.backfillComplete).toBe(true);
    expect(run2.state.runCount).toBe(2);
  });
});

describe("fetchRepoData — incremental", () => {
  it("fetches only items newer than the watermark and stops at older ones", async () => {
    const graphql: GraphQLFn = (async (query: string) => {
      if (query.includes("pullRequests(")) {
        expect(query).toContain("UPDATED_AT");
        // DESC order: newest first, then one older than the watermark.
        return prPage(
          [
            prNode(10, { updatedAt: "2026-06-20T00:00:00Z" }),
            prNode(9, { updatedAt: "2026-05-01T00:00:00Z" }),
          ],
          true,
          "c1",
        );
      }
      if (query.includes("issues(")) return issuePage([], false, null);
      throw new Error("unexpected");
    }) as GraphQLFn;

    const state = {
      ...initialState("o/r"),
      backfillComplete: true,
      updatedAtWatermark: "2026-06-01T00:00:00Z",
    };
    const result = await fetchRepoData(graphql, { ...baseOpts, state });

    // #9 is older than the (watermark - skew) cutoff, so pagination stops.
    expect(result.prs.map((p) => p.number)).toEqual([10]);
    expect(result.prStop).toBe("caught-up");
    expect(result.state.updatedAtWatermark).toBe(new Date(NOW).toISOString());
  });
});

describe("resolveToken", () => {
  it("prefers the fine-grained PAT (5,000/hr)", () => {
    expect(resolveToken({ METRICS_FETCH_TOKEN: "x", GITHUB_TOKEN: "y" })).toEqual({
      token: "x",
      source: "METRICS_FETCH_TOKEN",
      hourlyLimit: 5000,
    });
  });

  it("falls back to GITHUB_TOKEN (1,000/hr)", () => {
    expect(resolveToken({ GITHUB_TOKEN: "y" }).source).toBe("GITHUB_TOKEN");
    expect(resolveToken({ GITHUB_TOKEN: "y" }).hourlyLimit).toBe(1000);
  });

  it("throws when no token is present", () => {
    expect(() => resolveToken({})).toThrowError(/no github token/i);
  });
});

describe("makeThrottleHandlers", () => {
  it("retries a rate limit up to the bound, then gives up", () => {
    const { onRateLimit, onSecondaryRateLimit } = makeThrottleHandlers(3);
    expect(onRateLimit(1, {}, {}, 0)).toBe(true);
    expect(onRateLimit(1, {}, {}, 2)).toBe(true);
    expect(onRateLimit(1, {}, {}, 3)).toBe(false);
    // A secondary rate limit is a retry, not a hard failure.
    expect(onSecondaryRateLimit(1, {}, {}, 0)).toBe(true);
  });
});
