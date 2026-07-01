# Open Source Contributor Dashboard — Requirements

**Status:** Ready for planning (`/ce-plan`)
**Author:** Brandon Tabaska (Open Source Lead, Nava PBC)
**Date:** 2026-07-01
**Source of truth for architecture & data model:** [`TECH_SPEC.md`](../../TECH_SPEC.md) and [`README.md`](../../README.md)

> This document captures the product decisions resolved during brainstorming. It does **not** restate the settled architecture (see `TECH_SPEC.md`). It focuses on the open questions that planning would otherwise have to invent: exact metric semantics, refresh strategy, admin token handling, freshness/empty states, multi-repo UI, and the v1 scope boundary.

---

## 1. Problem & value

An open-source lead needs one shareable URL that answers two questions without manual data gathering:

1. **Operational** — what community PRs/issues are open right now, and what is waiting on the team (with staleness)?
2. **Reporting** — how has community contribution grown over the life of the project (trends, unique contributors, responsiveness)?

The dashboard is used for **client reporting to HHS**, so figures must be **defensible, auditable, and identical across viewers**. It is **generic**: an admin can point it at any public GitHub repo. First target: `HHS/simpler-grants-gov`.

---

## 2. Fixed context (do not re-litigate)

These were settled in a prior discovery loop and are inputs, not decisions, for planning:

- **"All-in-GitHub" architecture** — no separate backend. A scheduled GitHub Action fetches public GitHub API data, computes metrics, and commits JSON (`current`, `contributors`, `timeseries`, dated snapshots). Git history is the persistence + audit layer.
- **Hosting** — a Nava-owned repo + GitHub Pages, reading the public HHS repo via API. Cannot deploy on HHS infra; cannot use org-membership APIs.
- **Stack** — Vite + React + TypeScript; Recharts (or Chart.js); Octokit (GraphQL preferred).
- **Classification precedence** — manual admin override wins > else "not set" default > PRs fall back to fork heuristic (fork = external) > unclassified issues are hidden. Bots excluded.
- **Admin** — a panel with a 3-state toggle (Internal / External / Not set) that commits `overrides.json` via an in-app GitHub token (`contents:write`).
- **Generic/multi-repo** via `config/repos.json`; free-tier only; single admin expected.

Full data model and file shapes live in `TECH_SPEC.md` §9.

---

## 3. Decisions resolved in this brainstorm

### 3.1 Responsiveness metrics (time-to-first-response)

**Decision: median over responded PRs only, with gaps surfaced separately.**

- **Time-to-first-response (median)** is computed **only across external PRs that received a human response**. **"Human response" is defined as** the earliest of: a submitted PR review, a review-thread (inline) comment, or an issue-level PR comment — authored by someone who is neither a bot (per `config/bots.json` / GraphQL `Bot` typename) nor the PR author. This keeps the median a clean measure of *how fast we respond when we respond*.
- Do **not** blend in unanswered PRs (no censoring at current age, no open→close substitution) — that conflates "never answered" with "answered slowly" and is weaker for HHS defensibility.
- Alongside the median, always report the backlog the median hides:
  - **Open external PRs still awaiting a first response** (count) — an operational number.
  - **% of external PRs that never received a response** (lifetime) — a reporting number. See §7 open question on excluding a recent grace window so newly-opened, not-yet-triaged PRs don't inflate this.
- **Co-presentation is a hard requirement:** the median, the awaiting-first-response count, and the %-never-answered figure are always shown **together, with equal visual weight**. The median must never appear alone or with the gap figures visually subordinated — this is what keeps the metric honest for HHS.
- **Time-to-merge (median)** is computed over merged external PRs (`merged_at − created_at`), unchanged from spec.

**Example display:**
```
Time to first response (median): 2.3 days
Open PRs awaiting first response: 4
External PRs never answered (lifetime): 6%
```

### 3.2 Contributor & cohort basis

**Decision: base all lifetime contributor metrics on opened PRs (any state); exclude issues from cohort math.**

Rationale: unclassified external issues are hidden by the classification rules, so issue data is unreliable for identifying and classifying contributors. Anchoring on PRs keeps cohorts stable and consistent with the "external PRs opened" metric.

