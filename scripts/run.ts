// Pipeline entry point for `npm run fetch` (and `npm run reclassify`).
//
//   fetch mode:      resolve token -> GraphQL fetch (resumable) -> upsert into
//                    committed raw history -> compute -> write derived + raw.
//   reclassify mode: skip the network; recompute derived metrics from the
//                    committed raw cache (D1 — overrides.json push trigger).
//
// This is IO/network orchestration; the deterministic logic it drives is
// covered by the metrics/compute/fetch unit tests. It is exercised end-to-end
// by the Unit 6 workflow dry run.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseBotsConfig, parseJson, parseReposConfig, resolveRepo } from "../src/lib/config.ts";
import { computeMetrics } from "../src/lib/metrics.ts";
import { initialState, upsertByNumber } from "../src/lib/github-graphql.ts";
import { createGraphQLClient, fetchRepoData, resolveToken } from "./fetch.ts";
import { DERIVED_DIR, RAW_DIR, writeOutputs, type ManifestMeta } from "./compute.ts";
import type {
  BotsConfig,
  FetchState,
  Overrides,
  RawIssue,
  RawPR,
  ReposConfig,
} from "../src/types.ts";

const ROOT = process.cwd();

function readJson(relPath: string): unknown {
  const abs = join(ROOT, relPath);
  return parseJson(readFileSync(abs, "utf8"), relPath);
}

function readJsonIfExists<T>(relPath: string, fallback: T): T {
  const abs = join(ROOT, relPath);
  if (!existsSync(abs)) return fallback;
  return parseJson(readFileSync(abs, "utf8"), relPath) as T;
}

function loadConfig(): { config: ReposConfig; bots: BotsConfig } {
  return {
    config: parseReposConfig(readJson("config/repos.json")),
    bots: parseBotsConfig(readJson("config/bots.json")),
  };
}

function loadOverrides(): Overrides {
  const fallback: Overrides = {
    updatedAt: "1970-01-01T00:00:00Z",
    updatedBy: "",
    contributors: {},
  };
  const raw = readJsonIfExists<Partial<Overrides>>("overrides.json", fallback);
  return {
    updatedAt: raw.updatedAt ?? fallback.updatedAt,
    updatedBy: raw.updatedBy ?? fallback.updatedBy,
    contributors: raw.contributors ?? {},
  };
}

function packageVersions(): Record<string, string> {
  const pkg = readJson("package.json") as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const all = { ...pkg.dependencies, ...pkg.devDependencies };
  const keys = ["vite", "react", "typescript", "octokit", "recharts"];
  const out: Record<string, string> = {};
  for (const k of keys) if (all[k]) out[k] = all[k];
  return out;
}

async function main() {
  const reclassifyOnly = process.argv.includes("--reclassify-only");
  // Full reconciliation (D2a): rebuild raw history from scratch so items
  // deleted/spam-removed upstream stop counting (incremental never re-surfaces
  // deletions). Starts from an empty set + fresh state and crawls fully.
  const reconcile = process.argv.includes("--reconcile");

  const { config, bots } = loadConfig();
  const overrides = loadOverrides();
  const repoSlug = config.defaultRepo;
  const repoRef = resolveRepo(config, repoSlug);
  if (!repoRef) throw new Error(`defaultRepo ${repoSlug} not found in config`);

  const rawDir = join(ROOT, RAW_DIR);
  let prs = reconcile ? [] : readJsonIfExists<RawPR[]>(`${RAW_DIR}/prs.json`, []);
  let issues = reconcile ? [] : readJsonIfExists<RawIssue[]>(`${RAW_DIR}/issues.json`, []);
  let state = reconcile
    ? initialState(repoSlug)
    : readJsonIfExists<FetchState>(`${RAW_DIR}/state.json`, initialState(repoSlug));

  if (reclassifyOnly) {
    console.log(
      `[run] reclassify-only: recomputing derived metrics from ${prs.length} PRs / ${issues.length} issues in the committed cache (no fetch).`,
    );
  } else {
    if (reconcile) {
      console.log(
        "[run] reconcile: rebuilding raw history from scratch to reconcile upstream deletions (D2a).",
      );
    }
    const token = resolveToken(process.env);
    if (token.source === "GITHUB_TOKEN") {
      console.warn(
        "[run] WARNING: using GITHUB_TOKEN (1,000 req/hr per repo). Set METRICS_FETCH_TOKEN (fine-grained PAT) for 5,000 req/hr.",
      );
    }
    // Reconcile ignores the page budget so it can crawl to completion in one run.
    const maxPagesEnv = process.env.METRICS_MAX_PAGES;
    const maxPagesPerRun = reconcile
      ? undefined
      : maxPagesEnv
        ? Number(maxPagesEnv)
        : undefined;

    const graphql = await createGraphQLClient(token.token);
    const result = await fetchRepoData(graphql, {
      owner: repoRef.owner,
      name: repoRef.name,
      state,
      now: Date.now(),
      maxPagesPerRun,
    });

    prs = upsertByNumber(prs, result.prs);
    issues = upsertByNumber(issues, result.issues);
    state = result.state;

    console.log(
      `[run] fetched ${result.prs.length} PRs / ${result.issues.length} issues this run ` +
        `(PR stop: ${result.prStop}, issue stop: ${result.issueStop}); ` +
        `backfillComplete=${state.backfillComplete}, runCount=${state.runCount}.`,
    );
    if (!state.backfillComplete && state.runCount >= 10) {
      console.warn(
        `[run] WARNING: backfill still incomplete after ${state.runCount} runs — investigate frontier size / rate budget.`,
      );
    }
  }

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const output = computeMetrics({
    repo: repoSlug,
    prs,
    issues,
    overrides,
    bots,
    stalenessThresholdDays: config.stalenessThresholdDays,
    responseGraceDays: config.responseGraceDays,
    now,
    backfillComplete: state.backfillComplete,
    commitSha: process.env.GITHUB_SHA ?? null,
  });

  const meta: ManifestMeta = {
    repo: repoSlug,
    node: process.version,
    packageVersions: packageVersions(),
    source: {
      endpoint: "https://api.github.com/graphql",
      api: "graphql",
      params: { outerPageSize: 25, nestedPageSize: 20, reclassifyOnly },
    },
    fetch: {
      completedAt: nowIso,
      updatedAtWatermark: state.updatedAtWatermark,
      backfillComplete: state.backfillComplete,
    },
    generatedAt: nowIso,
  };

  writeOutputs({
    derivedDir: join(ROOT, DERIVED_DIR),
    rawDir,
    output,
    raw: { repo: repoSlug, prs, issues },
    state,
    meta,
    snapshotDate: nowIso.slice(0, 10),
  });

  console.log(
    `[run] wrote derived data to ${DERIVED_DIR}/ and raw history to ${RAW_DIR}/ ` +
      `(snapshot ${nowIso.slice(0, 10)}). historyComplete=${state.backfillComplete}.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
