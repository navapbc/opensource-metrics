import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  DERIVED_DIR,
  RAW_DIR,
  buildManifest,
  sha256,
  writeOutputs,
  type ManifestMeta,
} from "./compute.ts";
import { computeMetrics } from "../src/lib/metrics.ts";
import type { BotsConfig, Overrides, RawHistory } from "../src/types.ts";
import { initialState } from "../src/lib/github-graphql.ts";

const NOW = new Date("2026-07-01T06:00:00Z").getTime();

const bots: BotsConfig = { logins: [], patterns: ["\\[bot\\]$"] };
const overrides: Overrides = {
  updatedAt: "2026-07-01T00:00:00Z",
  updatedBy: "tester",
  contributors: {},
};

const raw: RawHistory = {
  repo: "o/r",
  prs: [
    {
      number: 1,
      title: "Fix",
      url: "https://github.com/o/r/pull/1",
      author: { login: "ext", typename: "User", avatarUrl: "https://a/ext" },
      createdAt: "2026-05-01T00:00:00Z",
      mergedAt: "2026-05-05T00:00:00Z",
      closedAt: null,
      state: "MERGED",
      isCrossRepository: true,
      headRepositoryIsFork: true,
      headRepositoryExists: true,
      selfMerged: false,
      reviews: [],
      comments: [],
    },
  ],
  issues: [],
};

const state = { ...initialState("o/r"), backfillComplete: true };

const meta: ManifestMeta = {
  repo: "o/r",
  node: "v20.19.0",
  packageVersions: { vite: "8.1.2" },
  source: { endpoint: "https://api.github.com/graphql", api: "graphql", params: { pageSize: 25 } },
  fetch: { completedAt: "2026-07-01T06:00:00Z", updatedAtWatermark: null, backfillComplete: true },
  generatedAt: "2026-07-01T06:00:00Z",
};

function build() {
  const output = computeMetrics({
    repo: "o/r",
    prs: raw.prs,
    issues: raw.issues,
    overrides,
    bots,
    stalenessThresholdDays: 14,
    responseGraceDays: 14,
    now: NOW,
    backfillComplete: true,
    commitSha: null,
  });
  return output;
}

describe("sha256", () => {
  it("is a stable 64-char hex digest", () => {
    const a = sha256("hello");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(sha256("hello"));
    expect(a).not.toBe(sha256("world"));
  });
});

describe("buildManifest", () => {
  it("checksums each file and does not include itself", () => {
    const files = [
      { label: "public/data/current.json", text: "{}\n" },
      { label: "data/raw/prs.json", text: "[]\n" },
    ];
    const manifest = buildManifest(files, meta);
    expect(manifest.files["public/data/current.json"].sha256).toBe(sha256("{}\n"));
    expect(manifest.files["data/raw/prs.json"].bytes).toBe(3);
    expect(manifest.files["manifest.json"]).toBeUndefined();
    expect(manifest.schemaVersion).toBe(1);
  });
});

describe("writeOutputs", () => {
  let dir: string;
  let derivedDir: string;
  let rawDir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "oss-metrics-"));
    derivedDir = join(dir, DERIVED_DIR);
    rawDir = join(dir, RAW_DIR);
    writeOutputs({
      derivedDir,
      rawDir,
      output: build(),
      raw,
      state,
      meta,
      snapshotDate: "2026-07-01",
    });
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("writes derived files to public/data and raw to data/raw", () => {
    expect(readdirSync(derivedDir).sort()).toEqual([
      "contributors.json",
      "current.json",
      "manifest.json",
      "snapshots",
      "timeseries.json",
    ]);
    expect(readdirSync(rawDir).sort()).toEqual(["issues.json", "prs.json", "state.json"]);
    expect(readdirSync(join(derivedDir, "snapshots"))).toEqual(["2026-07-01.json"]);
  });

  it("manifest SHA-256 of every file matches the bytes on disk", () => {
    const manifest = JSON.parse(readFileSync(join(derivedDir, "manifest.json"), "utf8"));
    const pathFor = (label: string) => join(dir, label);
    for (const [label, entry] of Object.entries(manifest.files) as [
      string,
      { sha256: string; bytes: number },
    ][]) {
      const text = readFileSync(pathFor(label), "utf8");
      expect(sha256(text)).toBe(entry.sha256);
      expect(Buffer.byteLength(text, "utf8")).toBe(entry.bytes);
    }
  });

  it("re-running overwrites the same-day snapshot instead of duplicating", () => {
    writeOutputs({
      derivedDir,
      rawDir,
      output: build(),
      raw,
      state,
      meta,
      snapshotDate: "2026-07-01",
    });
    expect(readdirSync(join(derivedDir, "snapshots"))).toEqual(["2026-07-01.json"]);
  });

  it("derived files are byte-identical on re-run (determinism)", () => {
    const before = readFileSync(join(derivedDir, "timeseries.json"), "utf8");
    writeOutputs({ derivedDir, rawDir, output: build(), raw, state, meta, snapshotDate: "2026-07-01" });
    const after = readFileSync(join(derivedDir, "timeseries.json"), "utf8");
    expect(after).toBe(before);
  });
});
