import { describe, expect, it } from "vitest";
import { parseBotsConfig, parseJson, parseReposConfig } from "./config.ts";
// Vite resolves JSON imports; round-trips the actual committed config files.
import committedRepos from "../../config/repos.json";
import committedBots from "../../config/bots.json";

describe("parseReposConfig", () => {
  it("parses a valid single-repo config with defaults applied", () => {
    const config = parseReposConfig({
      repos: [{ owner: "HHS", name: "simpler-grants-gov", label: "Simpler" }],
    });
    // defaultRepo derived from the single repo; thresholds default.
    expect(config.defaultRepo).toBe("HHS/simpler-grants-gov");
    expect(config.stalenessThresholdDays).toBe(14);
    expect(config.responseGraceDays).toBe(14);
    expect(config.reportingReadyCoverageThreshold).toBe(0.8);
  });

  it("keeps explicit thresholds and defaultRepo", () => {
    const config = parseReposConfig({
      repos: [
        { owner: "a", name: "one", label: "One" },
        { owner: "b", name: "two", label: "Two" },
      ],
      defaultRepo: "b/two",
      stalenessThresholdDays: 30,
      responseGraceDays: 7,
      reportingReadyCoverageThreshold: 0.9,
    });
    expect(config.defaultRepo).toBe("b/two");
    expect(config.stalenessThresholdDays).toBe(30);
    expect(config.responseGraceDays).toBe(7);
    expect(config.reportingReadyCoverageThreshold).toBe(0.9);
  });

  it("errors when defaultRepo is missing with multiple repos", () => {
    expect(() =>
      parseReposConfig({
        repos: [
          { owner: "a", name: "one", label: "One" },
          { owner: "b", name: "two", label: "Two" },
        ],
      }),
    ).toThrowError(/defaultRepo.*required/i);
  });

  it("errors when defaultRepo does not match a configured repo", () => {
    expect(() =>
      parseReposConfig({
        repos: [{ owner: "a", name: "one", label: "One" }],
        defaultRepo: "z/nope",
      }),
    ).toThrowError(/does not match/i);
  });

  it("errors on an empty repos array, naming the file", () => {
    expect(() => parseReposConfig({ repos: [] }, "config/repos.json")).toThrowError(
      /config\/repos\.json.*non-empty/i,
    );
  });

  it("errors when coverage threshold is out of range", () => {
    expect(() =>
      parseReposConfig({
        repos: [{ owner: "a", name: "one", label: "One" }],
        reportingReadyCoverageThreshold: 1.5,
      }),
    ).toThrowError(/between 0 and 1/i);
  });

  it("round-trips the committed config/repos.json", () => {
    const config = parseReposConfig(committedRepos);
    expect(config.repos.length).toBeGreaterThan(0);
    expect(config.defaultRepo).toBe("HHS/simpler-grants-gov");
  });
});

describe("parseBotsConfig", () => {
  it("parses logins and patterns", () => {
    const config = parseBotsConfig({
      logins: ["dependabot[bot]"],
      patterns: ["\\[bot\\]$"],
    });
    expect(config.logins).toContain("dependabot[bot]");
    expect(config.patterns).toContain("\\[bot\\]$");
  });

  it("defaults missing arrays to empty", () => {
    const config = parseBotsConfig({});
    expect(config.logins).toEqual([]);
    expect(config.patterns).toEqual([]);
  });

  it("errors on an invalid regex pattern", () => {
    expect(() =>
      parseBotsConfig({ logins: [], patterns: ["([unclosed"] }),
    ).toThrowError(/invalid regex/i);
  });

  it("round-trips the committed config/bots.json", () => {
    const config = parseBotsConfig(committedBots);
    expect(config.patterns).toContain("\\[bot\\]$");
  });
});

describe("parseJson", () => {
  it("parses valid JSON", () => {
    expect(parseJson('{"a":1}', "x.json")).toEqual({ a: 1 });
  });

  it("throws an error naming the file on malformed JSON", () => {
    expect(() => parseJson("{ not json", "config/repos.json")).toThrowError(
      /config\/repos\.json.*invalid JSON/i,
    );
  });
});
