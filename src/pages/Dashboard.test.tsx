import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Operational } from "./Dashboard.tsx";
import type { Current, QueueItem } from "../types.ts";
import type { Resource } from "../hooks/useResource.ts";

function pr(overrides: Partial<QueueItem>): QueueItem {
  return {
    number: 1,
    title: "PR",
    author: "dev",
    createdAt: "2026-06-01T00:00:00Z",
    ageDays: 5,
    isStale: false,
    url: "https://github.com/o/r/pull/1",
    classification: "external",
    ...overrides,
  };
}

const current: Current = {
  generatedAt: "2026-07-01T00:00:00Z",
  repo: "HHS/simpler-grants-gov",
  commitSha: "abc",
  historyComplete: true,
  summary: {
    openExternalPRCount: 2,
    openExternalIssueCount: 0,
    stalePRCount: 1,
    oldestOpenPRAgeDays: 30,
    awaitingFirstResponseCount: 1,
  },
  openExternalPRs: [
    pr({ number: 2, title: "Old PR", ageDays: 30, isStale: true }),
    pr({ number: 3, title: "New PR", ageDays: 5 }),
  ],
  openExternalIssues: [],
};

const okResource: Resource<Current> = { status: "ok", data: current };

afterEach(cleanup);

describe("Operational view", () => {
  it("shows summary cards including awaiting-first-response", () => {
    render(<Operational resource={okResource} />);
    expect(screen.getByText("Awaiting first response")).toBeInTheDocument();
    // The stale card value (label disambiguated from the row badge).
    const staleCard = screen.getByText("Stale PRs").closest(".summary-card");
    expect(staleCard).toHaveTextContent("1");
  });

  it("lists open external PRs and marks the stale one", () => {
    render(<Operational resource={okResource} />);
    expect(screen.getByRole("link", { name: "Old PR" })).toBeInTheDocument();
    expect(screen.getByText("Stale")).toBeInTheDocument();
  });

  it("shows a per-widget empty message when there are no external issues", () => {
    render(<Operational resource={okResource} />);
    expect(screen.getByText("No open external issues right now.")).toBeInTheDocument();
  });

  it("delegates empty resource to the first-run EmptyState", () => {
    render(<Operational resource={{ status: "empty" }} />);
    expect(screen.getByRole("heading", { name: "No data yet" })).toBeInTheDocument();
  });
});
