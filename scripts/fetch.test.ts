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

function issueNode(number: number, overrides: Partial<GqlIssueNode> = {}): GqlIssueNode {
  return {
    number,
    title: `Issue ${number}`,
    url: `https://github.com/o/r/issues/${number}`,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-06-10T00:00:00Z",
    closedAt: null,
    state: "OPEN",
    author: gqlActor(`reporter${number}`),
    labels: { nodes: [] },
    comments: events(),
    ...overrides,
  };
}

describe("fetchRepoData — nested overflow", () => {
  it("resolves PR review AND comment overflow simultaneously without duplicating events", async () => {
    const graphql: GraphQLFn = (async (query: string, vars: Record<string, unknown>) => {
      if (query.includes("pullRequests(")) {
        return prPage(
          [
            prNode(1, {
              reviews: events([{ author: gqlActor("r1"), createdAt: "2026-06-01T00:00:00Z" }], true, "rc1"),
              comments: events([{ author: gqlActor("c1"), createdAt: "2026-06-01T00:00:00Z" }], true, "cc1"),
            }),
          ],
          false,
          null,
        );
      }
      if (query.includes("pullRequest(number")) {
        // Reviews finish this page; comments still have one more.
        expect(vars.reviewsAfter).toBe("rc1");
        return {
          repository: {
            pullRequest: {
              reviews: events([{ author: gqlActor("r2"), createdAt: "2026-06-02T00:00:00Z" }], false, null),
              comments: events([{ author: gqlActor("c2"), createdAt: "2026-06-02T00:00:00Z" }], false, null),
            },
          },
        };
      }
      if (query.includes("issues(")) return emptyIssues;
      throw new Error("unexpected");
    }) as GraphQLFn;

    const result = await fetchRepoData(graphql, { ...baseOpts, state: initialState("o/r") });
    // Each connection assembled exactly its two events — no duplicate first page.
    expect(result.prs[0].reviews.map((r) => r.author?.login)).toEqual(["r1", "r2"]);
    expect(result.prs[0].comments.map((c) => c.author?.login)).toEqual(["c1", "c2"]);
  });

  it("resolves issue comment overflow with a follow-up query", async () => {
    const graphql: GraphQLFn = (async (query: string, vars: Record<string, unknown>) => {
      if (query.includes("pullRequests(")) return prPage([], false, null);
      if (query.includes("issue(number")) {
        expect(vars.commentsAfter).toBe("ic1");
        return {
          repository: {
            issue: {
              comments: events([{ author: gqlActor("late"), createdAt: "2026-06-03T00:00:00Z" }], false, null),
            },
          },
        };
      }
      if (query.includes("issues(")) {
        return issuePage(
          [issueNode(5, { comments: events([{ author: gqlActor("early"), createdAt: "2026-06-02T00:00:00Z" }], true, "ic1") })],
          false,
          null,
        );
      }
      throw new Error("unexpected");
    }) as GraphQLFn;

    const result = await fetchRepoData(graphql, { ...baseOpts, state: initialState("o/r") });
    expect(result.issues[0].comments.map((c) => c.author?.login)).toEqual(["early", "late"]);
  });
});

describe("fetchRepoData — incremental", () => {
  it("ignores the page budget so it never advances the watermark past unfetched pages", async () => {
    let prQueries = 0;
    const graphql: GraphQLFn = (async (query: string, vars: Record<string, unknown>) => {
      if (query.includes("pullRequests(")) {
        prQueries += 1;
        if (vars.after == null) {
          return prPage([prNode(10, { updatedAt: "2026-06-20T00:00:00Z" })], true, "c1");
        }
        // Second page contains a newer item then one older than the watermark.
        return prPage(
          [
            prNode(11, { updatedAt: "2026-06-15T00:00:00Z" }),
            prNode(9, { updatedAt: "2026-05-01T00:00:00Z" }),
          ],
          true,
          "c2",
        );
      }
      if (query.includes("issues(")) return issuePage([], false, null);
      throw new Error("unexpected");
    }) as GraphQLFn;

    const state = {
      ...initialState("o/r"),
      backfillComplete: true,
      prsBackfillDone: true,
      issuesBackfillDone: true,
      updatedAtWatermark: "2026-06-01T00:00:00Z",
    };
    // Budget of 1 must NOT truncate the incremental crawl (the P1 data-loss bug).
    const result = await fetchRepoData(graphql, { ...baseOpts, state, maxPagesPerRun: 1 });

    expect(prQueries).toBe(2); // paginated past the budget to the watermark
    expect(result.prs.map((p) => p.number)).toEqual([10, 11]);
    expect(result.prStop).toBe("caught-up");
  });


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
