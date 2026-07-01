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

function contentFor(o: Partial<Overrides>): string {
  return encodeBase64(JSON.stringify({ updatedAt: "", updatedBy: "", contributors: {}, ...o }));
}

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
  it("merges edits over the remote and PUTs with the current sha (happy path)", async () => {
    const calls: { method: string; body?: string }[] = [];
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ method, body: init?.body as string });
      if (method === "GET") return jsonRes(200, { sha: "sha-1", content: contentFor({}) });
      return jsonRes(200, { commit: { html_url: "https://github.com/commit/1" } });
    });

    const result = await saveOverrides(target, "tok", { octocat: "internal" }, "me", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: "2026-07-01T00:00:00Z",
    });
    expect(result.commitUrl).toBe("https://github.com/commit/1");
    expect(result.overrides.contributors.octocat).toBe("internal");
    const put = calls.find((c) => c.method === "PUT")!;
    expect(JSON.parse(put.body!).sha).toBe("sha-1");
  });

  it("does NOT clobber a concurrent admin's changes (merges over fresh remote)", async () => {
    // Remote already has bob (added by another admin after this admin's load).
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") {
        return jsonRes(200, { sha: "sha-remote", content: contentFor({ contributors: { bob: "external" } }) });
      }
      return jsonRes(200, { commit: { html_url: "https://github.com/commit/x" } });
    });

    // This admin only toggled carol.
    const result = await saveOverrides(target, "tok", { carol: "external" }, "me", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    // bob is preserved, carol is added — no lost update.
    expect(result.overrides.contributors).toEqual({ bob: "external", carol: "external" });
    const put = fetchImpl.mock.calls.find(([, init]) => (init as RequestInit)?.method === "PUT")!;
    const sent = JSON.parse((put[1] as RequestInit).body as string);
    expect(JSON.parse(decodeBase64(sent.content)).contributors).toEqual({
      bob: "external",
      carol: "external",
    });
  });

  it("recovers from a 409 by re-reading and re-merging over the fresh remote", async () => {
    const shas = ["stale-sha", "fresh-sha"];
    let getCount = 0;
    let putCount = 0;
    const putShas: (string | undefined)[] = [];

    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") {
        return jsonRes(200, { sha: shas[getCount++], content: contentFor({}) });
      }
      putShas.push(JSON.parse(init!.body as string).sha);
      putCount++;
      if (putCount === 1) return jsonRes(409, { message: "sha mismatch" });
      return jsonRes(200, { commit: { html_url: "https://github.com/commit/2" } });
    });

    const result = await saveOverrides(target, "tok", { octocat: "internal" }, "me", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result.commitUrl).toBe("https://github.com/commit/2");
    // Re-read a fresh sha and retried; never force-wrote a stale sha.
    expect(putShas).toEqual(["stale-sha", "fresh-sha"]);
    expect(putCount).toBe(2);
  });

  it("does not retry a non-409 error (e.g. invalid token) and never logs the token", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") return jsonRes(200, { sha: "s", content: contentFor({}) });
      return jsonRes(401, { message: "Bad credentials" });
    });

    const err = await saveOverrides(target, "secret-token", { octocat: "internal" }, "me", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }).catch((e) => e);

    expect(err).toBeInstanceOf(GitHubApiError);
    expect((err as GitHubApiError).status).toBe(401);
    expect((err as Error).message).not.toContain("secret-token");
    expect(fetchImpl).toHaveBeenCalledTimes(2); // GET + PUT, no retry
  });

  it("rejects malformed edits before any network write", async () => {
    const fetchImpl = vi.fn();
    const bad = { octocat: "maybe" } as unknown as Parameters<typeof saveOverrides>[2];
    await expect(
      saveOverrides(target, "tok", bad, "me", { fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toThrowError(/internal.*external/i);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
