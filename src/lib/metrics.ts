// Pure metric functions — the defensibility core. Given identical raw input
// and clock, they produce identical value-bearing output. CHAOSS-grounded:
// author's own comments excluded from responsiveness, bots excluded, never-
// answered items reported with N (right-censoring not hidden), percentiles not
// mean, merged separated from closed-without-merge, UTC calendar time.
//
// No Date.now() here — the clock is injected (`now`) so runs are reproducible.

import {
  contributorForkHeuristic,
  makeBotFilter,
  prForkHeuristic,
  resolveEffective,
} from "./classify.ts";
import type {
  BotsConfig,
  Contributor,
  Current,
  CurrentSummary,
  EffectiveClassification,
  Leader,
  Overrides,
  QueueItem,
  RawIssue,
  RawPR,
  ResponsivenessStats,
  Timeseries,
  TimeseriesMonth,
} from "../types.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const LEADERBOARD_SIZE = 20;

// ---------------------------------------------------------------------------
// Small pure helpers
// ---------------------------------------------------------------------------

/** UTC "YYYY-MM" bucket for an ISO timestamp. */
export function monthKeyUTC(iso: string): string {
  return iso.slice(0, 7);
}

/**
 * Locale-independent (UTF-16 code-unit) string comparator. Used for all sorted
 * output so array order matches json.ts's key ordering and stays byte-identical
 * across runners regardless of host locale/ICU version (reproducibility, D2).
 * localeCompare must NOT be used for derived output — its collation is
 * environment-dependent.
 */
export function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Whole days between an ISO timestamp and `now` (floored, non-negative). */
export function ageDays(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / DAY_MS));
}

/**
 * Linear-interpolated percentile of an unsorted number array. `p` in [0, 1].
 * Returns null for an empty array (no divide-by-zero, no NaN).
 */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const rank = p * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

type BotFilter = ReturnType<typeof makeBotFilter>;

/**
 * Earliest first-response timestamp for a PR: the minimum createdAt among
 * reviews and comments authored by someone other than the PR author, excluding
 * bots (and null authors). Returns null when there is no qualifying response.
 */
export function firstResponseAt(pr: RawPR, isBot: BotFilter): string | null {
  const authorLogin = pr.author?.login ?? null;
  let earliest: string | null = null;
  for (const event of [...pr.reviews, ...pr.comments]) {
    if (isBot(event.author)) continue; // also excludes null authors
    if (event.author?.login === authorLogin) continue; // author's own comment
    if (earliest === null || event.createdAt < earliest) {
      earliest = event.createdAt;
    }
  }
  return earliest;
}

/** Time-to-first-response in hours, or null if never answered. */
export function ttfrHours(pr: RawPR, isBot: BotFilter): number | null {
  const responded = firstResponseAt(pr, isBot);
  if (responded === null) return null;
  return (
    (new Date(responded).getTime() - new Date(pr.createdAt).getTime()) / HOUR_MS
  );
}

/** Per-PR effective classification (override wins over the fork heuristic). */
function classifyPR(pr: RawPR, overrides: Overrides): EffectiveClassification {
  const override = pr.author
    ? (overrides.contributors[pr.author.login] ?? null)
    : null;
  return resolveEffective(override, prForkHeuristic(pr)).effectiveClassification;
}

/** Per-issue effective classification (issues have no fork signal). */
function classifyIssue(
  issue: RawIssue,
  overrides: Overrides,
): EffectiveClassification {
  const override = issue.author
    ? (overrides.contributors[issue.author.login] ?? null)
    : null;
  return resolveEffective(override, null).effectiveClassification;
}

// ---------------------------------------------------------------------------
// Contributors
// ---------------------------------------------------------------------------

