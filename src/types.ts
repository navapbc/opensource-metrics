// Shared type definitions for every data-file shape, used by both the data
// pipeline (scripts/) and the React app (src/). Mirrors TECH_SPEC §9 with the
// additions this plan introduces (Manifest, FetchState, the Unit 4->5 raw
// contract, classificationSource, and historyComplete on derived payloads).
//
// This module is the single owner of these types; later units populate them.

/** A manual/heuristic classification. Absence of a value means "not set". */
export type Classification = "internal" | "external";

/** Where a contributor's effective classification came from. */
export type ClassificationSource = "override" | "fork-heuristic" | "unknown";

/** Effective classification, which may be undetermined. */
export type EffectiveClassification = Classification | "unknown";

// ---------------------------------------------------------------------------
// Config files (config/repos.json, config/bots.json) — TECH_SPEC §9.1/§9.2
// ---------------------------------------------------------------------------

export interface RepoRef {
  owner: string;
  name: string;
  /** Human-friendly label for the repo selector. */
  label: string;
}

export interface ReposConfig {
  repos: RepoRef[];
  /** "owner/name" of the repo shown by default; required when multiple repos. */
  defaultRepo: string;
  /** Open item older than this many days is "stale". Default 14. */
  stalenessThresholdDays: number;
  /**
   * PRs younger than this are excluded from the never-answered denominator so
   * brand-new PRs don't inflate the "unanswered" figure. Default 14.
   */
  responseGraceDays: number;
  /**
   * Minimum fraction of active contributors that must be classified (not
   * unknown/heuristic-only) before the reporting view is considered
   * "reporting ready". Below this, a non-dismissible caveat banner shows.
   * Default 0.8.
   */
  reportingReadyCoverageThreshold: number;
}

export interface BotsConfig {
  /** Exact bot logins to exclude from all counts. */
  logins: string[];
  /** Regex patterns (as strings) matched against logins, e.g. "\\[bot\\]$". */
  patterns: string[];
}

// ---------------------------------------------------------------------------
// overrides.json — admin source of truth — TECH_SPEC §9.3
// ---------------------------------------------------------------------------

export interface Overrides {
  updatedAt: string;
  updatedBy: string;
  /** login -> "internal" | "external". Absence = not set. */
  contributors: Record<string, Classification>;
}

// ---------------------------------------------------------------------------
// Raw normalized history (data/raw/) — the Unit 4 -> Unit 5 contract
// ---------------------------------------------------------------------------

/** A GitHub actor as seen via GraphQL `author { login __typename avatarUrl }`. */
export interface RawActor {
  login: string;
  /** GraphQL __typename: "User" | "Bot" | "Organization" | "Mannequin" | ... */
  typename: string;
  avatarUrl: string;
}

/** A review or comment reduced to what responsiveness metrics need. */
export interface RawEvent {
  author: RawActor | null;
  createdAt: string;
}

export interface RawPR {
  number: number;
  title: string;
  url: string;
  author: RawActor | null;
  createdAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  state: "OPEN" | "CLOSED" | "MERGED";
  /** True when the PR head is in a different repo than the base (a fork PR). */
  isCrossRepository: boolean;
  /**
   * headRepository.isFork, or null when headRepository itself is null
   * (deleted fork). A null headRepository is treated as external (§17).
   */
  headRepositoryIsFork: boolean | null;
  /** False when GraphQL `headRepository` was null (deleted fork). */
  headRepositoryExists: boolean;
  /** True when the PR was merged by its own author (flagged, not excluded). */
  selfMerged: boolean;
  reviews: RawEvent[];
  comments: RawEvent[];
}

export interface RawIssue {
  number: number;
  title: string;
  url: string;
  author: RawActor | null;
  createdAt: string;
  closedAt: string | null;
  state: "OPEN" | "CLOSED";
  labels: string[];
  comments: RawEvent[];
}

/** Complete normalized raw history committed under data/raw/. */
export interface RawHistory {
  repo: string;
  prs: RawPR[];
  issues: RawIssue[];
}

// ---------------------------------------------------------------------------
// Fetch checkpoint state (data/raw/state.json)
// ---------------------------------------------------------------------------

export interface FetchState {
  repo: string;
  /** Outer-connection end cursors for resuming an interrupted backfill. */
  endCursor: {
    prs: string | null;
    issues: string | null;
  };
  /** ISO timestamp watermark for incremental (updatedAt-based) fetches. */
  updatedAtWatermark: string | null;
  /** True once BOTH connections' initial backfill has exhausted. */
  backfillComplete: boolean;
  /** Per-connection backfill completion (persisted so it survives resumes). */
  prsBackfillDone: boolean;
  issuesBackfillDone: boolean;
  /** Number of resumable runs executed (for the K-run stall warning). */
  runCount: number;
  /** ISO timestamp of the most recent run. */
  lastRunAt: string | null;
}

