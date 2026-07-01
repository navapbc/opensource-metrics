import { describe, expect, it, vi } from "vitest";
import {
  GitHubApiError,
  decodeBase64,
  encodeBase64,
  getOverridesFile,
  saveOverrides,
} from "./github.ts";
import type { Overrides } from "../types.ts";

const target = { owner: "navapbc", name: "opensource-metrics", branch: "main" };

const overrides: Overrides = {
  updatedAt: "2026-07-01T00:00:00Z",
  updatedBy: "brandontabaska",
  contributors: { octocat: "internal", "café-dev": "external" },
};

function jsonRes(status: number, body: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  } as Response;
}

describe("base64 (UTF-8 safe)", () => {
  it("round-trips non-ASCII content", () => {
    const text = '{"contributors":{"café-dev":"external","日本":"internal"}}';
    expect(decodeBase64(encodeBase64(text))).toBe(text);
  });
});

describe("getOverridesFile", () => {
  it("returns null sha + empty overrides on 404 (file not created yet)", async () => {
    const fetchImpl = vi.fn(async () => jsonRes(404, { message: "Not Found" }));
    const result = await getOverridesFile(target, null, fetchImpl as unknown as typeof fetch);
    expect(result.sha).toBeNull();
    expect(result.overrides.contributors).toEqual({});
  });

  it("decodes the committed overrides on 200", async () => {
    const content = encodeBase64(JSON.stringify(overrides));
    const fetchImpl = vi.fn(async () => jsonRes(200, { sha: "abc", content }));
    const result = await getOverridesFile(target, "tok", fetchImpl as unknown as typeof fetch);
    expect(result.sha).toBe("abc");
    expect(result.overrides.contributors.octocat).toBe("internal");
  });
});

describe("saveOverrides", () => {
  it("GETs the sha then PUTs with it (happy path)", async () => {
    const calls: { method: string; body?: string }[] = [];
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ method, body: init?.body as string });
      if (method === "GET") return jsonRes(200, { sha: "sha-1", content: encodeBase64("{}") });
      return jsonRes(200, { commit: { html_url: "https://github.com/commit/1" } });
    });

    const result = await saveOverrides(target, "tok", overrides, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.commitUrl).toBe("https://github.com/commit/1");
    const put = calls.find((c) => c.method === "PUT")!;
    expect(JSON.parse(put.body!).sha).toBe("sha-1");
  });

  it("recovers from a 409 by re-GETting a fresh sha and retrying", async () => {
    const shas = ["stale-sha", "fresh-sha"];
    let getCount = 0;
    let putCount = 0;
    const putShas: (string | undefined)[] = [];

    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") {
        return jsonRes(200, { sha: shas[getCount++], content: encodeBase64("{}") });
      }
      // PUT
      putShas.push(JSON.parse(init!.body as string).sha);
      putCount++;
      if (putCount === 1) return jsonRes(409, { message: "sha mismatch" });
      return jsonRes(200, { commit: { html_url: "https://github.com/commit/2" } });
    });

    const result = await saveOverrides(target, "tok", overrides, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result.commitUrl).toBe("https://github.com/commit/2");
    // First PUT used the stale sha and failed; second used the re-fetched sha.
    expect(putShas).toEqual(["stale-sha", "fresh-sha"]);
    // Never force-wrote: the retry used the fresh sha, not a blind write.
    expect(putCount).toBe(2);
  });

  it("does not retry a non-409 error (e.g. invalid token) and never logs the token", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") return jsonRes(200, { sha: "s", content: encodeBase64("{}") });
      return jsonRes(401, { message: "Bad credentials" });
    });

    const err = await saveOverrides(target, "secret-token", overrides, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }).catch((e) => e);

    expect(err).toBeInstanceOf(GitHubApiError);
    expect((err as GitHubApiError).status).toBe(401);
    expect((err as Error).message).not.toContain("secret-token");
    // GET once + PUT once, no retry.
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("rejects a malformed override payload before any network write", async () => {
    const fetchImpl = vi.fn();
    const bad = {
      updatedAt: "x",
      updatedBy: "y",
      contributors: { octocat: "maybe" },
    } as unknown as Overrides;
    await expect(
      saveOverrides(target, "tok", bad, { fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toThrowError(/internal.*external/i);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
