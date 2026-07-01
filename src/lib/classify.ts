// Single-source internal/external classification, shared verbatim by the data
// pipeline (scripts/classify.ts re-exports this) and the React app (Admin +
// effective-classification display). Implementing it once guarantees the
// pipeline and UI can never disagree (TECH_SPEC §10, plan D7).
//
// Precedence (highest wins):
//   1. Manual override (overrides.json) — used everywhere, beats all heuristics.
//   2. Fork heuristic (PRs only): fork PR => external; base-repo branch =>
//      internal; deleted fork (headRepository null) => external (§17).
//      Issues have no fork signal, so an issue author with no override is
//      "unknown" and hidden from the internal/external breakdown.
//   3. Bots (config/bots.json login list + patterns + GraphQL __typename)
//      are excluded entirely from all counts and lists.

import type {
  BotsConfig,
  Classification,
  ClassificationSource,
  Contributor,
  EffectiveClassification,
  RawActor,
  RawPR,
} from "../types.ts";

/**
 * Build a reusable bot predicate from config. Compiling the regex patterns
 * once avoids recompiling per contributor in the pipeline's hot loop.
 *
 * A null author (e.g. a deleted account on an old review/comment) is treated
 * as a bot/skip so callers can filter uniformly without null-guarding.
 */
export function makeBotFilter(
  bots: BotsConfig,
): (actor: RawActor | null) => boolean {
  const logins = new Set(bots.logins);
  const matchers = bots.patterns.map((p) => new RegExp(p));
  return (actor) => {
    if (actor == null) return true;
    if (actor.typename === "Bot") return true;
    if (logins.has(actor.login)) return true;
    return matchers.some((re) => re.test(actor.login));
  };
}

/** Convenience one-shot bot check (prefer makeBotFilter in hot loops). */
export function isBot(actor: RawActor | null, bots: BotsConfig): boolean {
  return makeBotFilter(bots)(actor);
}

/**
 * Per-item fork heuristic for a single PR (ignores overrides — the caller
 * resolves override precedence). A PR opened from a fork is external; one from
 * a branch on the base repo is internal. A deleted-fork PR (headRepository
 * null) is treated as external since a fork almost certainly existed (§17).
 */
export function prForkHeuristic(pr: RawPR): Classification {
  if (pr.isCrossRepository) return "external";
  if (!pr.headRepositoryExists) return "external";
  return "internal";
}

/**
 * Contributor-level fork heuristic derived from all of a contributor's PRs:
 * if they have any base-repo (non-fork) PR the heuristic leans internal;
 * if every PR is from a fork it leans external. Null when they have no PRs
 * (issues carry no fork signal), which resolves to "unknown".
 */
export function contributorForkHeuristic(
  prs: RawPR[],
): Classification | null {
  if (prs.length === 0) return null;
  return prs.some((pr) => prForkHeuristic(pr) === "internal")
    ? "internal"
    : "external";
}

export interface ResolvedClassification {
  effectiveClassification: EffectiveClassification;
  classificationSource: ClassificationSource;
}

/**
 * Effective classification per §10: override ?? forkHeuristic ?? "unknown",
 * paired with the source that produced it (for the Admin provenance badge and
 * the reporting-ready coverage indicator).
 */
export function resolveEffective(
  override: Classification | null,
  forkHeuristic: Classification | null,
): ResolvedClassification {
  if (override != null) {
    return { effectiveClassification: override, classificationSource: "override" };
  }
  if (forkHeuristic != null) {
    return {
      effectiveClassification: forkHeuristic,
      classificationSource: "fork-heuristic",
    };
  }
  return { effectiveClassification: "unknown", classificationSource: "unknown" };
}

/**
 * Fraction of active contributors whose classification is *verified* by a
 * manual override (0..1). Contributors resolved only by the fork heuristic or
 * still "unknown" count as unverified. Feeds the reporting-ready gate (P1 #4):
 * below `reportingReadyCoverageThreshold`, a non-dismissible caveat banner
 * warns that external figures may be overstated.
 *
 * An empty set is fully covered (1) — there is nothing left to verify.
 */
export function classificationCoverage(contributors: Contributor[]): number {
  if (contributors.length === 0) return 1;
  const verified = contributors.filter(
    (c) => c.classificationSource === "override",
  ).length;
  return verified / contributors.length;
}
