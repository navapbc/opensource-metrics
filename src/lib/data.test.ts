import { describe, expect, it, vi } from "vitest";
import { DataNotFoundError, fetchData } from "./data.ts";

function res(status: number, body: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  } as Response;
}

describe("fetchData", () => {
  it("returns parsed JSON on 200", async () => {
    const fetchImpl = vi.fn(async () => res(200, { hello: "world" }));
    await expect(fetchData("current.json", fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      hello: "world",
    });
  });

  it("throws DataNotFoundError on 404 (first-run empty state)", async () => {
    const fetchImpl = vi.fn(async () => res(404, null));
    await expect(
      fetchData("current.json", fetchImpl as unknown as typeof fetch),
    ).rejects.toBeInstanceOf(DataNotFoundError);
  });

  it("throws a generic error on other non-ok responses", async () => {
    const fetchImpl = vi.fn(async () => res(500, null));
    await expect(
      fetchData("current.json", fetchImpl as unknown as typeof fetch),
    ).rejects.toThrowError(/HTTP 500/);
  });
});
