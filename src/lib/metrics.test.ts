import { describe, expect, it } from "vitest";
import {
  ageDays,
  computeMetrics,
  firstResponseAt,
  monthKeyUTC,
  percentile,
  ttfrHours,
} from "./metrics.ts";
import { makeBotFilter } from "./classify.ts";
import { stableStringify } from "./json.ts";
import type {
  BotsConfig,
  Overrides,
  RawEvent,
  RawIssue,
  RawPR,
} from "../types.ts";

const NOW = new Date("2026-07-01T00:00:00Z").getTime();

const bots: BotsConfig = {
  logins: ["dependabot[bot]"],
  patterns: ["\\[bot\\]$"],
};

const overrides: Overrides = {
  updatedAt: "2026-07-01T00:00:00Z",
  updatedBy: "brandontabaska",
  contributors: { ext3: "external" },
};

function ev(login: string, createdAt: string, typename = "User"): RawEvent {
  return { author: { login, typename, avatarUrl: `https://a/${login}` }, createdAt };
}

function pr(
  number: number,
  opts: {
    author: string;
    createdAt: string;
    mergedAt?: string | null;
    closedAt?: string | null;
    state?: RawPR["state"];
    fork?: boolean;
    reviews?: RawEvent[];
    comments?: RawEvent[];
  },
): RawPR {
  const fork = opts.fork ?? true;
  return {
    number,
    title: `PR ${number}`,
    url: `https://github.com/o/r/pull/${number}`,
    author: { login: opts.author, typename: "User", avatarUrl: `https://a/${opts.author}` },
    createdAt: opts.createdAt,
    mergedAt: opts.mergedAt ?? null,
    closedAt: opts.closedAt ?? null,
    state: opts.state ?? "OPEN",
    isCrossRepository: fork,
    headRepositoryIsFork: fork,
    headRepositoryExists: true,
    selfMerged: false,
    reviews: opts.reviews ?? [],
    comments: opts.comments ?? [],
  };
}

function issue(
  number: number,
  opts: { author: string; createdAt: string; state?: RawIssue["state"] },
): RawIssue {
  return {
    number,
    title: `Issue ${number}`,
    url: `https://github.com/o/r/issues/${number}`,
    author: { login: opts.author, typename: "User", avatarUrl: `https://a/${opts.author}` },
    createdAt: opts.createdAt,
    closedAt: null,
    state: opts.state ?? "OPEN",
    labels: [],
    comments: [],
  };
}

// A representative fixture exercising bots, self-comments, grace window,
// merged vs open, internal vs external, and issue overrides.
function fixture() {
  const prs: RawPR[] = [
    pr(1, {
      author: "ext1",
      createdAt: "2026-05-01T00:00:00Z",
      mergedAt: "2026-05-10T00:00:00Z",
      state: "MERGED",
      reviews: [ev("dependabot[bot]", "2026-05-02T00:00:00Z", "Bot"), ev("maint", "2026-05-03T00:00:00Z")],
    }),
    pr(2, {
      author: "ext1",
      createdAt: "2026-06-01T00:00:00Z",
      comments: [ev("ext1", "2026-06-02T00:00:00Z")], // author's own comment only
    }),
    pr(3, { author: "ext2", createdAt: "2026-06-20T00:00:00Z" }), // within grace
    pr(4, { author: "maint", createdAt: "2026-05-05T00:00:00Z", fork: false }), // internal
    pr(9, { author: "dependabot[bot]", createdAt: "2026-06-01T00:00:00Z" }), // bot
  ];
  const issues: RawIssue[] = [
    issue(10, { author: "ext3", createdAt: "2026-06-05T00:00:00Z" }), // external via override
    issue(11, { author: "randomuser", createdAt: "2026-06-06T00:00:00Z" }), // unknown -> hidden
  ];
  return { prs, issues };
}

const baseInput = {
  repo: "HHS/simpler-grants-gov",
  overrides,
  bots,
  stalenessThresholdDays: 14,
  responseGraceDays: 14,
  now: NOW,
  backfillComplete: true,
  commitSha: "abc123",
};

describe("pure helpers", () => {
  it("monthKeyUTC extracts the UTC year-month", () => {
    expect(monthKeyUTC("2026-06-20T23:59:59Z")).toBe("2026-06");
  });

  it("ageDays floors and never goes negative", () => {
    expect(ageDays("2026-06-01T00:00:00Z", NOW)).toBe(30);
    expect(ageDays("2027-01-01T00:00:00Z", NOW)).toBe(0);
  });

  it("percentile returns null for empty, interpolates otherwise", () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([10], 0.5)).toBe(10);
    expect(percentile([0, 10], 0.5)).toBe(5);
  });

  it("firstResponseAt ignores bots and the author's own comments", () => {
    const isBot = makeBotFilter(bots);
    // PR#1: bot review then human review -> the human one counts.
    expect(firstResponseAt(fixture().prs[0], isBot)).toBe("2026-05-03T00:00:00Z");
    // PR#2: only the author's own comment -> never answered.
    expect(firstResponseAt(fixture().prs[1], isBot)).toBeNull();
    expect(ttfrHours(fixture().prs[0], isBot)).toBe(48);
  });
});

