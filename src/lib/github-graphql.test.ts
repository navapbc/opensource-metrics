import { describe, expect, it } from "vitest";
import {
  initialState,
  normalizeIssueNode,
  normalizePRNode,
  upsertByNumber,
  watermarkCutoff,
  WATERMARK_SKEW_MS,
  type GqlConnection,
  type GqlIssueNode,
  type GqlPRNode,
} from "./github-graphql.ts";

function emptyEvents(): GqlConnection<never> {
  return { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] };
}

function prNode(overrides: Partial<GqlPRNode> = {}): GqlPRNode {
  return {
    number: 1,
    title: "PR",
    url: "https://github.com/o/r/pull/1",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-02T00:00:00Z",
    mergedAt: null,
    closedAt: null,
    state: "OPEN",
    isCrossRepository: false,
    author: { login: "octocat", __typename: "User", avatarUrl: "https://a/octocat" },
    mergedBy: null,
    headRepository: { isFork: false },
    reviews: emptyEvents(),
    comments: emptyEvents(),
    ...overrides,
  };
}

describe("normalizePRNode", () => {
  it("maps a base-repo PR with existing head repository", () => {
    const raw = normalizePRNode(prNode());
    expect(raw.headRepositoryExists).toBe(true);
    expect(raw.headRepositoryIsFork).toBe(false);
    expect(raw.selfMerged).toBe(false);
    expect(raw.author).toEqual({
      login: "octocat",
      typename: "User",
      avatarUrl: "https://a/octocat",
    });
  });

  it("treats a null headRepository as a deleted fork", () => {
    const raw = normalizePRNode(prNode({ headRepository: null }));
    expect(raw.headRepositoryExists).toBe(false);
    expect(raw.headRepositoryIsFork).toBeNull();
  });

  it("flags a self-merge when mergedBy equals the author", () => {
    const raw = normalizePRNode(
      prNode({
        mergedAt: "2026-01-03T00:00:00Z",
        state: "MERGED",
        mergedBy: { login: "octocat" },
      }),
    );
    expect(raw.selfMerged).toBe(true);
  });

  it("handles a null author without crashing", () => {
    const raw = normalizePRNode(prNode({ author: null }));
    expect(raw.author).toBeNull();
    expect(raw.selfMerged).toBe(false);
  });

  it("normalizes nested review/comment events", () => {
    const raw = normalizePRNode(
      prNode({
        reviews: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [
            {
              author: { login: "rev", __typename: "User", avatarUrl: "https://a/rev" },
              createdAt: "2026-01-02T00:00:00Z",
            },
          ],
        },
      }),
    );
    expect(raw.reviews).toEqual([
      {
        author: { login: "rev", typename: "User", avatarUrl: "https://a/rev" },
        createdAt: "2026-01-02T00:00:00Z",
      },
    ]);
  });
});

describe("normalizeIssueNode", () => {
  it("maps labels and comments", () => {
    const node: GqlIssueNode = {
      number: 5,
      title: "Issue",
      url: "https://github.com/o/r/issues/5",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      closedAt: null,
      state: "OPEN",
      author: { login: "reporter", __typename: "User", avatarUrl: "https://a/reporter" },
      labels: { nodes: [{ name: "bug" }, { name: "good first issue" }] },
      comments: emptyEvents(),
    };
    const raw = normalizeIssueNode(node);
    expect(raw.labels).toEqual(["bug", "good first issue"]);
    expect(raw.author).toEqual({
      login: "reporter",
      typename: "User",
      avatarUrl: "https://a/reporter",
    });
  });
});

describe("upsertByNumber", () => {
  it("replaces items with the same number and sorts ascending", () => {
    const existing = [
      { number: 2, tag: "old" },
      { number: 1, tag: "keep" },
    ];
    const incoming = [
      { number: 2, tag: "new" },
      { number: 3, tag: "add" },
    ];
    expect(upsertByNumber(existing, incoming)).toEqual([
      { number: 1, tag: "keep" },
      { number: 2, tag: "new" },
      { number: 3, tag: "add" },
    ]);
  });

  it("does not double-count on re-fetch of the same items (resume safety)", () => {
    const existing = [{ number: 1 }, { number: 2 }];
    const incoming = [{ number: 1 }, { number: 2 }];
    expect(upsertByNumber(existing, incoming)).toHaveLength(2);
  });
});

describe("watermarkCutoff", () => {
  it("is -Infinity with no watermark (full backfill)", () => {
    expect(watermarkCutoff(null)).toBe(-Infinity);
  });

  it("subtracts the skew overlap from the watermark", () => {
    const iso = "2026-06-01T00:00:00Z";
    expect(watermarkCutoff(iso)).toBe(
      new Date(iso).getTime() - WATERMARK_SKEW_MS,
    );
  });
});

describe("initialState", () => {
  it("starts an uncrawled, incomplete backfill", () => {
    const s = initialState("HHS/simpler-grants-gov");
    expect(s.backfillComplete).toBe(false);
    expect(s.endCursor).toEqual({ prs: null, issues: null });
    expect(s.updatedAtWatermark).toBeNull();
  });
});
