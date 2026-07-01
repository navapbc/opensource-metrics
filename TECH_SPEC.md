# Open Source Contributor Dashboard — Technical Specification

> A generic, reusable dashboard for tracking open-source contribution health of a GitHub repository, with an at-a-glance operational view and a lifetime reporting view. Initial target: [`HHS/simpler-grants-gov`](https://github.com/HHS/simpler-grants-gov) (https://simpler.grants.gov/).

**Status:** Draft spec, ready for planning/build
**Author:** Brandon Tabaska (Open Source Lead, Nava PBC)
**Last updated:** 2026-07-01
**Intended use:** Drop this file into a new repository and use it as the source-of-truth spec for a compound-engineering plan → build flow (e.g., Claude Code).

---

## 1. Summary

The open-source lead needs a single URL that answers two questions at a glance:

1. **Operational:** What community pull requests and issues are open right now, and what is waiting on the team?
2. **Reporting:** How has community contribution grown over the life of the project?

The dashboard is used for **client reporting to HHS**, so numbers must be defensible and auditable, and the same view must be shareable with people on different computers.

The app is **generic**: an admin can point it at any public GitHub repository, making it reusable across other open-source projects.

---

## 2. Users & personas

| Persona | Role | Needs |
| --- | --- | --- |
| **Open Source Lead (admin)** | Primary user (Brandon). | Daily operational view; ability to classify contributors as internal/external; configure which repo(s) are tracked; produce reporting snapshots for HHS. |
| **HHS client (viewer)** | Report consumer. | Read-only access to the same dashboard via a shared link; trust that the numbers are consistent and traceable. |
| **Other Nava OSS leads (future)** | Reuse the tool. | Clone/fork and point it at a different repo with minimal config. |

---

## 3. Goals & non-goals

### Goals
- One shareable URL showing current open external PRs/issues and lifetime contribution trends.
- Persistent time-series that accumulates automatically over time (survives across sessions and machines).
- Internal vs. external contributor classification that works **without** GitHub org-membership access.
- An admin panel to manually override classification, with overrides that win over all heuristics.
- Generic/multi-repo: configurable to any public repo.
- Zero recurring cost; no dedicated backend service to operate.

### Non-goals
- Not hosted on the HHS repository or org (no HHS approval available). Hosted on a **Nava-owned repo**, reading the public HHS repo via the API.
- No reliance on GitHub organization-membership APIs (HHS owns the org; membership pulls are not permitted).
- Not a general analytics platform; scope is contributor/PR/issue health for the configured repo(s).
- No private-repo support required for the initial target (public data only).

---

## 4. Success criteria

- Opening the dashboard URL immediately answers "what's waiting on us" and "how is community engagement trending" without any manual data gathering.
- HHS can open the same URL and see identical figures.
- Historical snapshots accumulate on a schedule with no manual intervention.
- Classifications are consistent across viewers and version-controlled (auditable in git history).
- A new repo can be tracked by editing one config value and re-running the pipeline.

---

## 5. Architecture overview

**Pattern:** "All-in-GitHub" — the repository *is* the backend. No external database or server.

```
┌─────────────────────────────────────────────────────────────┐
│  Nava-owned GitHub repo (e.g. navapbc/oss-contributor-dash)  │
│                                                               │
│  ┌───────────────┐   scheduled     ┌──────────────────────┐  │
│  │ GitHub Action │──── nightly ───▶│ fetch + compute stats│  │
│  │ (cron)        │                 │ (Node/TS script)     │  │
│  └───────────────┘                 └──────────┬───────────┘  │
│         │ reads public API                    │ writes JSON  │
│         ▼                                      ▼              │
│   api.github.com                       /data/*.json (commit) │
│   (HHS/simpler-grants-gov)             + dated snapshots      │
│                                                               │
│  ┌────────────────────────────────────────────────────────┐ │
│  │ Vite + React app  ──build──▶ GitHub Pages (static host) │ │
│  │  reads /data/*.json at runtime                          │ │
│  │  admin panel writes overrides.json via GitHub API       │ │
│  └────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

- **Data collection:** A scheduled GitHub Action runs a Node/TypeScript script that queries the public GitHub API for the configured repo, computes all metrics, and **commits** the results as JSON into the repo. Each run appends a dated snapshot; the git history is the persistence layer and audit trail.
- **Hosting:** The React app is built by CI and deployed to **GitHub Pages** on the Nava repo. Anyone with the link sees the same committed data.
- **Reads:** The app fetches static JSON (committed data) at runtime — no live rate-limit exposure for viewers.
- **Admin writes:** The admin panel commits `overrides.json` back to the repo via the GitHub API using a personal access token supplied in-app (see §11).

### Why this approach
Free forever, no accounts or database to own, fully version-controlled (defensible for client reporting), and reusable by copying the repo and editing config. A migration path to a hosted backend (e.g., Supabase) is documented in §16 but explicitly out of scope for v1.

---

## 6. Tech stack

- **Frontend:** React + TypeScript, built with **Vite**.
- **Styling:** Tailwind CSS (or CSS modules) — implementer's choice; keep it lightweight.
- **Charts:** Recharts (or Chart.js) for time-series and bar charts.
- **Data pipeline:** Node.js + TypeScript script. GitHub API access via **`@octokit/rest`** and/or **`@octokit/graphql`** (GraphQL preferred for efficiency — see §8).
- **CI/CD & scheduling:** GitHub Actions (one workflow for data refresh, one for build/deploy to Pages).
- **Hosting:** GitHub Pages (Nava org).
- **Package manager / runtime:** Node 20.19+ (or 22.12+; required by Vite 8's ESM-only floor), npm or pnpm.

---

## 7. Repository structure

```
oss-contributor-dash/
├── .github/
│   └── workflows/
│       ├── refresh-data.yml      # scheduled: fetch + compute + commit snapshots
│       └── deploy.yml            # build React app + deploy to GitHub Pages
├── scripts/
│   ├── fetch.ts                  # pulls raw PRs/issues/comments from GitHub API
│   ├── compute.ts               # transforms raw data into metrics + snapshots
│   └── classify.ts              # applies override + fork heuristic precedence
├── config/
│   ├── repos.json               # which repo(s) to track (generic config)
│   └── bots.json                # usernames/patterns to exclude as bots
├── data/                         # committed output (the "database")
│   ├── current.json             # latest open queue + effective classifications
│   ├── contributors.json        # all known contributors + inferred classification
│   ├── snapshots/
│   │   └── YYYY-MM-DD.json       # dated point-in-time snapshot (append-only)
│   └── timeseries.json           # rolled-up monthly series for charts
├── overrides.json                # admin manual classifications (source of truth)
├── src/                          # React app
│   ├── main.tsx
│   ├── App.tsx
│   ├── pages/
│   │   ├── Dashboard.tsx
│   │   └── Admin.tsx
│   ├── components/               # charts, tables, cards, filters
│   ├── lib/
│   │   ├── data.ts               # loads /data/*.json
│   │   ├── github.ts             # admin write via GitHub API
│   │   └── classify.ts           # shared classification logic (mirror of scripts)
│   └── types.ts                  # shared TS types for all data files
├── README.md
└── TECH_SPEC.md                  # this document
```

---

## 8. Data pipeline

### 8.1 Trigger
- Scheduled via cron in `refresh-data.yml` (default: nightly, e.g. `0 6 * * *` UTC).
- Also manually triggerable (`workflow_dispatch`) so the admin can refresh on demand before a report.

### 8.2 Authentication & rate limits
- Uses the workflow's built-in `GITHUB_TOKEN` (5,000 requests/hour), sufficient for a public repo.
- The token only needs read access to public data; no elevated scopes.
- Implement pagination for all list endpoints and handle secondary-rate-limit backoff.

### 8.3 What to fetch
For the configured repo, collect the **full history** (not just open items) so lifetime stats and the time-series can be (re)computed:

- **Pull requests** (all states): number, author login, `author_association`, `created_at`, `merged_at`, `closed_at`, `state`, and critically `head.repo.fork` (and `head.repo.owner.login`) for the fork heuristic.
- **Issues** (all states): number, author, timestamps, state, labels. (Exclude PRs, which the issues endpoint also returns.)
- **First-response signals** for open/recent PRs: earliest review or human comment timestamp (for time-to-first-response).
- **Contributors:** derived from the union of PR and issue authors.

> **Efficiency note:** Prefer the **GraphQL API** to page PRs/issues with the exact fields needed (including `headRepositoryOwner` and review/comment timestamps) in far fewer requests than REST. Fall back to REST (`@octokit/rest`) if simpler for the implementer.

### 8.4 Incremental vs. full refresh
- **v1:** Full recompute each run is acceptable for a repo of this size and keeps logic simple; the committed snapshot makes results reproducible.
- Optionally cache raw API responses (or use `since`/`updated` filters) to reduce calls if rate limits become a concern.

### 8.5 Output & commit
- Write `data/current.json`, `data/contributors.json`, `data/timeseries.json`.
- Append `data/snapshots/YYYY-MM-DD.json` (skip if a snapshot for that date already exists, or overwrite same-day).
- Commit and push with a bot identity (e.g., `github-actions[bot]`). Commit message: `chore(data): snapshot YYYY-MM-DD`.

---

## 9. Data model

All files are typed in `src/types.ts` and shared between the pipeline and the app.

### 9.1 `config/repos.json` (generic config)
```json
{
  "repos": [
    { "owner": "HHS", "name": "simpler-grants-gov", "label": "Simpler.Grants.gov" }
  ],
  "defaultRepo": "HHS/simpler-grants-gov",
  "stalenessThresholdDays": 14
}
```
Multi-repo capable; v1 UI may render one repo at a time with a selector.

### 9.2 `config/bots.json`
```json
{
  "logins": ["dependabot[bot]", "github-actions[bot]", "renovate[bot]"],
  "patterns": ["\\[bot\\]$"]
}
```

### 9.3 `overrides.json` (admin source of truth)
```json
{
  "updatedAt": "2026-07-01T00:00:00Z",
  "updatedBy": "brandontabaska",
  "contributors": {
    "octocat": "internal",
    "some-community-dev": "external"
  }
}
```
Values: `"internal" | "external"`. Absence = **not set** (default).

### 9.4 `data/contributors.json`
```json
[
  {
    "login": "octocat",
    "avatarUrl": "https://…",
    "firstContributionAt": "2024-03-01T…",
    "lastContributionAt": "2026-06-20T…",
    "prCount": 12,
    "issueCount": 3,
    "override": "internal",          // from overrides.json, or null
    "forkHeuristic": "internal",      // computed from PR fork flags, or null
    "effectiveClassification": "internal"  // resolved per §10
  }
]
```

### 9.5 `data/current.json` (operational view)
```json
{
  "generatedAt": "2026-07-01T06:00:00Z",
  "repo": "HHS/simpler-grants-gov",
  "openExternalPRs": [
    {
      "number": 1234,
      "title": "Fix typo in README",
      "author": "some-community-dev",
      "createdAt": "2026-06-15T…",
      "ageDays": 16,
      "isStale": true,
      "url": "https://github.com/…/pull/1234",
      "classification": "external"
    }
  ],
  "openExternalIssues": [ /* same shape; only classified authors shown, see §10 */ ]
}
```

### 9.6 `data/timeseries.json` (reporting view)
```json
{
  "monthly": [
    {
      "month": "2026-06",
      "externalPRsOpened": 8,
      "externalPRsMerged": 5,
      "externalIssuesOpened": 2,
      "uniqueExternalContributors": 6,
      "newExternalContributors": 2
    }
  ]
}
```

---

## 10. Classification logic (internal vs. external)

**Precedence (highest wins):**

1. **Manual override** (`overrides.json`): if a contributor is set to `internal` or `external`, that value is used everywhere and overrides all heuristics.
2. **Default = "not set":** bypasses the manual check and falls back to per-item rules:
   - **Pull requests:** apply the **fork heuristic** — a PR whose `head.repo.fork === true` (i.e., opened from a fork) is **external**; a PR opened from a branch on the base repo is **internal**.
   - **Issues:** there is no fork signal. If the author is not set (no manual override), the issue is **hidden** from the internal/external breakdown. (Externally filed issues are rare and low priority; hiding avoids miscounting.)
3. **Bots:** logins matching `config/bots.json` are excluded entirely from all counts and lists.

**Contributor-level `forkHeuristic`:** derived from a contributor's PRs — if they have any non-fork (base-repo branch) PR, the heuristic leans `internal`; if all their PRs are from forks, it leans `external`. This is only used as a fallback/display hint; per-item PR classification still uses that PR's own fork flag.

**Effective classification resolution** (used for `contributors.json` and admin display):
```
override ?? forkHeuristic ?? "unknown"
```
Where `"unknown"` contributors surface in the admin panel for the lead to classify if desired.

> Implement this logic once in `src/lib/classify.ts` and reuse it (or a mirrored copy) in `scripts/classify.ts` to guarantee the pipeline and UI agree.

---

## 11. Admin panel

### 11.1 Purpose
List every known contributor with their current effective classification and a **three-state toggle**: `Internal` · `External` · `Not set` (default). Manual settings override the fork heuristic per §10.

### 11.2 Features
- Table of contributors: avatar, login, PR/issue counts, first/last contribution, current source of classification (override vs. heuristic vs. unknown), and the toggle.
- Filter/search by login; filter by classification state; highlight `unknown` contributors needing attention.
- Repo selector when multiple repos are configured.

### 11.3 Saving overrides — in-app GitHub write
- Admin pastes a **GitHub personal access token** with `repo`/`contents:write` scope (stored in-memory / session only — never committed, never in build output).
- On save, the app reads the current `overrides.json` (with its blob SHA), applies the changes, and commits the updated file via the GitHub Contents API (`PUT /repos/{owner}/{repo}/contents/overrides.json`).
- After commit, all viewers see the updated classifications on next data load (and the next pipeline run recomputes derived data).

### 11.4 Security notes
- The token is **write-capable**, so: never persist it to localStorage in plaintext long-term, never log it, and scope the UI so the token field is clearly admin-only.
- Document that this is intended for the single OSS-lead admin; viewers never need a token.
- Consider a fine-grained PAT limited to just the dashboard repo with contents read/write.
- Because this is a public Pages site, include a clear warning near the token field and never echo the token back into the DOM/state beyond what's needed for the request.

---

## 12. Dashboard (viewer) features

### 12.1 Operational panel ("what's waiting on us")
- **Open external PR queue:** table sorted by age, each row linking to the PR, showing author, age in days, and a **stale** badge past the configured threshold (`stalenessThresholdDays`, default 14).
- **Open external issue queue:** same shape (only classified authors, per §10).
- Summary cards: count of open external PRs, count stale, oldest item age.

### 12.2 Reporting panel ("lifetime story")
- **Contributions over time:** line/area charts of external PRs opened and merged per month, and external issues opened per month.
- **Unique contributors:** monthly unique external contributors, plus **new vs. returning** split.
- **Leaderboard:** top external contributors over the project's life (by merged PRs), with contribution counts.
- **Responsiveness:**
  - **Time-to-first-response** for external PRs: median time from PR open to first human review/comment (exclude bot comments).
  - **Time-to-merge** for external PRs: median time from open to merge.
  - Present as headline medians plus a trend over time.
- Header shows the "data as of" timestamp (`generatedAt`) so viewers know freshness.

### 12.3 Metric definitions (precise, for reporting defensibility)
- **External PR:** a PR classified external per §10.
- **Opened (month M):** `created_at` falls in month M.
- **Merged (month M):** `merged_at` falls in month M.
- **Unique external contributor (month M):** distinct external authors with ≥1 PR opened in M.
- **New external contributor (month M):** external contributor whose `firstContributionAt` is in M.
- **Time-to-first-response:** `min(review_or_human_comment_at) − created_at`, excluding bots and the PR author's own comments.
- **Time-to-merge:** `merged_at − created_at` for merged external PRs.
- **Stale:** open item with `ageDays > stalenessThresholdDays`.

---

## 13. Generic / multi-project reuse

- Everything repo-specific lives in `config/repos.json` and `overrides.json`.
- To track a different project: fork/copy the repo, edit `config/repos.json`, enable Actions + Pages, run the refresh workflow.
- No code changes required to retarget. Keep repo owner/name out of source code and read from config.

---

## 14. Deployment

1. Create a new **Nava-owned** repo (e.g., `navapbc/oss-contributor-dash`).
2. Add this spec, scaffold the app and scripts.
3. Enable **GitHub Actions** and **GitHub Pages** (source: GitHub Actions).
4. Confirm `refresh-data.yml` runs (manually dispatch once) and commits `data/*`.
5. Confirm `deploy.yml` builds the app and publishes to Pages.
6. Share the Pages URL with HHS.
7. For admin edits, generate a fine-grained PAT (contents read/write on this repo) and use it in the admin panel.

---

## 15. Constraints & assumptions

- **Public data only** for v1 (the HHS repo is public).
- **No org-membership access** — classification must rely on fork heuristic + manual overrides only.
- **Cannot deploy on HHS infrastructure** — Nava-hosted, reads HHS repo via public API.
- **Free tier only** — no paid services, no dedicated server/database.
- **Single admin** expected for classification edits.
- GitHub API rate limits respected via the Action's `GITHUB_TOKEN` and pagination/backoff.

---

## 16. Future / migration path (out of scope for v1)

- **Supabase (or similar) backend** if multi-admin, instant commit-free saves, or real login become requirements. Keep the data layer (`src/lib/data.ts`) abstracted so the source (static JSON vs. API) can be swapped without touching UI.
- On-demand refresh button (triggers `workflow_dispatch` via API).
- Multi-repo aggregate/portfolio view.
- Additional metrics: label breakdowns, review load per maintainer, contributor retention cohorts.

---

## 17. Edge cases to handle

- **Bots:** exclude via `config/bots.json` (login list + `[bot]` pattern + GraphQL `author.__typename == "Bot"`).
- **Deleted forks:** `head.repo` may be null for old PRs from deleted forks — treat null `head.repo` as **external** (fork almost certainly existed) unless overridden.
- **Renamed GitHub users:** classification keyed on current login; document that a rename may require re-classification.
- **Pagination limits:** always page fully; never rely on first-page results.
- **Same-day re-runs:** snapshot file for the day is overwritten, not duplicated.
- **PRs returned by issues endpoint:** filter out (issues API includes PRs).
- **Author is also a maintainer via fork:** fork heuristic would mislabel them external → resolved by manual override (which wins).

---

## 18. Suggested build milestones (for compound-engineering flow)

1. **Scaffold:** Vite + React + TS app, repo structure, shared types, config files.
2. **Fetch script:** pull full PR/issue history for the configured repo (GraphQL), with pagination + bot filtering.
3. **Classification module:** implement §10 precedence, shared by script and UI; unit tests for each precedence branch and edge case.
4. **Compute + snapshot:** produce `current.json`, `contributors.json`, `timeseries.json`, dated snapshots.
5. **Refresh workflow:** scheduled + manual Action that runs fetch/compute and commits data.
6. **Dashboard UI:** operational panel (queues + staleness) and reporting panel (charts, leaderboard, responsiveness).
7. **Admin panel:** contributor table + three-state toggle + in-app GitHub write of `overrides.json`.
8. **Deploy workflow:** build + publish to GitHub Pages.
9. **Docs:** README with setup, retargeting to a new repo, and admin token instructions.

## 19. Acceptance criteria

- [ ] Scheduled Action refreshes data and commits a dated snapshot without manual steps.
- [ ] Dashboard URL shows the current open external PR/issue queue with staleness, and lifetime trend + contributor + responsiveness metrics.
- [ ] Fork heuristic correctly classifies PR-based items when no override exists.
- [ ] Manual override in the admin panel wins over the fork heuristic and persists to `overrides.json` via GitHub API.
- [ ] Unclassified issues are hidden from the external breakdown.
- [ ] Bots are excluded from all metrics.
- [ ] The tool can be retargeted to a different public repo by editing `config/repos.json` only.
- [ ] All figures are reproducible from committed data (auditable in git history).
```