describe("computeMetrics — timeseries", () => {
  const { timeseries } = computeMetrics({ ...baseInput, ...fixture() });

  it("buckets opened/merged/issues by UTC month", () => {
    const may = timeseries.monthly.find((m) => m.month === "2026-05")!;
    const june = timeseries.monthly.find((m) => m.month === "2026-06")!;
    expect(may.externalPRsOpened).toBe(1);
    expect(may.externalPRsMerged).toBe(1);
    expect(june.externalPRsOpened).toBe(2); // ext1 PR#2 + ext2 PR#3
    expect(june.externalIssuesOpened).toBe(1); // ext3 override external only
  });

  it("computes new vs returning contributors (PR-based)", () => {
    const may = timeseries.monthly.find((m) => m.month === "2026-05")!;
    const june = timeseries.monthly.find((m) => m.month === "2026-06")!;
    expect(may.newExternalContributors).toBe(1); // ext1 first PR in May
    expect(may.uniqueExternalContributors).toBe(1);
    expect(june.newExternalContributors).toBe(1); // ext2 new; ext1 returning
    expect(june.returningExternalContributors).toBe(1);
    expect(june.uniqueExternalContributors).toBe(2);
  });

  it("excludes internal PRs and bots", () => {
    // PR#4 (internal) and PR#9 (bot) never appear in external counts.
    const total = timeseries.monthly.reduce((n, m) => n + m.externalPRsOpened, 0);
    expect(total).toBe(3); // PR#1, #2, #3 only
  });
});

describe("computeMetrics — responsiveness (CHAOSS)", () => {
  const { timeseries } = computeMetrics({ ...baseInput, ...fixture() });
  const r = timeseries.responsiveness;

  it("measures TTFR over responded external PRs only", () => {
    expect(r.respondedCount).toBe(1); // only PR#1 got a human response
    expect(r.medianHours).toBe(48);
  });

  it("computes median time-to-merge", () => {
    expect(r.medianTimeToMergeHours).toBe(216); // PR#1: 9 days
  });

  it("reports never-answered with N, excluding PRs within the grace window", () => {
    // Eligible (older than grace): PR#1 (answered), PR#2 (unanswered).
    // PR#3 is within grace -> excluded from the denominator.
    expect(r.eligibleForNeverAnswered).toBe(2);
    expect(r.neverAnsweredCount).toBe(1);
    expect(r.neverAnsweredRatio).toBe(0.5);
  });
});

describe("computeMetrics — current (operational)", () => {
  const { current } = computeMetrics({ ...baseInput, ...fixture() });

  it("lists open external PRs oldest-first with staleness", () => {
    expect(current.openExternalPRs.map((p) => p.number)).toEqual([2, 3]);
    expect(current.openExternalPRs[0].isStale).toBe(true); // PR#2, 30 days
    expect(current.openExternalPRs[1].isStale).toBe(false); // PR#3, 11 days
  });

  it("summary reflects awaiting-first-response and stale counts", () => {
    expect(current.summary.openExternalPRCount).toBe(2);
    expect(current.summary.stalePRCount).toBe(1);
    expect(current.summary.awaitingFirstResponseCount).toBe(2); // PR#2 and PR#3
    expect(current.summary.oldestOpenPRAgeDays).toBe(30);
  });

  it("shows only override-external issues (unknown issue authors hidden)", () => {
    expect(current.openExternalIssues.map((i) => i.number)).toEqual([10]);
  });

  it("carries the commit SHA and history-complete flag", () => {
    expect(current.commitSha).toBe("abc123");
    expect(current.historyComplete).toBe(true);
  });
});

describe("computeMetrics — leaderboard", () => {
  it("ranks external contributors by merged PRs", () => {
    const { timeseries } = computeMetrics({ ...baseInput, ...fixture() });
    expect(timeseries.leaderboard[0]).toMatchObject({ login: "ext1", mergedPrCount: 1 });
    // maint (internal) is absent from the external leaderboard.
    expect(timeseries.leaderboard.map((l) => l.login)).not.toContain("maint");
  });
});

describe("computeMetrics — edge cases", () => {
  it("emits null/zero sentinels with zero external activity (no NaN)", () => {
    const internalOnly = {
      prs: [pr(1, { author: "maint", createdAt: "2026-05-01T00:00:00Z", fork: false })],
      issues: [] as RawIssue[],
    };
    const { current, timeseries } = computeMetrics({ ...baseInput, ...internalOnly });
    expect(current.summary.openExternalPRCount).toBe(0);
    expect(current.summary.oldestOpenPRAgeDays).toBeNull();
    expect(timeseries.responsiveness.medianHours).toBeNull();
    expect(timeseries.responsiveness.neverAnsweredRatio).toBeNull();
    expect(timeseries.leaderboard).toEqual([]);
  });

  it("marks history incomplete when backfill is not done", () => {
    const { current, timeseries } = computeMetrics({
      ...baseInput,
      ...fixture(),
      backfillComplete: false,
    });
    expect(current.historyComplete).toBe(false);
    expect(timeseries.historyComplete).toBe(false);
  });
});

describe("determinism", () => {
  it("produces byte-identical derived data (excluding generatedAt)", () => {
    const run = () => {
      const { current, contributors, timeseries } = computeMetrics({
        ...baseInput,
        ...fixture(),
      });
      // Strip the intentionally time-varying provenance field.
      const strip = (o: { generatedAt: string }) => ({ ...o, generatedAt: "" });
      return stableStringify({
        current: strip(current),
        contributors,
        timeseries: strip(timeseries),
      });
    };
    expect(run()).toBe(run());
  });
});