- **`firstContributionAt`** = timestamp of a contributor's first external PR opened.
- **Unique external contributor (month M)** = distinct external authors with ≥1 external PR opened in M.
- **New external contributor (month M)** = external contributor whose first external PR opened falls in M.
- **Returning external contributor (month M)** = opened a PR in M but whose first PR was in an earlier month.
- Issues are still shown in the operational queue (for classified/overridden authors) and may contribute to `issueCount` on the contributor record, but do **not** drive cohort, "new vs. returning", unique-contributor, or leaderboard math — all of those are PR-based.
- **Labeling requirement:** because cohorts are PR-only, the reporting panel labels these metrics as **"code contributors (PR-based)"** and carries a short caveat that issue/discussion engagement is not represented. This prevents the HHS-facing narrative from overclaiming total "community contribution" when it measures code-contributor growth.

> This narrows `TECH_SPEC.md` §12.3, which defined new/unique loosely. Planning should treat §3.2 here as the precise definition.

### 3.3 Data refresh strategy

**Decision: incremental fetch + full recompute.**

- **Fetch:** maintain a cached raw dataset of PRs/issues (committed to the repo, or stored as a workflow artifact/cache). Each run fetches only items **updated since the last run** (GraphQL `updatedAt`/`since` filters) and merges them into the cache.
- **Compute:** always **fully recompute** all metrics from the complete cached set, so output is deterministic and reproducible from committed data (preserves the audit guarantee).
- **Rate limits:** implement full pagination and secondary-rate-limit backoff. This bounds API cost as the repo grows and avoids the unbounded full-refetch risk on an active repo.
- The first run performs a full history backfill; subsequent runs are incremental.

> This supersedes `TECH_SPEC.md` §8.4's "full refetch each run is acceptable" — the compute is still full, but the *fetch* is incremental from day one.

### 3.4 Multi-repo UI

**Decision: build a repo selector in v1.**

- The dashboard renders a repo selector driven by `config/repos.json`, even though only `HHS/simpler-grants-gov` is configured at launch.
- The pipeline fetches and computes per configured repo; data files are keyed by repo.
- **Not** an aggregate/portfolio view — one repo rendered at a time, chosen via the selector.

### 3.5 Admin token handling

**Decision: in-memory only.**

- The write-capable GitHub token is held in React state for the session and **cleared on reload or tab close**. Never written to `localStorage` or `sessionStorage`; never logged; never included in the build.
- **In-memory storage mitigates persistence/at-rest exposure only — not runtime theft.** An active XSS payload, a malicious browser extension, or a compromised npm dependency running in the page can read the token from memory during the session. The controls below reduce that surface; the residual risk is accepted under the single-admin threat model.
- The admin re-enters the token each session. The token field shows a clear warning that it is admin-only and write-capable, and a note that re-entry each visit is expected.
- Recommend a **fine-grained PAT scoped to the dashboard repo only, Contents: read/write**, with a **short expiry (e.g., 90 days)** and a stated rotation expectation.

**Required hardening (for the site that holds this credential):**
- **Content-Security-Policy** on the Pages site: `script-src` limited to self/build hashes; `connect-src` limited to `api.github.com`. No third-party scripts, trackers, or analytics on the admin route.
- **Dependency supply-chain controls:** committed lockfile with pinned versions + `npm audit` / Dependabot gating the build.
- **Output-encoding** of all GitHub-sourced text rendered in the DOM (PR titles, usernames, etc.); no `dangerouslySetInnerHTML`.
- The PAT is sent **only** as an `Authorization` header — never in a URL, query string, or referrer.

### 3.6 Freshness & empty states

**Decision: explicit empty state + staleness banner, plus full state coverage.**

The dashboard reads committed JSON client-side, so it must handle five states, not two:

- **Loading:** while JSON is being fetched, show skeleton cards/charts matching the final layout (not a blank screen).
- **Fetch error:** if the JSON fails to load (network error, 404, malformed), show a distinct "Unable to load data — try reloading" error banner — **kept separate** from the empty state below.
- **First run / no data:** *empty state = no data files exist for the selected repo.* Show a friendly message pointing the admin to the Refresh data workflow.
- **Per-widget empty (zero external activity):** a repo with no external PRs yet must not divide-by-zero. Leaderboard → "No external contributions yet"; charts → zero-state placeholder; responsiveness metrics → "—" / "N/A" rather than `0%`/`NaN`.
- **Normal:** always display "Data as of `<generatedAt>`" in the header.
- **Stale:** if `generatedAt` is older than an expected threshold (default: **>2 days**, i.e. more than one missed nightly run plus margin), show a visible "data may be stale — last refresh may have failed" banner so HHS never mistakes old numbers for current. The banner uses an **ARIA live region** and pairs an icon with text (never color alone).

