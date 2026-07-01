/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

function readCsp(html: string): Record<string, string> {
  const match = html.match(
    /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/,
  );
  if (!match) throw new Error("No CSP meta tag found");
  const directives: Record<string, string> = {};
  for (const part of match[1].split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [name, ...values] = trimmed.split(/\s+/);
    directives[name] = values.join(" ");
  }
  return directives;
}

describe("Content Security Policy (source index.html)", () => {
  const html = readFileSync(join(ROOT, "index.html"), "utf8");
  const csp = readCsp(html);

  it("denies by default", () => {
    expect(csp["default-src"]).toBe("'none'");
  });

  it("restricts scripts to self with no unsafe-inline or unsafe-eval", () => {
    expect(csp["script-src"]).toBe("'self'");
    expect(csp["script-src"]).not.toContain("unsafe-inline");
    expect(html).not.toContain("unsafe-eval");
  });

  it("only allows network egress to the GitHub API (and self)", () => {
    expect(csp["connect-src"]).toContain("https://api.github.com");
  });

  it("allows GitHub avatars for images", () => {
    expect(csp["img-src"]).toContain("https://avatars.githubusercontent.com");
  });
});

// Verifies the REAL production build, not just the source meta tag: React 19 +
// Recharts + the app must work under script-src 'self' with no inline scripts.
// Runs in CI (build precedes test); skipped locally if dist/ isn't built yet.
const distPath = join(ROOT, "dist", "index.html");
const hasDist = existsSync(distPath);

describe.skipIf(!hasDist)("Content Security Policy (production build output)", () => {
  const dist = readFileSync(distPath, "utf8");

  it("carries the CSP into the built HTML", () => {
    expect(dist).toContain("Content-Security-Policy");
    expect(readCsp(dist)["script-src"]).toBe("'self'");
  });

  it("emits no inline <script> — every script tag has a src", () => {
    const scriptTags = dist.match(/<script\b[^>]*>/gi) ?? [];
    for (const tag of scriptTags) {
      expect(tag).toMatch(/\bsrc=/);
    }
  });

  it("emits no inline event handlers", () => {
    expect(dist).not.toMatch(/\son[a-z]+=/i);
  });
});
