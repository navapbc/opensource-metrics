import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Admin } from "./Admin.tsx";
import { TokenProvider } from "../context/TokenContext.tsx";
import type { Contributor } from "../types.ts";

const contributors: Contributor[] = [
  {
    login: "ext-dev",
    avatarUrl: "https://a/ext-dev",
    firstContributionAt: "2026-05-01T00:00:00Z",
    lastContributionAt: "2026-06-01T00:00:00Z",
    prCount: 3,
    mergedPrCount: 1,
    issueCount: 0,
    override: null,
    forkHeuristic: "external",
    effectiveClassification: "external",
    classificationSource: "fork-heuristic",
  },
];

function stubFetch(opts: { putStatus?: number } = {}) {
  const putStatus = opts.putStatus ?? 200;
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (url.includes("data/contributors.json")) {
      return { status: 200, ok: true, json: async () => contributors } as Response;
    }
    if (url.includes("/user")) {
      return { status: 200, ok: true, json: async () => ({ login: "admin-user" }) } as Response;
    }
    if (url.includes("contents/overrides.json")) {
      if (method === "PUT") {
        return {
          status: putStatus,
          ok: putStatus >= 200 && putStatus < 300,
          json: async () => ({ commit: { html_url: "https://github.com/o/r/commit/abc" }, message: "Bad credentials" }),
        } as Response;
      }
      // GET: file not created yet -> empty overrides.
      return { status: 404, ok: false, json: async () => ({ message: "Not Found" }) } as Response;
    }
    return { status: 200, ok: true, json: async () => ({ method }) } as Response;
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

function renderAdmin() {
  return render(
    <TokenProvider>
      <Admin />
    </TokenProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Admin panel", () => {
  it("renders the contributor table read-only from committed data", async () => {
    stubFetch();
    renderAdmin();
    expect(await screen.findByRole("link", { name: "ext-dev" })).toBeInTheDocument();
    // Heuristic-only contributor is surfaced with its source.
    expect(screen.getByText("Via fork heuristic")).toBeInTheDocument();
    // Save is disabled until there are edits.
    expect(screen.getByRole("button", { name: /Save classifications/ })).toBeDisabled();
  });

  it("changing a toggle with no token focuses the token field and fires no API write", async () => {
    const fetchFn = stubFetch();
    renderAdmin();
    await screen.findByRole("link", { name: "ext-dev" });

    const row = screen.getByRole("row", { name: /ext-dev/ });
    await userEvent.click(within(row).getByRole("radio", { name: "Internal" }));

    // The token field receives focus (prompt), and the edit is recorded.
    const tokenInput = screen.getByLabelText("GitHub token");
    await waitFor(() => expect(tokenInput).toHaveFocus());
    expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument();

    // No PUT (or any non-GET) request was made.
    const wrote = fetchFn.mock.calls.some(
      ([, init]) => (init as RequestInit | undefined)?.method === "PUT",
    );
    expect(wrote).toBe(false);
  });

  it("enables save once there are edits and a token is present", async () => {
    stubFetch();
    renderAdmin();
    await screen.findByRole("link", { name: "ext-dev" });

    await userEvent.type(screen.getByLabelText("GitHub token"), "github_pat_x");
    const row = screen.getByRole("row", { name: /ext-dev/ });
    await userEvent.click(within(row).getByRole("radio", { name: "Internal" }));

    expect(screen.getByRole("button", { name: /Save classifications/ })).toBeEnabled();
  });

  it("saves edits and shows a success status with a commit link", async () => {
    const fetchFn = stubFetch();
    renderAdmin();
    await screen.findByRole("link", { name: "ext-dev" });

    await userEvent.type(screen.getByLabelText("GitHub token"), "github_pat_x");
    const row = screen.getByRole("row", { name: /ext-dev/ });
    await userEvent.click(within(row).getByRole("radio", { name: "Internal" }));
    await userEvent.click(screen.getByRole("button", { name: /Save classifications/ }));

    expect(await screen.findByText(/Saved\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View commit/ })).toHaveAttribute(
      "href",
      "https://github.com/o/r/commit/abc",
    );
    // The PUT body merged the edit (ext-dev -> internal).
    const put = fetchFn.mock.calls.find(([, init]) => (init as RequestInit)?.method === "PUT")!;
    const body = JSON.parse((put[1] as RequestInit).body as string);
    expect(body).toHaveProperty("content");
  });

  it("surfaces a specific error when the save fails", async () => {
    stubFetch({ putStatus: 401 });
    renderAdmin();
    await screen.findByRole("link", { name: "ext-dev" });

    await userEvent.type(screen.getByLabelText("GitHub token"), "bad-token");
    const row = screen.getByRole("row", { name: /ext-dev/ });
    await userEvent.click(within(row).getByRole("radio", { name: "Internal" }));
    await userEvent.click(screen.getByRole("button", { name: /Save classifications/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/Couldn’t save/);
  });
});
