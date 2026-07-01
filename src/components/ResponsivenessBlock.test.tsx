import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ResponsivenessBlock } from "./ResponsivenessBlock.tsx";
import type { ResponsivenessStats } from "../types.ts";

const stats: ResponsivenessStats = {
  medianHours: 48,
  p15Hours: 12,
  p85Hours: 120,
  medianTimeToMergeHours: 216,
  respondedCount: 10,
  eligibleForNeverAnswered: 8,
  neverAnsweredCount: 2,
  neverAnsweredRatio: 0.25,
};

afterEach(cleanup);

describe("ResponsivenessBlock", () => {
  it("co-presents median, its range and N, and never-answered with N (median never alone)", () => {
    render(<ResponsivenessBlock stats={stats} />);
    // All three figures present together.
    expect(screen.getByText("Time to first response (median)")).toBeInTheDocument();
    expect(screen.getByText("Time to merge (median)")).toBeInTheDocument();
    expect(screen.getByText("Never answered")).toBeInTheDocument();
    // Median is accompanied by its p15–p85 range and responded N.
    expect(screen.getByText(/p15–p85/)).toHaveTextContent(/over 10 responded PRs/);
    // Never-answered shows the denominator (right-censoring surfaced).
    expect(screen.getByText(/2 of 8 PRs past the grace window/)).toBeInTheDocument();
  });

  it("shows an empty note when there is no external PR activity", () => {
    const empty: ResponsivenessStats = {
      medianHours: null,
      p15Hours: null,
      p85Hours: null,
      medianTimeToMergeHours: null,
      respondedCount: 0,
      eligibleForNeverAnswered: 0,
      neverAnsweredCount: 0,
      neverAnsweredRatio: null,
    };
    render(<ResponsivenessBlock stats={empty} />);
    expect(screen.getByText(/No external PR activity/)).toBeInTheDocument();
  });
});
