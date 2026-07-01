// The single write seam: commits overrides.json to the dashboard repo via the
// GitHub Contents API. Uses plain fetch (no Octokit in the browser bundle —
// stricter for CSP: nothing to exfiltrate from a big dependency), sends the PAT
// ONLY as an Authorization header, encodes content UTF-8-safe, and recovers
// from a stale-sha 409 by re-GETting and retrying (bounded). Writes are serial.

import { parseOverrides } from "./config.ts";
import { stableStringify } from "./json.ts";
import type { Classification, Overrides } from "../types.ts";

/** An edit set: login -> classification, or null to remove the override. */
export type OverrideEdits = Record<string, Classification | null>;

const GITHUB_API = "https://api.github.com";
const API_VERSION = "2022-11-28";
const OVERRIDES_PATH = "overrides.json";
const REQUEST_TIMEOUT_MS = 15000;

/** Abort a request that hangs, so the admin UI never stalls indefinitely. */
function requestTimeout(): AbortSignal {
  return AbortSignal.timeout(REQUEST_TIMEOUT_MS);
}

export interface GitHubTarget {
  owner: string;
  name: string;
  branch: string;
}

export class GitHubApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "GitHubApiError";
  }
}

/** UTF-8-safe base64 encode (TextEncoder + btoa; no Buffer in the browser). */
export function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** UTF-8-safe base64 decode. */
export function decodeBase64(base64: string): string {
  const binary = atob(base64.replace(/\n/g, ""));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function authHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": API_VERSION,
  };
}

/** Sanitize error bodies so a token can never be echoed into a message. */
async function errorMessage(res: Response): Promise<string> {
  let detail = "";
  try {
    const body = (await res.json()) as { message?: string };
    detail = body.message ?? "";
  } catch {
    /* ignore */
  }
  return detail || `HTTP ${res.status}`;
}

export interface OverridesFile {
  /** Blob SHA for optimistic concurrency; null if the file doesn't exist yet. */
  sha: string | null;
  overrides: Overrides;
}

/**
 * Read the current overrides.json (public read; token optional but raises the
 * rate limit). A 404 means the file doesn't exist yet -> null sha + empty set.
 */
export async function getOverridesFile(
  target: GitHubTarget,
  token: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<OverridesFile> {
  const url = `${GITHUB_API}/repos/${target.owner}/${target.name}/contents/${OVERRIDES_PATH}?ref=${target.branch}`;
  const res = await fetchImpl(url, {
    headers: token
      ? authHeaders(token)
      : { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": API_VERSION },
    signal: requestTimeout(),
  });

  if (res.status === 404) {
    return {
      sha: null,
      overrides: { updatedAt: "1970-01-01T00:00:00Z", updatedBy: "", contributors: {} },
    };
  }
  if (!res.ok) throw new GitHubApiError(res.status, await errorMessage(res));

  const body = (await res.json()) as { sha: string; content: string };
  const overrides = parseOverrides(JSON.parse(decodeBase64(body.content)));
  return { sha: body.sha, overrides };
}

/** The GitHub login of the token holder, used to stamp updatedBy. */
export async function getAuthenticatedLogin(
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchImpl(`${GITHUB_API}/user`, {
    headers: authHeaders(token),
    signal: requestTimeout(),
  });
  if (!res.ok) throw new GitHubApiError(res.status, await errorMessage(res));
  const body = (await res.json()) as { login: string };
  return body.login;
}

async function putOverrides(
  target: GitHubTarget,
  token: string,
  contentBase64: string,
  sha: string | null,
  fetchImpl: typeof fetch,
): Promise<{ commitUrl: string }> {
  const url = `${GITHUB_API}/repos/${target.owner}/${target.name}/contents/${OVERRIDES_PATH}`;
  const res = await fetchImpl(url, {
    method: "PUT",
    headers: { ...authHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "chore(overrides): update contributor classifications",
      content: contentBase64,
      branch: target.branch,
      ...(sha ? { sha } : {}),
    }),
    signal: requestTimeout(),
  });
  if (!res.ok) throw new GitHubApiError(res.status, await errorMessage(res));
  const body = (await res.json()) as { commit: { html_url: string } };
  return { commitUrl: body.commit.html_url };
}

/** Apply an edit set over a base overrides map, returning a new Overrides. */
export function applyEdits(
  base: Overrides,
  edits: OverrideEdits,
  updatedBy: string,
  updatedAt: string,
): Overrides {
  const contributors: Record<string, Classification> = { ...base.contributors };
  for (const [login, value] of Object.entries(edits)) {
    if (value === null) delete contributors[login];
    else contributors[login] = value;
  }
  return { updatedAt, updatedBy, contributors };
}

function validateEdits(edits: OverrideEdits): void {
  for (const [login, value] of Object.entries(edits)) {
    if (value !== null && value !== "internal" && value !== "external") {
      throw new Error(
        `Invalid override for "${login}": expected "internal", "external", or null`,
      );
    }
  }
}

/**
 * Commit override edits. To avoid clobbering a concurrent admin's changes, this
 * merges only the caller's changed logins over a FRESHLY-READ remote map on
 * every attempt (not a stale page-load snapshot): GET current file+sha -> merge
 * edits -> validate -> PUT with that sha. A 409 (someone committed in between)
 * re-reads and re-merges rather than force-writing stale content. Returns the
 * committed overrides so the caller can refresh its local view.
 */
export async function saveOverrides(
  target: GitHubTarget,
  token: string,
  edits: OverrideEdits,
  updatedBy: string,
  options: { maxRetries?: number; fetchImpl?: typeof fetch; now?: string } = {},
): Promise<{ commitUrl: string; overrides: Overrides }> {
  const { maxRetries = 2, fetchImpl = fetch, now } = options;

  // Reject malformed edits before any network call (integrity guard).
  validateEdits(edits);

  for (let attempt = 0; ; attempt++) {
    const current = await getOverridesFile(target, token, fetchImpl);
    const merged = applyEdits(
      current.overrides,
      edits,
      updatedBy,
      now ?? new Date().toISOString(),
    );
    parseOverrides(merged); // integrity guard on the merged result
    const content = encodeBase64(stableStringify(merged));
    try {
      const { commitUrl } = await putOverrides(
        target,
        token,
        content,
        current.sha,
        fetchImpl,
      );
      return { commitUrl, overrides: merged };
    } catch (err) {
      if (err instanceof GitHubApiError && err.status === 409 && attempt < maxRetries) {
        // Someone committed between our GET and PUT — re-read and re-merge.
        continue;
      }
      throw err;
    }
  }
}

/** Optionally dispatch the Refresh data workflow (pre-report reconciliation, D1). */
export async function dispatchRefresh(
  target: GitHubTarget,
  token: string,
  mode: "fetch" | "reconcile" | "reclassify" = "fetch",
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const url = `${GITHUB_API}/repos/${target.owner}/${target.name}/actions/workflows/refresh-data.yml/dispatches`;
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { ...authHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify({ ref: target.branch, inputs: { mode } }),
    signal: requestTimeout(),
  });
  if (!res.ok) throw new GitHubApiError(res.status, await errorMessage(res));
}