> Note: the stale banner measures *pipeline recency*, not *correctness relative to overrides* — see the §7 / present-findings note on overrides committed between recomputes.

### 3.7 Navigation & admin interaction

- **Information architecture:** top-level tabs — **Operational** (default landing) · **Reporting** · **Admin**. The Admin tab (which contains the write-capable token field) is reached by explicit navigation and is never rendered inline with viewer content. The repo selector is persistent (e.g., in the header) across tabs.
- **Admin save feedback:** committing an override shows an in-progress indicator, a success confirmation (with a reference/link to the resulting commit), and a specific error state on failure (e.g., "Token invalid or missing Contents: write scope") with a retry affordance. No silent success/failure.
- **Classification provenance:** the 3-state toggle shows the current *effective* classification; an adjacent badge indicates its **source** — "manual override", "via fork heuristic", or "not set" — so the admin knows when selecting a value creates an override versus confirms an inferred one.
- **Charts** have an accessible text/table equivalent or summary for screen-reader and keyboard users.

---

## 4. Metric definitions (authoritative for reporting)

Where a metric appears both here and in `TECH_SPEC.md` §12.3, **this table is authoritative**. For any metric detail not restated here, `TECH_SPEC.md` §12.3 remains the reference — this table refines, it does not replace, the full spec definitions.

| Metric | Definition |
| --- | --- |
| **External PR** | PR classified external per `TECH_SPEC.md` §10 (override > fork heuristic; deleted-fork `head.repo == null` → external unless overridden). |
| **Opened (month M)** | `created_at` falls in M. |
| **Merged (month M)** | `merged_at` falls in M. |
| **Unique external contributor (M)** | distinct external authors with ≥1 external PR opened in M. |
| **New external contributor (M)** | external contributor whose first external PR opened (`firstContributionAt`) falls in M. |
| **Returning external contributor (M)** | opened an external PR in M; first PR was before M. |
| **Time-to-first-response (median)** | `min(review_or_human_comment_at) − created_at` over external PRs **that received a response**, excluding bot comments and the PR author's own comments. Unanswered PRs excluded from the median. |
| **Open PRs awaiting first response** | count of open external PRs with no human response yet. |
| **% never answered (lifetime)** | share of external PRs (any state) that never received a human response. |
| **Time-to-merge (median)** | `merged_at − created_at` over merged external PRs. |
| **Stale** | open item with `ageDays > stalenessThresholdDays` (config, default 14). |
| **Bot** | excluded everywhere via `config/bots.json` (login list + `[bot]` pattern + GraphQL `author.__typename == "Bot"`). |

Edge cases (deleted forks, renamed users, PRs returned by the issues endpoint, same-day re-runs, maintainer-via-fork mislabeling) are handled per `TECH_SPEC.md` §17.

---

## 5. Scope

### In scope (v1)
- Operational panel: open external PR queue + open external issue queue (classified authors only), staleness badges, summary cards (open count, stale count, oldest age, awaiting-first-response count).
- Reporting panel: contributions-over-time charts, unique + new-vs-returning contributors, top-contributor leaderboard (by merged PRs), responsiveness (§3.1), "data as of" header.
- Repo selector (§3.4).
- Admin panel: contributor table + 3-state toggle + in-app write of `overrides.json` (in-memory token, §3.5).
- Empty state + staleness banner (§3.6).
- Incremental-fetch pipeline + full recompute + dated snapshots (§3.3).
- Scheduled + manually-dispatchable refresh workflow; build/deploy-to-Pages workflow.

### Out of scope (v1) — deferred
- **Supabase / hosted backend.** Keep `src/lib/data.ts` abstracted for a future source swap, but ship static committed JSON only.
- **Private-repo support.** Public data only.
- **In-app on-demand refresh button** (workflow_dispatch via API). Nightly cron + manual Actions-tab dispatch covers v1.
- **Extra metrics** — label breakdowns, per-maintainer review load, retention cohorts.
- **Aggregate/portfolio multi-repo view** (selector is in; roll-up is out).

