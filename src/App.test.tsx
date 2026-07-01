import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "./App.tsx";
import type { Current } from "./types.ts";

const freshCurrent: Current = {
  generatedAt: new Date().toISOString(),
  repo: "HHS/simpler-grants-gov",
  commitSha: "abc1234def",
  historyComplete: true,
  summary: {
    openExternalPRCount: 3,
    openExternalIssueCount: 1,
    stalePRCount: 1,
    oldestOpenPRAgeDays: 20,
    awaitingFirstResponseCount: 2,
  },
  openExternalPRs: [],
  openExternalIssues: [],
};

type Entry = { status?: number; body?: unknown };

function stubFetch(map: Record<string, Entry>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const key = Object.keys(map).find((k) => url.includes(k));
      const entry = key ? map[key] : { status: 404 };
      const status = entry.status ?? 200;
      return {
        status,
        ok: status >= 200 && status < 300,
        json: async () => entry.body,
      } as Response;
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("App shell", () => {
  it("renders the Operational view and freshness header on success", async () => {
    stubFetch({ "current.json": { body: freshCurrent } });
    render(<App />);
    expect(
      await screen.findByRole("heading", { name: "Operational" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Data as of/)).toBeInTheDocument();
    expect(screen.getByText(/snapshot abc1234/)).toBeInTheDocument();
  });

  it("shows the EmptyState (not an error) when data files are missing", async () => {
    stubFetch({ "current.json": { status: 404 } });
    render(<App />);
    expect(await screen.findByRole("heading", { name: "No data yet" })).toBeInTheDocument();
  });

  it("shows a distinct ErrorState on a non-404 failure", async () => {
    stubFetch({ "current.json": { status: 500 } });
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Couldn’t load/);
  });

  it("shows a loading skeleton before data resolves", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    render(<App />);
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
  });

  it("renders the StaleBanner when data is old", async () => {
    const stale = {
      ...freshCurrent,
      generatedAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
    };
    stubFetch({ "current.json": { body: stale } });
    render(<App />);
    expect(await screen.findByText(/Data may be stale/)).toBeInTheDocument();
  });

  it("navigates to Admin via the tablist without mounting Admin inside Operational", async () => {
    stubFetch({
      "current.json": { body: freshCurrent },
      "contributors.json": { body: [] },
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Operational" });

    // Admin content is not present on the default (operational) route.
    expect(screen.queryByRole("heading", { name: "Admin" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Admin" }));

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Admin" })).toBeInTheDocument(),
    );
    expect(screen.queryByRole("heading", { name: "Operational" })).not.toBeInTheDocument();
  });
});