export function computeContributors(
  prs: RawPR[],
  issues: RawIssue[],
  overrides: Overrides,
  bots: BotsConfig,
): Contributor[] {
  const isBot = makeBotFilter(bots);

  interface Agg {
    login: string;
    avatarUrl: string;
    prs: RawPR[];
    prCount: number;
    mergedPrCount: number;
    issueCount: number;
    first: string | null;
    last: string | null;
  }
  const byLogin = new Map<string, Agg>();

  const get = (login: string, avatarUrl: string): Agg => {
    let agg = byLogin.get(login);
    if (!agg) {
      agg = {
        login,
        avatarUrl,
        prs: [],
        prCount: 0,
        mergedPrCount: 0,
        issueCount: 0,
        first: null,
        last: null,
      };
      byLogin.set(login, agg);
    }
    return agg;
  };

  const touch = (agg: Agg, at: string) => {
    if (agg.first === null || at < agg.first) agg.first = at;
    if (agg.last === null || at > agg.last) agg.last = at;
  };

  for (const pr of prs) {
    if (isBot(pr.author) || pr.author === null) continue;
    const agg = get(pr.author.login, pr.author.avatarUrl);
    agg.prs.push(pr);
    agg.prCount += 1;
    if (pr.mergedAt !== null) agg.mergedPrCount += 1;
    touch(agg, pr.createdAt);
  }

  for (const issue of issues) {
    if (isBot(issue.author) || issue.author === null) continue;
    const agg = get(issue.author.login, issue.author.avatarUrl);
    agg.issueCount += 1;
    touch(agg, issue.createdAt);
  }

  const contributors = [...byLogin.values()].map((agg): Contributor => {
    const override = overrides.contributors[agg.login] ?? null;
    const forkHeuristic = contributorForkHeuristic(agg.prs);
    const { effectiveClassification, classificationSource } = resolveEffective(
      override,
      forkHeuristic,
    );
    return {
      login: agg.login,
      avatarUrl: agg.avatarUrl,
      firstContributionAt: agg.first,
      lastContributionAt: agg.last,
      prCount: agg.prCount,
      mergedPrCount: agg.mergedPrCount,
      issueCount: agg.issueCount,
      override,
      forkHeuristic,
      effectiveClassification,
      classificationSource,
    };
  });

  // Deterministic, locale-independent ordering (see byCodeUnit).
  return contributors.sort((a, b) => byCodeUnit(a.login, b.login));
}

// ---------------------------------------------------------------------------
// Operational snapshot (current.json)
// ---------------------------------------------------------------------------

function toQueueItem(
  item: RawPR | RawIssue,
  now: number,
  stalenessThresholdDays: number,
): QueueItem {
  const age = ageDays(item.createdAt, now);
  return {
    number: item.number,
    title: item.title,
    author: item.author?.login ?? "(unknown)",
    createdAt: item.createdAt,
    ageDays: age,
    isStale: age > stalenessThresholdDays,
    url: item.url,
    classification: "external",
  };
}

/** Sort a queue oldest-first, breaking ties by number for determinism. */
function sortQueue(items: QueueItem[]): QueueItem[] {
  return items.sort((a, b) => b.ageDays - a.ageDays || a.number - b.number);
}

export function computeCurrent(
  prs: RawPR[],
  issues: RawIssue[],
  overrides: Overrides,
  bots: BotsConfig,
  now: number,
  stalenessThresholdDays: number,
  historyComplete: boolean,
  repo: string,
  commitSha: string | null,
): Current {
  const isBot = makeBotFilter(bots);

  const openExternalPRsRaw = prs.filter(
    (pr) =>
      pr.state === "OPEN" &&
      !isBot(pr.author) &&
      classifyPR(pr, overrides) === "external",
  );
  const openExternalIssuesRaw = issues.filter(
    (issue) =>
      issue.state === "OPEN" &&
      !isBot(issue.author) &&
      classifyIssue(issue, overrides) === "external",
  );

  const openExternalPRs = sortQueue(
    openExternalPRsRaw.map((pr) => toQueueItem(pr, now, stalenessThresholdDays)),
  );
  const openExternalIssues = sortQueue(
    openExternalIssuesRaw.map((issue) =>
      toQueueItem(issue, now, stalenessThresholdDays),
    ),
  );

  const awaitingFirstResponseCount = openExternalPRsRaw.filter(
    (pr) => firstResponseAt(pr, isBot) === null,
  ).length;

  const summary: CurrentSummary = {
    openExternalPRCount: openExternalPRs.length,
    openExternalIssueCount: openExternalIssues.length,
    stalePRCount: openExternalPRs.filter((pr) => pr.isStale).length,
    oldestOpenPRAgeDays:
      openExternalPRs.length > 0 ? openExternalPRs[0].ageDays : null,
    awaitingFirstResponseCount,
  };

  return {
    generatedAt: new Date(now).toISOString(),
    repo,
    commitSha,
    historyComplete,
    summary,
    openExternalPRs,
    openExternalIssues,
  };
}

