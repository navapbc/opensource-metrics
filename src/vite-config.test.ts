import { describe, expect, it } from "vitest";
import { BASE_PATH } from "./lib/base.ts";

// Minimal scaffold test (plan Unit 1). The base path must match the GitHub
// Pages project-site URL (/<repo>/) so built asset URLs and the runtime data
// fetch (import.meta.env.BASE_URL + "data/...") resolve correctly.
describe("vite base path", () => {
  it("is the repository project-site path", () => {
    expect(BASE_PATH).toBe("/opensource-metrics/");
  });

  it("is absolute and trailing-slashed so BASE_URL joins cleanly", () => {
    expect(BASE_PATH.startsWith("/")).toBe(true);
    expect(BASE_PATH.endsWith("/")).toBe(true);
  });
});
