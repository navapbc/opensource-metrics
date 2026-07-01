import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { TrendChart } from "./TrendChart.tsx";
import type { TimeseriesMonth } from "../../types.ts";

const monthly: TimeseriesMonth[] = [
  {
    month: "2026-05",
    externalPRsOpened: 4,
    externalPRsMerged: 2,
    externalPRsClosedWithoutMerge: 1,
    externalIssuesOpened: 3,
    uniqueExternalContributors: 3,
    newExternalContributors: 2,
    returningExternalContributors: 1,
  },
];

afterEach(cleanup);

describe("TrendChart", () => {
  it("renders the chart figure and a data-table equivalent", () => {
    render(<TrendChart monthly={monthly} />);
    // The chart region (ResponsiveContainer renders at 0 size in jsdom, so we
    // assert on the accessible figure + the data-table alternative, which is
    // deterministic).
    expect(screen.getByRole("group", { name: "Contributions over time" })).toBeInTheDocument();
    expect(screen.getByText(/Show data table/)).toBeInTheDocument();
    // The data-table equivalent carries the underlying values.
    expect(screen.getByRole("cell", { name: "2026-05" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "PRs merged" })).toBeInTheDocument();
  });
});