// ---------------------------------------------------------------------------
// Responsiveness (CHAOSS-grounded)
// ---------------------------------------------------------------------------

export function computeResponsiveness(
  prs: RawPR[],
  overrides: Overrides,
  bots: BotsConfig,
  now: number,
  responseGraceDays: number,
): ResponsivenessStats {
  const isBot = makeBotFilter(bots);
  const externalPRs = prs.filter(
    (pr) => !isBot(pr.author) && classifyPR(pr, overrides) === "external",
  );

  const ttfrs: number[] = [];
  for (const pr of externalPRs) {
    const hours = ttfrHours(pr, isBot);
    if (hours !== null) ttfrs.push(hours);
  }

  const mergeTimes: number[] = [];
  for (const pr of externalPRs) {
    if (pr.mergedAt !== null) {
      mergeTimes.push(
        (new Date(pr.mergedAt).getTime() - new Date(pr.createdAt).getTime()) /
          HOUR_MS,
      );
    }
  }

  // Never-answered ratio only over PRs past the grace window (right-censoring:
  // brand-new unanswered PRs would bias the figure upward).
  const graceCutoff = now - responseGraceDays * DAY_MS;
  const eligible = externalPRs.filter(
    (pr) => new Date(pr.createdAt).getTime() <= graceCutoff,
  );
  const neverAnswered = eligible.filter(
    (pr) => firstResponseAt(pr, isBot) === null,
  );

  return {
    medianHours: percentile(ttfrs, 0.5),
    p15Hours: percentile(ttfrs, 0.15),
    p85Hours: percentile(ttfrs, 0.85),
    medianTimeToMergeHours: percentile(mergeTimes, 0.5),
    respondedCount: ttfrs.length,
    eligibleForNeverAnswered: eligible.length,
    neverAnsweredCount: neverAnswered.length,
    neverAnsweredRatio:
      eligible.length > 0 ? neverAnswered.length / eligible.length : null,
  };
}

// ---------------------------------------------------------------------------
// Time-series (reporting)
// ---------------------------------------------------------------------------

