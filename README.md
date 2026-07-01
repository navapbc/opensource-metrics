# Open Source Contributor Dashboard

A generic, reusable dashboard for tracking the open-source contribution health of a GitHub repository — an at-a-glance operational view (open community PRs/issues, staleness) plus a lifetime reporting view (contribution trends, unique contributors, responsiveness).

Built for open-source leads who need a single shareable URL for client/stakeholder reporting. First target: [`HHS/simpler-grants-gov`](https://github.com/HHS/simpler-grants-gov) ([simpler.grants.gov](https://simpler.grants.gov/)).

> 📄 See [`TECH_SPEC.md`](./TECH_SPEC.md) for the full technical specification, data model, and metric definitions.

---

## How it works

This is an **"all-in-GitHub"** app — the repository *is* the backend. No database, no server, no recurring cost.

1. A scheduled **GitHub Action** queries the public GitHub API for the configured repo, computes metrics, and **commits** the results as JSON into `data/`. Each run appends a dated snapshot — the git history is the persistence layer and audit trail.
2. A **Vite + React** app is built and deployed to **GitHub Pages**. It reads the committed JSON at runtime, so viewers never hit API rate limits.
3. An **admin panel** lets the open-source lead classify contributors as internal/external; overrides are committed back to `overrides.json` via the GitHub API.

```
GitHub API (public HHS repo)
        │  read (scheduled)
        ▼
GitHub Action ──▶ compute stats ──▶ commit data/*.json + snapshots
        │
        ▼
React app (GitHub Pages) ◀── reads committed JSON
        ▲
        └── admin panel writes overrides.json via GitHub API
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

See [`TECH_SPEC.md` §10](./TECH_SPEC.md) for full details.

---

## Quick start

### Prerequisites
- Node.js 20+
- A **Nava-owned** GitHub repo with Actions + Pages enabled

### Local development
```bash
npm install
npm run dev          # start the React app locally
npm run fetch        # run the data pipeline locally (needs GITHUB_TOKEN)
```

Set a token for local pipeline runs:
```bash
export GITHUB_TOKEN=<a personal access token with public repo read access>
npm run fetch
```

### Configure which repo to track
Edit [`config/repos.json`](./config/repos.json):
```json
{
  "repos": [
    { "owner": "HHS", "name": "simpler-grants-gov", "label": "Simpler.Grants.gov" }
  ],
  "defaultRepo": "HHS/simpler-grants-gov",
  "stalenessThresholdDays": 14
}
```
No code changes are needed to retarget the dashboard to a different public repo.

---

## Deployment

1. Create a new **Nava-owned** repo (e.g. `navapbc/oss-contributor-dash`) and push this project.
2. **Settings → Actions**: ensure Actions are enabled and have **read/write** permissions (needed so the refresh workflow can commit data).
3. **Settings → Pages**: set the source to **GitHub Actions**.
4. Run the **Refresh data** workflow once manually (Actions tab → *Refresh data* → *Run workflow*) to generate the first snapshot.
5. The **Deploy** workflow publishes the app to Pages. Share the Pages URL with stakeholders.

---

## Admin: classifying contributors

1. Open the **Admin** page of the deployed dashboard.
2. Paste a **fine-grained GitHub personal access token** scoped to this repo only, with **Contents: read/write**.
3. Toggle contributors between `Internal` / `External` / `Not set` and save. Changes are committed to `overrides.json` via the GitHub API and become visible to all viewers.

> The token is write-capable and used only in your browser session. It is never committed, logged, or included in the build. Only the admin needs a token — viewers do not.

---

## GitHub Actions workflows

| Workflow | File | Trigger | Purpose |
| --- | --- | --- | --- |
| Refresh data | [`.github/workflows/refresh-data.yml`](./.github/workflows/refresh-data.yml) | Nightly cron + manual | Fetch GitHub data, compute metrics, commit snapshots |
| Deploy | [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml) | Push to `main` + manual | Build the React app and deploy to GitHub Pages |

---

## Project structure

```
├── .github/workflows/   # refresh-data.yml, deploy.yml
├── scripts/             # fetch.ts, compute.ts, classify.ts (data pipeline)
├── config/              # repos.json, bots.json
├── data/                # committed output: current.json, contributors.json, timeseries.json, snapshots/
├── overrides.json       # admin manual classifications
├── src/                 # React app (Dashboard + Admin)
├── README.md
└── TECH_SPEC.md
```

---

## Reusing for another project

Fork/copy this repo, edit `config/repos.json`, enable Actions + Pages, and run the refresh workflow. No code changes required.

---

## License

TBD (recommend an open-source license consistent with Nava's OSS practices).
