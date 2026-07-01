import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { QueueTable } from "./QueueTable.tsx";
import type { QueueItem } from "../types.ts";

function item(overrides: Partial<QueueItem>): QueueItem {
  return {
    number: 1,
    title: "Fix typo",
    author: "some-dev",
    createdAt: "2026-06-01T00:00:00Z",
    ageDays: 5,
    isStale: false,
    url: "https://github.com/o/r/pull/1",
    classification: "external",
    ...overrides,
  };
}

afterEach(cleanup);

describe("QueueTable", () => {
  it("renders a per-widget empty state (not an empty table) when there are no items", () => {
    render(<QueueTable items={[]} caption="Open external PRs" emptyMessage="No open external PRs." />);
    expect(screen.getByText("No open external PRs.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("marks stale rows with a badge and links titles out", () => {
    render(
      <QueueTable
        items={[item({ number: 7, isStale: true, url: "https://github.com/o/r/pull/7" })]}
        caption="Open external PRs"
        emptyMessage="none"
      />,
    );
    const row = screen.getByRole("row", { name: /Fix typo/ });
    expect(within(row).getByText("Stale")).toBeInTheDocument();
    const link = within(row).getByRole("link", { name: "Fix typo" });
    expect(link).toHaveAttribute("href", "https://github.com/o/r/pull/7");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("shows age in days and the author", () => {
    render(
      <QueueTable
        items={[item({ ageDays: 21, author: "octocat" })]}
        caption="Open external PRs"
        emptyMessage="none"
      />,
    );
    expect(screen.getByText("21d")).toBeInTheDocument();
    expect(screen.getByText("octocat")).toBeInTheDocument();
  });
});
