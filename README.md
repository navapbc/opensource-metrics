# Open Source Contributor Dashboard

A generic, reusable dashboard for tracking the open-source contribution health of a GitHub repository — an at-a-glance operational view (open community PRs/issues, staleness) plus a lifetime reporting view (contribution trends, unique contributors, responsiveness).

Built for open-source leads who need a single shareable URL for client/stakeholder reporting. First target: [`HHS/simpler-grants-gov`](https://github.com/HHS/simpler-grants-gov) ([simpler.grants.gov](https://simpler.grants.gov/)).

> 📄 See [`TECH_SPEC.md`](./TECH_SPEC.md) for the specification and [`PROVENANCE.md`](./PROVENANCE.md) for how figures are re-derived and verified.

---

## How it works

This is an **"all-in-GitHub"** app — the repository *is* the backend. No database, no server, no recurring cost.

1. A scheduled **GitHub Action** queries the public GitHub API for the configured repo, computes metrics, and **commits** the results as JSON. Derived JSON goes to **`public/data/`** (served by Pages); the complete normalized raw history + fetch state go to **`data/raw/`**. Each run writes a dated snapshot — git history is the persistence layer and audit trail, and every derived file is SHA-256-checksummed in `public/data/manifest.json`.
2. A **Vite + React** app is built and deployed to **GitHub Pages**. It reads the committed JSON at runtime, so viewers never hit API rate limits.
3. An **admin panel** lets the open-source lead classify contributors as internal/external; overrides are committed to `overrides.json` via the GitHub Contents API from the browser.

```
GitHub API (public target repo)
        │  read (scheduled / resumable backfill)
        ▼
GitHub Action ──▶ compute ──▶ commit public/data/*.json (+ manifest) + data/raw/*
        │                                   │
        │  a public/data commit             ▼
        │  triggers Deploy ───────▶ React app on GitHub Pages ◀── reads committed JSON
        │                                   ▲
        └── admin panel writes overrides.json via Contents API ──┘
                    (push to overrides.json triggers a fast reclassify run)
```

Deploy this on a **Nava-owned repo** (HHS approval is not needed to *read* the public repo).

---

## Internal vs. external classification

Because HHS owns the org, org-membership lookups aren't available. Classification uses this precedence (highest wins):

1. **Manual override** (`overrides.json`) — set a contributor to `internal` or `external`; this wins over everything.
2. **Not set (default)** — falls back per item:
   - **Pull requests:** fork heuristic — a PR opened from a fork is *external*; from a base-repo branch is *internal*.
   - **Issues:** no fork signal, so unclassified issue authors are *hidden* from the breakdown.
3. **Bots** are excluded entirely (`config/bots.json`).

Until a contributor is verified with a manual override, they count as **unverified**. The reporting view shows a non-dismissible **reporting-ready** banner while unverified coverage is below `reportingReadyCoverageThreshold` (default 0.8), warning that external figures may be overstated by the heuristic. **Review classifications in Admin before sharing a report.** See [`TECH_SPEC.md` §10](./TECH_SPEC.md).

---

## Quick start

### Prerequisites
- **Node.js 20.19+** (or 22.12+) — required by Vite 8; see `.nvmrc`.
- A **Nava-owned** GitHub repo with Actions + Pages enabled.

### Local development
```bash
npm install
npm run dev          # React app locally
npm run typecheck    # tsc (app + scripts)
npm test             # vitest
npm run fetch        # run the data pipeline locally (needs a token, see below)
```

Pipeline modes:
```bash
npm run fetch        # incremental fetch + compute
npm run reconcile    # full rebuild from scratch (drops upstream-deleted items)
npm run reclassify   # recompute derived metrics from the committed raw cache (no fetch)
```

Provide a token for local pipeline runs (prefer a fine-grained PAT):
```bash
export METRICS_FETCH_TOKEN=<fine-grained PAT: Contents+Metadata read on the target repo>
npm run fetch        # falls back to GITHUB_TOKEN with a warning if unset
```

### Configure which repo to track
Edit [`config/repos.json`](./config/repos.json):
```json
{
  "repos": [
    { "owner": "HHS", "name": "simpler-grants-gov", "label": "Simpler.Grants.gov" }
  ],
  "defaultRepo": "HHS/simpler-grants-gov",
  "stalenessThresholdDays": 14,
  "responseGraceDays": 14,
  "reportingReadyCoverageThreshold": 0.8
}
```
No code changes are needed to retarget the dashboard to a different public repo. If you rename the hosting repo, update `base` in `vite.config.ts` (via `src/lib/base.ts`) and `DASHBOARD_REPO` there too.

---

## Deployment

1. Create a new **Nava-owned** repo and push this project.
2. **Settings → Actions**: enable Actions with **read/write** permissions (so the refresh workflow can commit data).
3. **Settings → Pages**: set the source to **GitHub Actions**.
4. **Settings → Secrets → Actions**: add **`METRICS_FETCH_TOKEN`** — a **fine-grained PAT** scoped to **Contents: read + Metadata: read on the single target repo only**, with a **≤90-day expiry** (5,000 req/hr). Without it the pipeline falls back to the workflow `GITHUB_TOKEN` (1,000 req/hr per repo).
5. Run the **Refresh data** workflow once (Actions → *Refresh data* → *Run workflow*, mode `fetch`) to generate the first snapshot.
6. The **Deploy** workflow publishes the app to Pages on the resulting `public/data` commit. Share the Pages URL.

> **Token rotation runbook:** `METRICS_FETCH_TOKEN` expires within 90 days. Before expiry, generate a new fine-grained PAT with the same scope and replace the secret. A stale/expired token degrades the pipeline to the `GITHUB_TOKEN` rate limit (a warning is logged in the workflow run).

---

## Admin: classifying contributors

1. Open the **Admin** page of the deployed dashboard.
2. Paste a **fine-grained GitHub personal access token** scoped to **this dashboard repo only**, with **Contents: read & write**, and a **short expiry**.
3. Toggle contributors between `Internal` / `External` / `Not set` and **Save**. Changes commit to `overrides.json`, which triggers a fast **reclassify** run; reported metrics update within a minute or two.

> The token is **write-capable** and held **in memory only** for your browser session — never stored, logged, or included in the build. Reloading the page clears it. Only the admin needs a token; viewers do not.

---

## GitHub Actions workflows

| Workflow | File | Trigger | Purpose |
| --- | --- | --- | --- |
| Refresh data | [`refresh-data.yml`](./.github/workflows/refresh-data.yml) | Daily cron (Mon–Sat), weekly reconcile (Sun), manual, push to `overrides.json` | Fetch/reconcile/reclassify → compute → commit `public/data/` + `data/raw/` |
| Deploy | [`deploy.yml`](./.github/workflows/deploy.yml) | Push to `main` (except `data/raw/**`) + manual | Build the app and deploy to GitHub Pages |
| CI | [`ci.yml`](./.github/workflows/ci.yml) | PR + push to `main` | `typecheck` → build → `test` gate |

All third-party Actions are **pinned by commit SHA**; [`dependabot.yml`](./.github/dependabot.yml) keeps npm + Actions current.

Ops notes: scheduled cron is best-effort, and GitHub auto-disables scheduled workflows after **60 days** of repository inactivity. The stale banner in the dashboard is the first-line signal of a failed refresh.

---

## Security

This is a public site that holds a **write-capable token in the browser** for the single admin. The posture:

- **Content Security Policy** (`index.html`): `default-src 'none'`; `script-src 'self'` (no `unsafe-inline`/`unsafe-eval` — verified against the production build); `connect-src 'self' https://api.github.com` (the only network egress). The admin write uses plain `fetch` (no Octokit in the browser bundle).
- **Token handling:** in-memory only, sent solely as an `Authorization` header, never persisted or logged. All GitHub-sourced text is rendered through JSX auto-escaping (no `dangerouslySetInnerHTML`).
- **Supply chain:** pinned lockfile + `npm audit` in CI; Actions pinned by SHA; Dependabot on npm + Actions.
- **`refresh-data.yml` must never gain a `pull_request`/`pull_request_target` trigger** — that would expose `METRICS_FETCH_TOKEN` to fork PRs.

**Accepted residual risk:** CSP and in-memory storage do **not** stop a *compromised dependency* from exfiltrating the admin token while it is in memory. The recommended fast-follow to remove the standing browser credential is a **GitHub App + a small serverless token-minting endpoint** so overrides are committed server-side (deferred; see the plan). Until then, keep the admin PAT tightly scoped and short-lived.

---

## Privacy

Contributor classifications (internal/external, keyed by GitHub login) are committed to a **public** repository and are therefore **permanent in git history**. Before publishing named per-login classifications for an HHS-associated repo, confirm this is acceptable with stakeholders and provide a **correction path** (a contributor may request reclassification or removal). If per-login labels can't be public, publish aggregate-only output instead.

---

## Project structure

```
├── .github/workflows/   # refresh-data.yml, deploy.yml, ci.yml
├── scripts/             # fetch.ts, compute.ts, classify.ts, run.ts (pipeline)
├── config/              # repos.json, bots.json
├── public/data/         # committed DERIVED output (served by Pages) + manifest + snapshots
├── data/raw/            # committed complete raw history + fetch state (not served)
├── overrides.json       # admin manual classifications (source of truth)
├── src/                 # React app (Dashboard + Admin), shared lib (classify, metrics, types)
├── PROVENANCE.md        # reproducibility & audit
├── README.md
└── TECH_SPEC.md
```

---

## Reusing for another project

Fork/copy this repo, edit `config/repos.json`, update the base path / `DASHBOARD_REPO` in `src/lib/base.ts`, enable Actions + Pages, add `METRICS_FETCH_TOKEN`, and run the refresh workflow.

---

## License

TBD (recommend an open-source license consistent with Nava's OSS practices).
