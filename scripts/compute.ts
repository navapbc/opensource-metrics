// Compute IO layer: takes the pure metric output + raw history and writes the
// deterministic derived JSON, dated snapshot, and a checksummed provenance
// manifest to disk. Derived files ship to public/data/ (a Vite build input, so
// Pages serves them — D10); the bulky raw history + state live under data/raw/.

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stableStringify } from "../src/lib/json.ts";
import type {
  Contributor,
  Current,
  FetchState,
  Manifest,
  RawHistory,
  Timeseries,
} from "../src/types.ts";
import type { ComputeOutput } from "../src/lib/metrics.ts";

/** Repo-relative layout (D10). Manifest keys use these stable labels. */
export const DERIVED_DIR = "public/data";
export const RAW_DIR = "data/raw";
export const MANIFEST_SCHEMA_VERSION = 1;

/** Hex SHA-256 of a UTF-8 string (FIPS 180-4). */
export function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export interface ManifestMeta {
  repo: string;
  node: string;
  packageVersions: Record<string, string>;
  source: Manifest["source"];
  fetch: Manifest["fetch"];
  generatedAt: string;
}

/** A file staged for writing: a stable manifest label + its serialized text. */
interface StagedFile {
  /** Repo-relative label used as the manifest key. */
  label: string;
  /** Absolute path to write to. */
  path: string;
  text: string;
}

export function buildManifest(
  files: { label: string; text: string }[],
  meta: ManifestMeta,
): Manifest {
  const fileEntries: Record<string, { sha256: string; bytes: number }> = {};
  for (const f of files) {
    fileEntries[f.label] = {
      sha256: sha256(f.text),
      bytes: Buffer.byteLength(f.text, "utf8"),
    };
  }
  return {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    generatedAt: meta.generatedAt,
    repo: meta.repo,
    source: meta.source,
    tool: { node: meta.node, packageVersions: meta.packageVersions },
    fetch: meta.fetch,
    files: fileEntries,
    provenance: [
      "Derived files are recomputed deterministically from data/raw/prs.json + issues.json.",
      "Counts reflect contributions observed as of the last full reconciliation (D2a).",
      "The manifest is not self-checksummed; generatedAt and fetch timestamps are time-varying.",
    ],
  };
}

export interface WriteOptions {
  /** Absolute path to the derived output dir (public/data). */
  derivedDir: string;
  /** Absolute path to the raw output dir (data/raw). */
  rawDir: string;
  output: ComputeOutput;
  raw: RawHistory;
  state: FetchState;
  meta: ManifestMeta;
  /** Snapshot date "YYYY-MM-DD" (UTC). */
  snapshotDate: string;
}

/**
 * Write all derived + raw files and the manifest. The manifest checksums every
 * derived and raw file but not itself. Returns the manifest for inspection.
 */
export function writeOutputs(opts: WriteOptions): Manifest {
  const { derivedDir, rawDir, output, raw, state, meta, snapshotDate } = opts;

  const snapshot = {
    date: snapshotDate,
    generatedAt: meta.generatedAt,
    repo: meta.repo,
    current: output.current,
    contributors: output.contributors,
    timeseries: output.timeseries,
  };

  // Order matters only for readability; content is deterministic per file.
  const staged: StagedFile[] = [
    stageDerived(derivedDir, "current.json", output.current),
    stageDerived(derivedDir, "contributors.json", output.contributors),
    stageDerived(derivedDir, "timeseries.json", output.timeseries),
    // Same-day re-runs overwrite the snapshot rather than duplicating.
    stageFile(
      join(derivedDir, "snapshots", `${snapshotDate}.json`),
      `${DERIVED_DIR}/snapshots/${snapshotDate}.json`,
      snapshot,
    ),
    stageRaw(rawDir, "prs.json", raw.prs),
    stageRaw(rawDir, "issues.json", raw.issues),
    stageRaw(rawDir, "state.json", state),
  ];

  for (const file of staged) {
    mkdirSync(dirname(file.path), { recursive: true });
    writeFileSync(file.path, file.text, "utf8");
  }

  const manifest = buildManifest(
    staged.map((f) => ({ label: f.label, text: f.text })),
    meta,
  );
  const manifestText = stableStringify(manifest);
  const manifestPath = join(derivedDir, "manifest.json");
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, manifestText, "utf8");

  return manifest;
}

function stageDerived(
  derivedDir: string,
  name: string,
  value: Current | Contributor[] | Timeseries,
): StagedFile {
  return stageFile(join(derivedDir, name), `${DERIVED_DIR}/${name}`, value);
}

function stageRaw(rawDir: string, name: string, value: unknown): StagedFile {
  return stageFile(join(rawDir, name), `${RAW_DIR}/${name}`, value);
}

function stageFile(path: string, label: string, value: unknown): StagedFile {
  return { path, label, text: stableStringify(value) };
}
