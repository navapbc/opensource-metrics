import { describe, expect, it } from "vitest";
import {
  classificationCoverage,
  contributorForkHeuristic,
  isBot,
  makeBotFilter,
  prForkHeuristic,
  resolveEffective,
} from "./classify.ts";
import type { BotsConfig, Contributor, RawActor, RawPR } from "../types.ts";

const bots: BotsConfig = {
  logins: ["dependabot[bot]", "renovate[bot]"],
  patterns: ["\\[bot\\]$"],
};

const actor = (login: string, typename = "User"): RawActor => ({
  login,
  typename,
  avatarUrl: `https://avatars.githubusercontent.com/${login}`,
});

function makePR(overrides: Partial<RawPR>): RawPR {
  return {
    number: 1,
    title: "PR",
    url: "https://github.com/o/r/pull/1",
    author: actor("someone"),
    createdAt: "2026-01-01T00:00:00Z",
    mergedAt: null,
    closedAt: null,
    state: "OPEN",
    isCrossRepository: false,
    headRepositoryIsFork: false,
    headRepositoryExists: true,
    selfMerged: false,
    reviews: [],
    comments: [],
    ...overrides,
  };
}

function makeContributor(overrides: Partial<Contributor>): Contributor {
  return {
    login: "someone",
    avatarUrl: "",
    firstContributionAt: null,
    lastContributionAt: null,
    prCount: 0,
    mergedPrCount: 0,
    issueCount: 0,
    override: null,
    forkHeuristic: null,
    effectiveClassification: "unknown",
    classificationSource: "unknown",
    ...overrides,
  };
}

describe("prForkHeuristic", () => {
  it("classifies a fork PR (cross-repository) as external", () => {
    expect(prForkHeuristic(makePR({ isCrossRepository: true }))).toBe(
      "external",
    );
  });

  it("classifies a base-repo-branch PR as internal", () => {
    expect(
      prForkHeuristic(
        makePR({ isCrossRepository: false, headRepositoryExists: true }),
      ),
    ).toBe("internal");
  });

  it("treats a deleted-fork PR (headRepository null) as external (§17)", () => {
    expect(
      prForkHeuristic(
        makePR({ isCrossRepository: false, headRepositoryExists: false }),
      ),
    ).toBe("external");
  });
});

describe("contributorForkHeuristic", () => {
  it("leans internal when any PR is from the base repo", () => {
    const prs = [
      makePR({ isCrossRepository: true }),
      makePR({ isCrossRepository: false, headRepositoryExists: true }),
    ];
    expect(contributorForkHeuristic(prs)).toBe("internal");
  });

  it("leans external when every PR is from a fork", () => {
    const prs = [
      makePR({ isCrossRepository: true }),
      makePR({ isCrossRepository: false, headRepositoryExists: false }),
    ];
    expect(contributorForkHeuristic(prs)).toBe("external");
  });

  it("is null when the contributor has no PRs (issue-only author)", () => {
    expect(contributorForkHeuristic([])).toBeNull();
  });
});

describe("resolveEffective (precedence §10)", () => {
  it("uses the override when present, tagged as override", () => {
    expect(resolveEffective("internal", "external")).toEqual({
      effectiveClassification: "internal",
      classificationSource: "override",
    });
  });

  it("maintainer-via-fork: override internal wins over external fork heuristic (§17)", () => {
    // All PRs from forks => heuristic external, but the lead overrode internal.
    expect(resolveEffective("internal", "external").effectiveClassification).toBe(
      "internal",
    );
  });

  it("falls back to the fork heuristic when no override", () => {
    expect(resolveEffective(null, "external")).toEqual({
      effectiveClassification: "external",
      classificationSource: "fork-heuristic",
    });
  });

  it("is unknown when neither override nor heuristic exists (issue-only, no override)", () => {
    expect(resolveEffective(null, null)).toEqual({
      effectiveClassification: "unknown",
      classificationSource: "unknown",
    });
  });
});

describe("bot detection", () => {
  const filter = makeBotFilter(bots);

  it("excludes an actor whose __typename is Bot", () => {
    expect(filter(actor("some-app", "Bot"))).toBe(true);
  });

  it("excludes a login in the configured list", () => {
    expect(filter(actor("renovate[bot]"))).toBe(true);
  });

  it("excludes a login matching the [bot] pattern even when typed User", () => {
    // Some bots register as User accounts (CHAOSS note) — pattern still catches.
    expect(filter(actor("custom[bot]"))).toBe(true);
  });

  it("treats a null author as a skip without throwing", () => {
    expect(() => filter(null)).not.toThrow();
    expect(filter(null)).toBe(true);
  });

  it("does not exclude a normal human contributor", () => {
    expect(filter(actor("octocat"))).toBe(false);
  });

  it("isBot convenience matches makeBotFilter", () => {
    expect(isBot(actor("dependabot[bot]", "Bot"), bots)).toBe(true);
    expect(isBot(actor("octocat"), bots)).toBe(false);
  });
});

describe("classificationCoverage", () => {
  it("is 1 for an empty set (nothing to verify)", () => {
    expect(classificationCoverage([])).toBe(1);
  });

  it("counts only override-verified contributors as covered", () => {
    const contributors = [
      makeContributor({ classificationSource: "override" }),
      makeContributor({ classificationSource: "override" }),
      makeContributor({ classificationSource: "fork-heuristic" }),
      makeContributor({ classificationSource: "unknown" }),
    ];
    // 2 of 4 verified => 0.5 coverage; 50% unverified drives the banner.
    expect(classificationCoverage(contributors)).toBe(0.5);
  });

  it("is 0 on first load when no overrides exist yet", () => {
    const contributors = [
      makeContributor({ classificationSource: "fork-heuristic" }),
      makeContributor({ classificationSource: "unknown" }),
    ];
    expect(classificationCoverage(contributors)).toBe(0);
  });
});