// ---------------------------------------------------------------------------
// Derived contributor data (data/contributors.json) — TECH_SPEC §9.4
// ---------------------------------------------------------------------------

export interface Contributor {
  login: string;
  avatarUrl: string;
  firstContributionAt: string | null;
  lastContributionAt: string | null;
  prCount: number;
  /** PRs merged (for the leaderboard). */
  mergedPrCount: number;
  issueCount: number;
  /** From overrides.json, or null. */
  override: Classification | null;
  /** Computed from this contributor's PR fork flags, or null. */
  forkHeuristic: Classification | null;
  /** Resolved per §10: override ?? forkHeuristic ?? "unknown". */
  effectiveClassification: EffectiveClassification;
  /** Which rule produced effectiveClassification. */
  classificationSource: ClassificationSource;
}

export type ContributorsFile = Contributor[];

// ---------------------------------------------------------------------------
// Operational snapshot (data/current.json) — TECH_SPEC §9.5
// ---------------------------------------------------------------------------

export interface QueueItem {
  number: number;
  title: string;
  author: string;
  createdAt: string;
  ageDays: number;
  isStale: boolean;
  url: string;
  classification: Classification;
}

/** Headline counts for the operational summary cards. */
export interface CurrentSummary {
  openExternalPRCount: number;
  openExternalIssueCount: number;
  stalePRCount: number;
  oldestOpenPRAgeDays: number | null;
  /** Open external PRs with no non-author, non-bot response yet. */
  awaitingFirstResponseCount: number;
}

export interface Current {
  generatedAt: string;
  repo: string;
  /** Snapshot commit SHA, surfaced in the header (plan D1). May be null pre-commit. */
  commitSha: string | null;
  /** False while the initial backfill is still running (gates lifetime widgets). */
  historyComplete: boolean;
  summary: CurrentSummary;
  openExternalPRs: QueueItem[];
  openExternalIssues: QueueItem[];
}

// ---------------------------------------------------------------------------
// Reporting time-series (data/timeseries.json) — TECH_SPEC §9.6
// ---------------------------------------------------------------------------

export interface TimeseriesMonth {
  /** "YYYY-MM" (UTC). */
  month: string;
  externalPRsOpened: number;
  externalPRsMerged: number;
  externalPRsClosedWithoutMerge: number;
  externalIssuesOpened: number;
  uniqueExternalContributors: number;
  newExternalContributors: number;
  returningExternalContributors: number;
}

/** Time-to-first-response statistics (hours), CHAOSS-grounded. */
export interface ResponsivenessStats {
  /** Median TTFR in hours over responded external PRs, or null if none. */
  medianHours: number | null;
  p15Hours: number | null;
  p85Hours: number | null;
  /** Median time-to-merge in hours for merged external PRs, or null. */
  medianTimeToMergeHours: number | null;
  /** Count of external PRs that received a qualifying first response. */
  respondedCount: number;
  /** External PRs eligible for the never-answered ratio (older than grace). */
  eligibleForNeverAnswered: number;
  /** External PRs past the grace window with no qualifying response. */
  neverAnsweredCount: number;
  /** neverAnsweredCount / eligibleForNeverAnswered, or null when N = 0. */
  neverAnsweredRatio: number | null;
}

export interface Leader {
  login: string;
  avatarUrl: string;
  mergedPrCount: number;
  prCount: number;
}

export interface Timeseries {
  repo: string;
  generatedAt: string;
  /** False while backfill incomplete; gates ALL lifetime widgets (plan D6). */
  historyComplete: boolean;
  monthly: TimeseriesMonth[];
  responsiveness: ResponsivenessStats;
  /** Top external contributors by merged PRs over the project's life. */
  leaderboard: Leader[];
}

// ---------------------------------------------------------------------------
// Provenance manifest (data/manifest.json) — SHA-256 + audit provenance
// ---------------------------------------------------------------------------

export interface ManifestFileEntry {
  sha256: string;
  bytes: number;
}

export interface Manifest {
  schemaVersion: number;
  /** RFC-3339 UTC. Time-varying: excluded from the determinism guarantee. */
  generatedAt: string;
  repo: string;
  source: {
    endpoint: string;
    api: "graphql";
    /** Query parameters / page sizes used, for reproducibility. */
    params: Record<string, unknown>;
  };
  tool: {
    node: string;
    /** Pinned package versions relevant to the derivation. */
    packageVersions: Record<string, string>;
  };
  fetch: {
    completedAt: string;
    updatedAtWatermark: string | null;
    backfillComplete: boolean;
  };
  /**
   * Per-file SHA-256 (FIPS 180-4) + byte length of every committed derived and
   * raw file. The manifest does not checksum itself.
   */
  files: Record<string, ManifestFileEntry>;
  /** Human-readable raw -> derived provenance notes. */
  provenance: string[];
}