export function computeTimeseries(
  prs: RawPR[],
  issues: RawIssue[],
  contributors: Contributor[],
  overrides: Overrides,
  bots: BotsConfig,
  now: number,
  historyComplete: boolean,
  repo: string,
  responseGraceDays: number,
): Timeseries {
  const isBot = makeBotFilter(bots);

  const externalPRs = prs.filter(
    (pr) =>
      !isBot(pr.author) &&
      pr.author !== null &&
      classifyPR(pr, overrides) === "external",
  );
  const externalIssues = issues.filter(
    (issue) =>
      !isBot(issue.author) &&
      issue.author !== null &&
      classifyIssue(issue, overrides) === "external",
  );

  // First external PR month per contributor (PR-based new-vs-returning, D6).
  const firstExternalPrAt = new Map<string, string>();
  for (const pr of externalPRs) {
    const login = pr.author!.login;
    const prev = firstExternalPrAt.get(login);
    if (prev === undefined || pr.createdAt < prev) {
      firstExternalPrAt.set(login, pr.createdAt);
    }
  }

  interface MonthAgg {
    opened: number;
    merged: number;
    closedWithoutMerge: number;
    issuesOpened: number;
    uniqueAuthors: Set<string>;
    newAuthors: Set<string>;
  }
  const months = new Map<string, MonthAgg>();
  const month = (key: string): MonthAgg => {
    let agg = months.get(key);
    if (!agg) {
      agg = {
        opened: 0,
        merged: 0,
        closedWithoutMerge: 0,
        issuesOpened: 0,
        uniqueAuthors: new Set(),
        newAuthors: new Set(),
      };
      months.set(key, agg);
    }
    return agg;
  };

  for (const pr of externalPRs) {
    const login = pr.author!.login;
    const openedMonth = month(monthKeyUTC(pr.createdAt));
    openedMonth.opened += 1;
    openedMonth.uniqueAuthors.add(login);
    if (firstExternalPrAt.get(login) === pr.createdAt) {
      openedMonth.newAuthors.add(login);
    }
    if (pr.mergedAt !== null) {
      month(monthKeyUTC(pr.mergedAt)).merged += 1;
    } else if (pr.state === "CLOSED" && pr.closedAt !== null) {
      month(monthKeyUTC(pr.closedAt)).closedWithoutMerge += 1;
    }
  }

  for (const issue of externalIssues) {
    month(monthKeyUTC(issue.createdAt)).issuesOpened += 1;
  }

  const monthly: TimeseriesMonth[] = [...months.entries()]
    .map(([key, agg]): TimeseriesMonth => {
      const unique = agg.uniqueAuthors.size;
      const isNew = agg.newAuthors.size;
      return {
        month: key,
        externalPRsOpened: agg.opened,
        externalPRsMerged: agg.merged,
        externalPRsClosedWithoutMerge: agg.closedWithoutMerge,
        externalIssuesOpened: agg.issuesOpened,
        uniqueExternalContributors: unique,
        newExternalContributors: isNew,
        returningExternalContributors: unique - isNew,
      };
    })
    .sort((a, b) => byCodeUnit(a.month, b.month));

  // Leaderboard uses the SAME per-PR external basis as the monthly series, so
  // the two reporting sections can never disagree about who is external (a
  // contributor-level basis would exclude maintainers-via-fork that the monthly
  // per-PR basis counts). prCount here is the contributor's external PR count.
  const avatarByLogin = new Map(contributors.map((c) => [c.login, c.avatarUrl]));
  interface LeaderAgg {
    merged: number;
    total: number;
  }
  const leaderAgg = new Map<string, LeaderAgg>();
  for (const pr of externalPRs) {
    const login = pr.author!.login;
    const agg = leaderAgg.get(login) ?? { merged: 0, total: 0 };
    agg.total += 1;
    if (pr.mergedAt !== null) agg.merged += 1;
    leaderAgg.set(login, agg);
  }
  const leaderboard: Leader[] = [...leaderAgg.entries()]
    .map(([login, agg]): Leader => ({
      login,
      avatarUrl: avatarByLogin.get(login) ?? "",
      mergedPrCount: agg.merged,
      prCount: agg.total,
    }))
    .sort(
      (a, b) => b.mergedPrCount - a.mergedPrCount || byCodeUnit(a.login, b.login),
    )
    .slice(0, LEADERBOARD_SIZE);

  return {
    repo,
    generatedAt: new Date(now).toISOString(),
    historyComplete,
    monthly,
    responsiveness: computeResponsiveness(
      prs,
      overrides,
      bots,
      now,
      responseGraceDays,
    ),
    leaderboard,
  };
}

// ---------------------------------------------------------------------------
// Top-level orchestration
// ---------------------------------------------------------------------------

export interface ComputeInput {
  repo: string;
  prs: RawPR[];
  issues: RawIssue[];
  overrides: Overrides;
  bots: BotsConfig;
  stalenessThresholdDays: number;
  responseGraceDays: number;
  now: number;
  backfillComplete: boolean;
  commitSha: string | null;
}

export interface ComputeOutput {
  current: Current;
  contributors: Contributor[];
  timeseries: Timeseries;
}

export function computeMetrics(input: ComputeInput): ComputeOutput {
  const historyComplete = input.backfillComplete;
  const contributors = computeContributors(
    input.prs,
    input.issues,
    input.overrides,
    input.bots,
  );
  const current = computeCurrent(
    input.prs,
    input.issues,
    input.overrides,
    input.bots,
    input.now,
    input.stalenessThresholdDays,
    historyComplete,
    input.repo,
    input.commitSha,
  );
  const timeseries = computeTimeseries(
    input.prs,
    input.issues,
    contributors,
    input.overrides,
    input.bots,
    input.now,
    historyComplete,
    input.repo,
    input.responseGraceDays,
  );
  return { current, contributors, timeseries };
}