---

## 6. Success criteria

- Opening the URL immediately answers "what's waiting on us" and "how is engagement trending" with no manual data gathering.
- HHS opens the same URL and sees identical figures.
- Snapshots accumulate on schedule with no manual intervention; a missed/failed run is visible via the staleness banner.
- The reported time-to-first-response median reflects only responded PRs, with unanswered backlog surfaced separately.
- Every figure is reproducible from committed data (auditable in git history).
- A new public repo can be tracked by editing `config/repos.json` and re-running the pipeline — no code changes.

---

## 7. Open questions for planning

- **First-fetch budget** — validate that the initial full backfill of `simpler-grants-gov` (including per-PR reviews/comments for TTFR) fits within one Action run / rate-limit window; if not, plan a paginated multi-run backfill. GraphQL node-cost, not just the 5k point budget, is the likely limiter.
- **Merge semantics** — define the cache upsert identity (repo + PR/issue number), how a re-fetched item fully replaces its prior version (including nested review/comment sets so TTFR stays stable), and whether/how deleted or spam-removed items are reconciled out (an `updatedAt`-only incremental fetch never re-surfaces deletions, so the cache can drift upward unless a periodic full reconciliation is planned).
- **Backfill-completeness gate** — `firstContributionAt` (and therefore new-vs-returning) is only correct against complete history. If backfill is split across runs, add a "backfill complete" flag that suppresses new-vs-returning until full history is present, so long-standing contributors aren't mislabeled "new."
- **`% never answered` grace window** — decide a recency exclusion (e.g., ignore PRs younger than N days) so newly-opened, not-yet-triaged PRs don't inflate the lifetime never-answered figure; and confirm it isn't double-counting the separately-reported "awaiting first response" tail.
- **Human-response detection precision** — confirm the exact GraphQL connections and the authoritative bot/author exclusion mechanism across reviews, review-thread comments, and issue comments (already partially specified in §3.1).
- **Contributor-label privacy/retention** — decide whether publicly and permanently committing GitHub logins tagged internal/external needs a consent note, a correction path, and an accepted-tradeoff statement (git history makes true deletion impossible).

---

## 8. Flagged decisions for planning (from document review)

These surfaced in the multi-persona review and are **left open for `/ce-plan` to resolve** (per author's choice to hand off with findings flagged). Each carries a suggested resolution.

| # | Sev | Decision to make | Suggested resolution |
| --- | --- | --- | --- |
| 1 | P0 | **Do overrides apply live at read-time, or only after the next recompute?** The "identical across viewers" promise breaks when an admin commits an override between viewer loads or nightly rebuilds. | Surface the snapshot's `generatedAt` + commit SHA to viewers; frame the guarantee as **point-in-time** ("identical for a given snapshot"), not absolute. Decide whether the app resolves `overrides.json` live or waits for recompute. |
| 2 | P0 | **Where does the raw cache live?** "Reproducible from committed data" is false if the raw cache is an ephemeral Actions artifact. | **Commit the raw cache to the repo** (accept history growth) so audits can recompute disputed figures — or explicitly downgrade the reproducibility claim. |
| 3 | P1 | **`% never answered (lifetime)` recency handling** — recent, un-triaged PRs inflate it. | Exclude PRs younger than a grace window (e.g., 7–14 days); ensure no double-count with the "awaiting first response" tail. |
| 4 | P1 | **Fork-heuristic first-load defensibility** — maintainers-via-fork inflate the external split until overridden. | Add a **classification-coverage indicator** (% still heuristic-only/unknown) and a **"reporting-ready" gate** before figures are shared with HHS. |
| 5 | P1 | **`firstContributionAt` correctness under truncated backfill** — long-standing contributors can appear "new." | Add a **backfill-complete flag** that suppresses new-vs-returning until full history is present. |
| 6 | P1 | **Client-side write trust boundary** — a browser-held write PAT's blast radius is unstated. | State the accepted residual risk under the single-admin model, or evaluate a **GitHub App + short-lived token** via a minimal function. |
| 7 | P2 | **Repo selector & incremental fetch scope** — both exceed the single-repo v1 need. **Author chose to keep both.** | Reconfirm during planning; config already satisfies "retarget by editing config" without a selector, and incremental fetch could be a fast-follow if the first full-fetch proves cheap. |
