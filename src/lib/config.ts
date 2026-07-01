// Config loading + validation shared by the pipeline and the app.
//
// These functions are environment-agnostic: they validate already-parsed
// objects. The app passes JSON imported via Vite; the pipeline passes the
// result of fs.readFileSync + JSON.parse. `parseJson` is provided for the
// malformed-JSON case so errors name the offending file.

import type { BotsConfig, Classification, Overrides, ReposConfig } from "../types.ts";

const DEFAULT_STALENESS_DAYS = 14;
const DEFAULT_RESPONSE_GRACE_DAYS = 14;
const DEFAULT_REPORTING_COVERAGE_THRESHOLD = 0.8;

class ConfigError extends Error {
  constructor(source: string, message: string) {
    super(`${source}: ${message}`);
    this.name = "ConfigError";
  }
}

/** Parse JSON text, throwing a clear error that names the source file. */
export function parseJson(text: string, source: string): unknown {
  try {
    return JSON.parse(text);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new ConfigError(source, `invalid JSON — ${detail}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(
  value: unknown,
  source: string,
  field: string,
): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new ConfigError(source, `"${field}" must be a non-empty string`);
  }
  return value;
}

function optionalNumber(
  value: unknown,
  source: string,
  field: string,
  fallback: number,
): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ConfigError(source, `"${field}" must be a finite number`);
  }
  return value;
}

export function parseReposConfig(
  raw: unknown,
  source = "config/repos.json",
): ReposConfig {
  if (!isRecord(raw)) {
    throw new ConfigError(source, "expected a JSON object");
  }

  const reposRaw = raw.repos;
  if (!Array.isArray(reposRaw) || reposRaw.length === 0) {
    throw new ConfigError(source, `"repos" must be a non-empty array`);
  }

  const repos = reposRaw.map((entry, i) => {
    if (!isRecord(entry)) {
      throw new ConfigError(source, `repos[${i}] must be an object`);
    }
    return {
      owner: requireString(entry.owner, source, `repos[${i}].owner`),
      name: requireString(entry.name, source, `repos[${i}].name`),
      label: requireString(entry.label, source, `repos[${i}].label`),
    };
  });

  const slugs = repos.map((r) => `${r.owner}/${r.name}`);

  let defaultRepo: string;
  if (raw.defaultRepo === undefined) {
    if (repos.length > 1) {
      throw new ConfigError(
        source,
        `"defaultRepo" is required when multiple repos are configured`,
      );
    }
    defaultRepo = slugs[0];
  } else {
    defaultRepo = requireString(raw.defaultRepo, source, "defaultRepo");
    if (!slugs.includes(defaultRepo)) {
      throw new ConfigError(
        source,
        `"defaultRepo" (${defaultRepo}) does not match any configured repo (${slugs.join(", ")})`,
      );
    }
  }

  const reportingReadyCoverageThreshold = optionalNumber(
    raw.reportingReadyCoverageThreshold,
    source,
    "reportingReadyCoverageThreshold",
    DEFAULT_REPORTING_COVERAGE_THRESHOLD,
  );
  if (
    reportingReadyCoverageThreshold < 0 ||
    reportingReadyCoverageThreshold > 1
  ) {
    throw new ConfigError(
      source,
      `"reportingReadyCoverageThreshold" must be between 0 and 1`,
    );
  }

  return {
    repos,
    defaultRepo,
    stalenessThresholdDays: optionalNumber(
      raw.stalenessThresholdDays,
      source,
      "stalenessThresholdDays",
      DEFAULT_STALENESS_DAYS,
    ),
    responseGraceDays: optionalNumber(
      raw.responseGraceDays,
      source,
      "responseGraceDays",
      DEFAULT_RESPONSE_GRACE_DAYS,
    ),
    reportingReadyCoverageThreshold,
  };
}

export function parseBotsConfig(
  raw: unknown,
  source = "config/bots.json",
): BotsConfig {
  if (!isRecord(raw)) {
    throw new ConfigError(source, "expected a JSON object");
  }

  const logins = raw.logins ?? [];
  const patterns = raw.patterns ?? [];

  if (!Array.isArray(logins) || logins.some((l) => typeof l !== "string")) {
    throw new ConfigError(source, `"logins" must be an array of strings`);
  }
  if (
    !Array.isArray(patterns) ||
    patterns.some((p) => typeof p !== "string")
  ) {
    throw new ConfigError(source, `"patterns" must be an array of strings`);
  }

  // Validate that each pattern compiles as a RegExp so a bad config fails
  // loudly here rather than silently never matching at classification time.
  for (const pattern of patterns as string[]) {
    try {
      new RegExp(pattern);
    } catch {
      throw new ConfigError(source, `invalid regex pattern: "${pattern}"`);
    }
  }

  return { logins: logins as string[], patterns: patterns as string[] };
}

/** Resolve a "owner/name" slug into the matching RepoRef from config. */
export function resolveRepo(config: ReposConfig, slug: string) {
  return config.repos.find((r) => `${r.owner}/${r.name}` === slug);
}

/**
 * Validate an overrides.json payload. Used by the pipeline on load and by the
 * Admin panel as a client-side integrity guard before committing (Unit 10).
 */
export function parseOverrides(
  raw: unknown,
  source = "overrides.json",
): Overrides {
  if (!isRecord(raw)) throw new ConfigError(source, "expected a JSON object");

  const contributorsRaw = raw.contributors ?? {};
  if (!isRecord(contributorsRaw)) {
    throw new ConfigError(source, `"contributors" must be an object`);
  }
  const contributors: Record<string, Classification> = {};
  for (const [login, value] of Object.entries(contributorsRaw)) {
    if (value !== "internal" && value !== "external") {
      throw new ConfigError(
        source,
        `contributors["${login}"] must be "internal" or "external" (got ${JSON.stringify(value)})`,
      );
    }
    contributors[login] = value;
  }

  return {
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "1970-01-01T00:00:00Z",
    updatedBy: typeof raw.updatedBy === "string" ? raw.updatedBy : "",
    contributors,
  };
}
