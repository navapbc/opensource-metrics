---
title: "feat: Open Source Contributor Dashboard (all-in-GitHub)"
type: feat
status: completed
date: 2026-07-01
origin: docs/brainstorms/oss-contributor-dashboard-requirements.md
---

# feat: Open Source Contributor Dashboard (all-in-GitHub)

## Overview

Build a generic, reusable open-source contributor dashboard for a configured **public** GitHub repo (first target: `HHS/simpler-grants-gov`), used for client reporting to HHS. The system is "all-in-GitHub": a scheduled GitHub Action fetches public GitHub API data, computes metrics, and commits derived JSON; a Vite + React SPA on GitHub Pages reads that committed JSON; an admin panel commits `overrides.json` via an in-app GitHub token. Git history + a checksummed manifest are the persistence and audit layer.

This plan scaffolds the repo from the spec, builds the data pipeline, the viewer dashboard (operational + reporting), and the admin classification panel, and wires the two CI workflows.

## Problem Frame

An OSS lead needs one shareable URL answering two questions without manual data gathering: **operational** ("what community PRs/issues are open now, and what's waiting on us") and **reporting** ("how has community contribution grown over the project's life"). Numbers must be defensible, auditable, and identical across viewers for a government client. See origin: `docs/brainstorms/oss-contributor-dashboard-requirements.md` and the source-of-truth `TECH_SPEC.md`.

## Requirements Trace

- **R1** — Operational view: open external PR/issue queues with staleness + summary cards incl. awaiting-first-response count (origin §5; TECH_SPEC §12.1).
- **R2** — Reporting view: contributions-over-time, unique + new-vs-returning (PR-based) contributors, leaderboard, responsiveness (origin §3.1/§3.2/§5; TECH_SPEC §12.2).
- **R3** — Internal/external classification without org-membership APIs: override > fork heuristic (PRs) > issues hidden; bots excluded (origin §2; TECH_SPEC §10).
- **R4** — Admin panel: 3-state toggle committing `overrides.json` via in-app token, in-memory only (origin §3.5; TECH_SPEC §11).
- **R5** — Persistent, auto-accumulating, reproducible time-series committed to the repo; auditable from git history (origin §6; TECH_SPEC §5).
- **R6** — Generic/multi-repo: retarget by editing `config/repos.json`; repo selector in v1 (origin §3.4).
- **R7** — Freshness/first-run UX: loading/error/empty/per-widget-empty/stale states; "data as of" + snapshot identity (origin §3.6/§3.7).
- **R8** — Defensible metric definitions: TTFR over responded PRs only (author+bot excluded), never-answered with grace window, co-presented responsiveness block (origin §3.1/§4).
- **R9** — Security hardening for a write-capable token on a public site: CSP, dep pinning, output-encoding, Auth-header-only, PAT expiry (origin §3.5).
- **R10** — Free-tier only; no dedicated backend/database (origin §2; TECH_SPEC §15).

## Scope Boundaries

- No hosted backend/database; no HHS-infra deployment; no org-membership APIs (TECH_SPEC §3 non-goals).
- Public data only; no private-repo support in v1.
- Not a general analytics platform — scope is contributor/PR/issue health for the configured repo(s).

### Deferred to Separate Tasks

- **GitHub App + serverless token minting** (server-side commit of overrides) — recommended security fast-follow; see Key Technical Decisions D8 and Risks. Future iteration.
- **Supabase / hosted backend**, **private repos**, **in-app on-demand refresh button**, **extra metrics** (label breakdowns, per-maintainer review load, retention cohorts), **multi-repo aggregate/portfolio view** — origin §5 "Out of scope".
- **Live override application at read-time** (recomputing metrics in-browser) — v1 uses point-in-time committed snapshots; see D1.

## Context & Research

### Relevant Code and Patterns

- `TECH_SPEC.md` §7 (repo structure), §9 (data-model file shapes), §10 (classification precedence), §12.3 (metric definitions) — settled contracts that `src/types.ts` and both `classify` copies must conform to.
- `deploy.yml` and `refresh-data.yml` **currently at the repo root** — pre-existing intended CI definitions. They must be **moved to `.github/workflows/`** (not regenerated) and their assumptions honored: `npm ci`, `npm run build` → `dist/`, `npm run fetch` → writes `data/`, `vite base: "/<repo>/"`, commit as `github-actions[bot]` with message `chore(data): snapshot YYYY-MM-DD`, `deploy.yml` uses `paths-ignore: data/**`.
- No `AGENTS.md`/`CLAUDE.md`; no existing scaffolding (`package.json`, `src/`, `scripts/`, `config/`, `data/` all absent).
- Classification logic must be implemented once and shared/mirrored between `src/lib/classify.ts` and the pipeline (`scripts/classify.ts`) so UI and pipeline agree (TECH_SPEC §10).

### Institutional Learnings

- None found (`docs/solutions/` does not exist — greenfield repo).

### External References

- **Octokit (2026):** `octokit` 5.x / `@octokit/graphql` 9.x / `@octokit/rest` 22.x. Use GraphQL primary (nested reviews/comments = REST N+1 killer). `@octokit/plugin-paginate-graphql` v6 auto-paginates **only the outermost connection** — cap nested `reviews`/`comments` at `first:20-25`, detect `pageInfo.hasNextPage` and issue a follow-up query per overflowing PR. Bot detection via `author.__typename == "Bot"` (guard `author == null`); fork PRs via `isCrossRepository` / `headRepository.isFork`. Install `@octokit/plugin-throttling` + `@octokit/plugin-retry`, concurrency 1.
- **Rate limits (CORRECTION vs spec §8.2):** Actions `GITHUB_TOKEN` is **1,000 req/hr per repo**, not 5,000. A **fine-grained PAT as an Actions secret** yields 5,000/hr. 304 conditional (ETag) responses are free. Secondary limits: honor `retry-after`, then `x-ratelimit-reset`, then ≥60s backoff+jitter.
- **Vite 8.1 (Rolldown, ESM-only, Node 20.19+/22.12+) / React 19.2 / Recharts 3.9** (`accessibilityLayer` on by default; `ResponsiveContainer` needs a determinate parent height). Pin `engines` and `setup-node` to Node 20.19+.
- **GitHub Pages SPA:** use **HashRouter** (zero-infra, no 404 fallback needed) with `base: "/<repo>/"`. Deploy via `configure-pages@v6` → `upload-pages-artifact@v5` → `deploy-pages@v5`.
- **Contents API commit from browser:** GET file → blob `sha` → PUT `{message, content(base64), sha}`. Use UTF-8-safe base64 (`TextEncoder`, not raw `btoa`; no `Buffer` in browser). **409 = stale sha → re-GET fresh sha and retry** (bounded); keep `branch` top-level; writes serial.
- **Reproducibility/audit for gov:** commit **derived** JSON only (small, sorted-key/deterministic) + a **`manifest.json`** carrying source endpoint+params, RFC-3339 UTC fetch timestamp, pinned tool/action versions, and **SHA-256** of each file (FIPS 180-4; DCAT-US v3 `checksum`; Information Quality Act reproducibility). Keep raw snapshots in a **bounded rolling window** and/or as **Release assets** (no packfile bloat). Commit-only-on-change.
- **CHAOSS metric guidance:** "Issue Response Time" mandates excluding the author's own comments; bot exclusion required but mechanism is implementer's (login `[bot]` + `__typename` + known-bot list — note some bots register as `User`). Never-answered items are **right-censored** — dropping them or coercing open→now biases the median downward; report **% answered separately + median/percentiles + N**, never mean alone. Filter PRs out of the REST issues endpoint (`pull_request` key). Separate merged from closed-without-merge; flag self-merges; document timezone (UTC) and reopened-issue handling.

## Key Technical Decisions

- **D1 — Overrides are point-in-time; an override commit triggers an immediate reclassify (resolves origin §8 P0 #1 + review P0).** Reported metrics come from the committed pipeline snapshot. The admin toggle writes `overrides.json`, which — critically — **triggers a lightweight reclassify-only pipeline run** via an `on: push` path filter on `overrides.json` in `refresh-data.yml` (reclassify recomputes derived metrics from the existing cache **without** re-fetching, so it completes in ~1–2 min). This wires the "applies on next refresh" promise to minutes, not up to 24 h. The Admin table **live-computes** effective classification (`override ?? forkHeuristic ?? 'unknown'`) from the loaded `overrides.json` blob plus unsaved in-memory edits — a local preview; the dashboard's *reported metrics* update only after the reclassify commit lands. The header shows `generatedAt` **and the snapshot commit SHA**; the guarantee is stated as **"identical for viewers within one snapshot interval"** (point-in-time), not absolute.
- **D2 — Commit complete normalized history + derived + manifest to `main`; no bounded window (resolves P0 #2 + review P0/P1 consensus).** The reviewers converged: a bounded window contradicts "full recompute from complete history." For v1, commit the **complete normalized raw history** (`data/raw/`, sorted-key deterministic JSON) alongside derived JSON + `manifest.json` (SHA-256 + provenance) to `main`. This is the brainstorm's own offered option, keeps history durably in git for audit re-derivation, and drops the bounded-window/Release-asset/orphan-branch machinery as speculative for a single repo's v1 lifetime. Revisit git size only if it becomes a real problem after months of real data (fast-follow). `PROVENANCE.md` defines reproducibility against this committed store.
- **D2a — Periodic full reconciliation for deletions (resolves review P1).** Incremental `updatedAt` fetch never re-surfaces deleted/spam-removed items, so counts drift upward. `refresh-data.yml` runs a **weekly full re-fetch** (rebuild from complete history) that reconciles deletions. Between reconciliations, `PROVENANCE.md` documents that counts are "contributions observed as of last full reconciliation" so the metric definition matches the implementation.
- **D3 — Fine-grained PAT secret for fetching, tightly scoped.** `refresh-data.yml` authenticates with a repo secret **`METRICS_FETCH_TOKEN`** — a fine-grained PAT scoped to **Contents: read + Metadata: read on the single target repo only, max 90-day expiry**, with a rotation runbook step in README/SECURITY — for 5,000/hr. Falls back to `GITHUB_TOKEN` only if absent (logged warning: 1,000/hr cap). Commit-back uses the workflow `GITHUB_TOKEN` with `contents: write`. **`refresh-data.yml` must never gain a `pull_request`/`pull_request_target` trigger** (fork-PR secret-exfiltration vector) — only `schedule`/`workflow_dispatch`/`push`.
- **D4 — Repo is public.** Required for unlimited Actions minutes and simplest Pages hosting. Implies contributor internal/external labels are public — documented with a privacy/correction note (origin §7).
- **D5 — GraphQL primary, resumable multi-run backfill.** Page PRs/issues outer-loop (first:25), nested reviews/comments (first:20) with overflow follow-up. `state.json` holds `endCursor`, `updatedAt` watermark, and `backfillComplete`. Each run works until rate budget low or a `timeout-minutes` cap, then checkpoints. Incremental runs watermark on `updatedAt` (with small overlap for clock skew) and upsert by `repo + number`.
- **D6 — Metric semantics (CHAOSS-grounded, resolves P1 #3/#5).** TTFR = median (+ p15/p85) of first non-author, non-bot review/comment minus `created_at`, over **responded** external PRs only. `%` never-answered excludes PRs younger than a **grace window** (`config.responseGraceDays`, default 14) and is reported with N and separately from timing. New-vs-returning is suppressed with a "history incomplete" note until `backfillComplete`. Merged vs closed-without-merge separated; self-merges flagged; UTC calendar time; PRs filtered out of the issues endpoint.
- **D7 — Classification single-source.** One module implements precedence (override > fork heuristic via `isCrossRepository` > issues hidden; bots via `__typename` + `config/bots.json` logins/patterns; deleted-fork `headRepository == null` → external). Shared between UI and pipeline to guarantee agreement (TECH_SPEC §10).
- **D8 — Client-side write token for v1, hardened, with documented residual risk (resolves P1 #6).** Per the fixed origin decision, the admin PAT is held in-memory only, sent solely as an `Authorization` header, on a site with a strict CSP (`connect-src https://api.github.com`), pinned lockfile + `npm audit`, and JSX auto-escaping (no `dangerouslySetInnerHTML`). Documented: CSP/storage do **not** stop a compromised dependency; the **GitHub App + serverless minting** path (Deferred) is the recommended way to remove the standing browser credential.
- **D9 — Stack pins:** Node **20.19+** (`engines` + `setup-node` in *both* workflows, or read `.nvmrc`), Vite 8.1 (fallback Vite 7 if plugin friction), React 19.2, Recharts 3.9, TypeScript. npm (workflows assume `npm ci`). HashRouter for Pages. Pin all third-party Actions by **commit SHA** (not mutable tag) and add `.github/dependabot.yml` covering `npm` + `github-actions`. TECH_SPEC §6 ("Node 20+") is superseded by this 20.19+ pin.
- **D10 — Derived data is served from `public/data/` so it ships in the Pages build (resolves review P0).** The committed `data/` at the repo root is **not** a Vite build input, so a runtime `fetch('/<repo>/data/*.json')` would 404 on Pages. Therefore the pipeline writes the app-read derived JSON (current/contributors/timeseries/manifest) into **`public/data/`** (Vite auto-copies `public/` into `dist/` under `BASE_URL`). Consequently `deploy.yml` **drops `paths-ignore: data/**`** for that path so a nightly data commit rebuilds+redeploys Pages with fresh data (cheap on a public repo; also fixes the "fresh data never reaches Pages" coupling). The bulky raw history + `state.json` stay under repo-root `data/raw/` (not served, not a deploy trigger). The app reads via `import.meta.env.BASE_URL + 'data/...'`.

## Open Questions

### Resolved During Planning

- **Fetch auth / rate limit** → D3 (fine-grained PAT secret, scoped + 90-day expiry; GITHUB_TOKEN is 1,000/hr).
- **Raw cache location (P0 #2)** → D2 (commit complete raw history to git; no bounded-window/Release complexity in v1).
- **Overrides live vs. recompute (P0 #1)** → D1 (point-in-time snapshot + surfaced commit SHA + `overrides.json` push triggers reclassify).
- **How committed data reaches Pages (review P0)** → D10 (derived JSON in `public/data/`; deploy triggers on it; raw under `data/raw/**` ignored).
- **Deletion drift (review P1)** → D2a (weekly full reconciliation; counts defined "as of last reconciliation").
- **Determinism vs. timestamps (review P1)** → scoped to derived data files, excluding provenance timestamps (Unit 5).
- **Never-answered inflation (P1 #3)** → D6 (grace window + report N, median/percentiles, % answered separately).
- **firstContributionAt under truncated backfill (P1 #5)** → D6 (suppress new-vs-returning until `backfillComplete`).
- **Repo visibility** → D4 (public).
- **SPA routing** → HashRouter (D9).

### Deferred to Implementation

- Exact GraphQL query field selection and nested-connection `first:` tuning against `simpler-grants-gov`'s real size (measure first full run; adjust page sizes / date-chunking).
- Whether periodic full raw snapshots go to Release assets vs. an orphan `data-raw` branch — pick during Unit 6 based on observed raw size.
- Exact Tailwind vs. CSS-modules choice (implementer's choice per spec; does not affect data contracts).
- Final `responseGraceDays`, `stalenessThresholdDays`, and `reportingReadyCoverageThreshold` values (defaults 14/14/0.8; confirm with stakeholder before first HHS report).
- **First-fetch spike** against `simpler-grants-gov` to measure GraphQL point cost + total PR/issue count, validating whether the resumable-backfill machinery is load-bearing before finalizing Unit 4 (if history fits one run, the checkpoint state is effectively always-complete).
- Whether to keep `src/lib/data.ts` as a thin seam or inline the fetch (low-cost either way; kept as a seam without over-justifying a future backend).

### Needs stakeholder sign-off (product/legal)

- **Public, permanent contributor labels (D4):** publicly committing named GitHub logins tagged internal/external to a Nava-owned, HHS-associated public repo is permanent in git history. Confirm this is acceptable (consent + correction path), or decide to keep per-login labels out of the public artifact (e.g., publish aggregate-only output). Elevated from a README note to an explicit decision per review.
- **Reproducibility horizon:** confirm the audit guarantee (re-derive from committed raw history) meets HHS expectations, and acknowledge the D2a "as of last reconciliation" count semantics.

## Output Structure

    oss-contributor-dash/
    ├── .github/
    │   ├── workflows/
    │   │   ├── refresh-data.yml    # moved from repo root; +override push trigger +weekly reconcile
    │   │   └── deploy.yml          # moved from repo root; paths-ignore: data/raw/**
    │   └── dependabot.yml          # npm + github-actions
    ├── scripts/
    │   ├── fetch.ts                # GraphQL fetch + resumable backfill
    │   ├── compute.ts              # metrics + snapshots + manifest
    │   ├── classify.ts             # one-line re-export of src/lib/classify
    │   └── run.ts                  # entry: npm run fetch → fetch→compute→write
    ├── config/
    │   ├── repos.json
    │   └── bots.json
    ├── public/data/                # DERIVED output, served by Pages (Vite build input)
    │   ├── current.json
    │   ├── contributors.json
    │   ├── timeseries.json
    │   ├── manifest.json           # SHA-256 + provenance
    │   └── snapshots/YYYY-MM-DD.json
    ├── data/raw/                   # complete normalized raw history + state (NOT served)
    │   ├── prs.json / issues.json  # complete, sorted-key
    │   └── state.json              # fetch watermark + endCursor + backfillComplete
    ├── overrides.json              # admin source of truth (committed via Contents API)
    ├── src/
    │   ├── main.tsx / App.tsx
    │   ├── pages/{Dashboard.tsx, Admin.tsx}
    │   ├── components/{cards, tables, charts, filters, StaleBanner, RepoSelector}
    │   ├── lib/{data.ts, github.ts, classify.ts, metrics.ts}
    │   └── types.ts
    ├── index.html
    ├── vite.config.ts, tsconfig.json, package.json, .nvmrc, .gitignore
    ├── PROVENANCE.md
    ├── README.md, TECH_SPEC.md

## High-Level Technical Design

> *This illustrates the intended approach and is directional guidance for review, not implementation specification. The implementing agent should treat it as context, not code to reproduce.*

```
                 (cron 0 6 * * * + workflow_dispatch)
                              │
        ┌─────────────────────▼──────────────────────┐
        │  refresh-data.yml  (contents: write)        │
        │  auth: METRICS_FETCH_TOKEN (fine-grained)   │
        │                                             │
        │  run.ts:                                    │
        │   fetch.ts ──GraphQL(paginate+throttle)──▶ raw + state.json
        │      │  (resumable: endCursor, watermark, backfillComplete)
        │      ▼                                      │
        │   compute.ts ─▶ classify(shared) ─▶ metrics│
        │      ▼                                      │
        │   write derived JSON (sorted keys)          │
        │      + manifest.json (SHA-256 + PROV)       │
        │      + snapshots/YYYY-MM-DD.json            │
        │   commit-only-on-change (github-actions[bot])
        └─────────────────────┬───────────────────────┘
                              │ commit to main (data/**)
    (push main, paths-ignore: data/**)   │
        ┌─────────────────────▼───────────────────────┐
        │  deploy.yml ─▶ vite build ─▶ Pages           │
        └─────────────────────┬───────────────────────┘
                              ▼
     React SPA (HashRouter, CSP meta)  ── reads /data/*.json (fetch)
        Tabs:  Operational | Reporting | Admin
                                          │ paste in-memory PAT
                                          ▼
                         github.ts ─ Contents API PUT overrides.json
                              (GET sha → PUT → 409? re-GET+retry)
```

## Implementation Units

- [x] **Unit 1: Project scaffold + workflow relocation**

**Goal:** Stand up the Vite + React + TS project, config files, and move the two CI workflows into `.github/workflows/` honoring their existing assumptions.

**Requirements:** R6, R10 (foundation for all)

**Dependencies:** None

**Files:**
- Create: `package.json` (engines Node ≥20.19; scripts `dev`,`build`,`preview`,`fetch`,`test`,`typecheck`; deps react/react-dom 19, recharts 3, octokit + graphql/rest + plugin-throttling + plugin-retry + plugin-paginate-graphql; devDeps vite 8, typescript, vitest, @testing-library/react), `tsconfig.json`, `vite.config.ts` (`base: "/<repo>/"`), `index.html`, `.nvmrc`, `.gitignore`
- Create: `config/repos.json`, `config/bots.json` (shapes per TECH_SPEC §9.1/§9.2)
- Move: `deploy.yml` → `.github/workflows/deploy.yml`; `refresh-data.yml` → `.github/workflows/refresh-data.yml`
- Create: `.github/dependabot.yml` (npm + github-actions), `.github/workflows/ci.yml` (runs `npm run typecheck && npm run test` on PRs/push)
- Test: `vite.config.test.ts` (base path) — minimal

**Approach:**
- Reconcile scripts to what the workflows already call (`npm run build` → `dist/`, `npm run fetch`). Do not rename these.
- **Pin all third-party Actions by commit SHA** (with a version comment), not mutable tags — e.g. `configure-pages`/`upload-pages-artifact`/`deploy-pages`/`checkout`/`setup-node`. Add Dependabot for both `npm` and `github-actions` ecosystems.
- Add a **CI test gate** (`ci.yml`) so the per-unit test suites actually gate merges.
- `.gitignore` excludes `node_modules`, `dist`, local `.env`; **does not** ignore `public/data/` or `data/raw/`.

**Patterns to follow:** TECH_SPEC §6/§7; existing `deploy.yml`/`refresh-data.yml` assumptions.

**Test scenarios:**
- Happy path: `vite.config` exposes the configured `base` so built asset URLs are prefixed correctly.
- Edge case: `npm run build` produces `dist/index.html` (smoke — validates the deploy workflow's assumption).
- `Test expectation: minimal` — this unit is mostly scaffolding; behavioral tests live in later units.

**Verification:** `npm ci && npm run build` succeeds locally; workflows resolve under `.github/workflows/`; `npm run fetch` script exists (may be a stub until Unit 4).

---

- [x] **Unit 2: Shared types + config loader**

**Goal:** Define TS types for every data-file shape and a config loader, shared by pipeline and app.

**Requirements:** R1–R7 (contracts)

**Dependencies:** Unit 1

**Files:**
- Create: `src/types.ts` (Repo config, Bots, Overrides, Contributor, CurrentQueueItem, Current, TimeseriesMonth, Timeseries, Manifest, FetchState, **RawPR, RawIssue, RawEvent**)
- Create: `src/lib/config.ts` (load + validate `config/repos.json`, `config/bots.json`)
- Test: `src/lib/config.test.ts`

**Approach:** Types mirror TECH_SPEC §9 exactly (incl. `override`/`forkHeuristic` nullable, `effectiveClassification`). This unit **owns all type definitions** (later units populate them). Add fields introduced by this plan: `Manifest` (sha256 map + provenance), `FetchState` (endCursor, updatedAtWatermark, backfillComplete), contributor `classificationSource` ('override'|'fork-heuristic'|'unknown'), and `historyComplete` on derived payloads. **Define the Unit 4→Unit 5 raw contract** — `RawPR`/`RawIssue`/`RawEvent`: `number`, `author {login, __typename}` (nullable), `createdAt`, `mergedAt`, `closedAt`, `state`, `isCrossRepository`, `headRepository` (nullable), and normalized `reviews[]`/`comments[]` of `{author, createdAt}`. Config type includes `stalenessThresholdDays`, **`responseGraceDays`** (default 14), and **`reportingReadyCoverageThreshold`** (default e.g. 0.8).

**Patterns to follow:** TECH_SPEC §9.1–§9.6.

**Test scenarios:**
- Happy path: valid `repos.json` parses into typed config incl. `defaultRepo`, `stalenessThresholdDays`, `responseGraceDays`.
- Edge case: missing `defaultRepo` when multiple repos configured → validation error.
- Error path: malformed JSON → clear thrown error naming the file.

**Verification:** `npm run typecheck` passes; config loader round-trips the committed config files.

---

- [x] **Unit 3: Shared classification module**

**Goal:** Implement the single-source classification precedence used by both pipeline and UI.

**Requirements:** R3, R7 (coverage indicator)

**Dependencies:** Unit 2

**Files:**
- Create: `src/lib/classify.ts` (per-item PR classification, per-contributor `forkHeuristic`, effective resolution, bot detection, coverage %)
- Create: `scripts/classify.ts` (a **one-line re-export**: `export * from '../src/lib/classify'` — a single implementation, no mirrored copy)
- Test: `src/lib/classify.test.ts`

**Approach:** Precedence: override → PR fork heuristic (`isCrossRepository === true` ⇒ external; base-repo branch ⇒ internal; `headRepository == null` deleted-fork ⇒ external) → issues with no override hidden. Bots excluded via `author.__typename === 'Bot'` OR `config/bots.json` login list OR `[bot]` pattern (guard `author == null`). `effectiveClassification = override ?? forkHeuristic ?? 'unknown'`. Add `classificationCoverage()` → % of active contributors still `unknown`/heuristic-only (feeds the reporting-ready indicator, P1 #4).

**Patterns to follow:** TECH_SPEC §10; edge cases §17.

**Test scenarios:**
- Happy path: fork PR → external; base-repo-branch PR → internal.
- Override wins: contributor set `internal` but all PRs from forks → effective `internal` (maintainer-via-fork case, §17).
- Edge case: `headRepository == null` (deleted fork) → external unless overridden.
- Edge case: unclassified issue author → hidden from breakdown (not counted external or internal).
- Bots: `__typename==Bot`, login in list, and `[bot]`-suffix each excluded; `author==null` treated as bot/skip without throwing.
- Coverage: mixed set → correct `unknown`/heuristic-only percentage.

**Verification:** Every precedence branch and §17 edge case covered by a passing test against the single `src/lib/classify.ts` module (the `scripts` copy is a re-export, so there is one implementation to verify). `classificationCoverage()` returns the % of active contributors still `unknown`/heuristic-only, consumed by the reporting-ready banner (Unit 9) and Admin panel (Unit 10).

---

- [x] **Unit 4: GitHub fetch layer (GraphQL, resumable backfill)**

**Goal:** Fetch full + incremental PR/issue history (with nested reviews/comments) within rate limits, resumably.

**Requirements:** R3, R5, R8

**Dependencies:** Unit 2

**Files:**
- Create: `scripts/fetch.ts`, `src/lib/github-graphql.ts` (query builders + pagination helpers)
- Create/Update: `data/state.json` (written at runtime)
- Test: `scripts/fetch.test.ts` (mocked Octokit)

**Approach:** Octokit with `plugin-throttling` + `plugin-retry`, concurrency 1. Auth from `METRICS_FETCH_TOKEN` else `GITHUB_TOKEN` (warn). Outer paginate PRs/issues (first:25) ordered by `UPDATED_AT`; nested `reviews`/`comments` first:20 requesting `createdAt`, `author{login __typename}`; detect nested `hasNextPage` → follow-up query per overflowing node. Incremental: read `state.json` watermark, fetch `updatedAt > watermark - skew`, upsert by `repo+number`. Backfill: loop until `rateLimit.remaining` low or `timeout-minutes` cap, checkpoint `endCursor`, set `backfillComplete` when history exhausted. The `paginate-graphql` plugin owns **only the outer** PR/issue connection; nested `reviews`/`comments` overflow is handled by **hand-rolled cursor follow-up queries per node** (the plugin must not traverse nested connections). Use ETag/conditional requests where cheap. Filter PRs out of any issue results. **Convergence safeguard:** the initial backfill crawls a *fixed frontier* (order by `CREATED_AT` ascending or freeze the `updatedAt` upper bound) so incremental activity can't push the frontier ahead indefinitely; log per-run progress (items remaining / cursor) into `state.json` and the manifest; emit a warning if `backfillComplete` hasn't flipped after K runs. Incremental fetch only begins after `backfillComplete`.

**Execution note:** Before finalizing the resumability design, run a **first-fetch spike** against `simpler-grants-gov` to measure GraphQL point cost and total PR/issue count (Open Questions). If full history fits in one run, the checkpoint/resume state collapses to always-complete — keep the code path but note it may be unexercised. Start with a failing test for the resumable-checkpoint contract (watermark in → only-newer items fetched, `endCursor` persisted).

**Patterns to follow:** `@octokit/plugin-paginate-graphql` (outer-only), throttling `onRateLimit`/`onSecondaryRateLimit` returning true; watermark-with-overlap.

**Test scenarios:**
- Happy path: two-page PR history assembles all nodes with nested reviews/comments (mocked cursors).
- Incremental: watermark set → only items with `updatedAt` beyond it are re-fetched; unchanged items untouched.
- Edge case: nested reviews `hasNextPage:true` → follow-up query issued; no silent truncation.
- Edge case: `author == null` node handled without crash.
- Error path: secondary-rate-limit response → throttling retry path invoked (return true), not a hard failure.
- Resumability: run interrupted at cap → `state.json` holds `endCursor`; next run resumes from it; `backfillComplete` flips only when exhausted.

**Verification:** Against a small mocked dataset, fetch yields a complete normalized raw set; interrupted run resumes correctly; PRs never appear as issues.

---

- [x] **Unit 5: Compute metrics, snapshots, and manifest**

**Goal:** Transform raw data into deterministic derived JSON with defensible metric semantics and a checksummed audit manifest.

**Requirements:** R1, R2, R5, R8 (D1, D6)

**Dependencies:** Unit 3, Unit 4

**Files:**
- Create: `scripts/compute.ts`, `src/lib/metrics.ts` (pure metric functions, shared with UI where useful)
- Create: `scripts/run.ts` (entry for `npm run fetch`: fetch → compute → write)
- Writes: `data/current.json`, `data/contributors.json`, `data/timeseries.json`, `data/manifest.json`, `data/snapshots/YYYY-MM-DD.json`
- Test: `src/lib/metrics.test.ts`, `scripts/compute.test.ts`

**Approach:** **Deterministic value-bearing output** (sorted keys, stable ordering): given identical raw input, the *derived data files* (current/contributors/timeseries/snapshots) are byte-identical. The determinism guarantee **explicitly excludes** inherently time-varying provenance fields — `current.json.generatedAt` and `manifest.json`'s fetch timestamp/tool versions — which change per run by design; `manifest.json` is therefore not byte-identical and is excluded from the determinism test (the manifest does not self-checksum). Compute per TECH_SPEC §12.3 + D6: opened/merged by month (UTC); unique/new/returning external contributors PR-based; `firstContributionAt` = first external PR opened; leaderboard by merged PRs; **TTFR** median + p15/p85 over responded external PRs (first non-author, non-bot review/comment); **awaiting-first-response** count; **% never-answered** excluding PRs younger than `responseGraceDays`, reported with N; separate merged vs closed-without-merge; flag self-merges. When `state.backfillComplete === false`, mark **all** history-dependent outputs incomplete (a `historyComplete: false` flag in the payload) — not just new-vs-returning but also unique counts, leaderboard, and contributions-over-time (see Unit 9 banner). Same-day snapshot overwrites. `manifest.json`: per-file SHA-256 of each derived + raw file, source endpoint+params, RFC-3339 UTC fetch time, tool/action versions, raw→derived provenance links.

**Execution note:** Implement metric functions test-first — these are the defensibility core.

**Patterns to follow:** CHAOSS Issue Response Time (author exclusion); percentiles not mean; deterministic canonical JSON; TECH_SPEC §9.4–§9.6 shapes.

**Test scenarios:**
- Happy path: known fixture → expected `timeseries` monthly counts (opened/merged/unique/new).
- TTFR: PR with bot comment then human comment → measures the human one; author's own comment ignored; PR with no human response excluded from median.
- Never-answered: PR opened yesterday (within grace) excluded from denominator; old unanswered PR included; result reports N.
- New-vs-returning: contributor's 2nd-month PR → returning; first-ever PR month → new; when `backfillComplete=false` these fields are suppressed/flagged.
- Edge case: zero external PRs → metrics emit `null`/`0` sentinels (no divide-by-zero/NaN).
- Determinism: running compute twice on identical raw input yields byte-identical **derived data files** (sorted keys), excluding `generatedAt`/manifest timestamps.
- Manifest: SHA-256 of each derived and raw file matches file bytes; provenance fields populated; manifest is not byte-identical across runs (timestamp) and not self-checksummed.
- History-incomplete: with `backfillComplete=false`, outputs carry `historyComplete:false` and new-vs-returning is suppressed.
- Same-day re-run overwrites `snapshots/YYYY-MM-DD.json` rather than duplicating.

**Verification:** Fixture-driven metrics match hand-computed expectations; `manifest.json` checksums verify; output is deterministic.

---

- [x] **Unit 6: Refresh workflow wiring + raw persistence**

**Goal:** Make `refresh-data.yml` run the pipeline, persist state/raw within budget, and commit derived data + manifest only on change.

**Requirements:** R5, R10 (D2, D3)

**Dependencies:** Unit 5

**Files:**
- Modify: `.github/workflows/refresh-data.yml`
- Create: `PROVENANCE.md`
- Test: pipeline dry-run script / CI validation (no unit test — infra)

**Approach:** Add `env: METRICS_FETCH_TOKEN` (repo secret) alongside `GITHUB_TOKEN`; keep `permissions: contents: write`; pin `node-version` to `20.19` (or read `.nvmrc`); set `timeout-minutes` (e.g., **50**, well under the 6-h job cap) for resumable backfill. **Triggers:** `schedule` (offset off top-of-hour) + `workflow_dispatch` + a new **`push` filter on `overrides.json`** that runs a **reclassify-only** path (skips fetch; recomputes derived metrics from the committed cache) so admin overrides apply within minutes (D1). Add a **weekly full-reconciliation** schedule entry (rebuild from complete history, reconciling deletions — D2a). Commit derived JSON to **`public/data/`** and complete raw history + `state.json` to **`data/raw/`**, commit-only-on-change (`git diff --quiet || commit`) as `github-actions[bot]` with the existing message format. Correct the stale in-file comment (`GITHUB_TOKEN` is 1,000/hr, PAT 5,000/hr). Note the 60-day auto-disable and that scheduled cron is best-effort. Pin third-party Actions by commit SHA.

**Patterns to follow:** repo-research reconciliation notes; git-scraping commit-on-change; releases-as-fixity.

**Test scenarios:** `Test expectation: none — CI/infra unit.` Validate via a manual `workflow_dispatch` dry run (see Verification).

**Verification:** Manual dispatch runs fetch→compute, commits `data/**` only when changed, writes `manifest.json`, and (first run) checkpoints backfill state; a second dispatch with no upstream changes produces no commit.

---

- [x] **Unit 7: App shell — data layer, routing, global states, CSP**

**Goal:** App skeleton that loads committed JSON, routes between tabs, shows freshness/first-run states, and ships the CSP.

**Requirements:** R4, R6, R7, R9 (D1, D8, D10) — Unit 7 owns the admin route + in-memory token state lifecycle (R4); Unit 10 owns the table + save logic.

**Dependencies:** Unit 2

**Files:**
- Create: `src/main.tsx`, `src/App.tsx`, `src/lib/data.ts` (source loader), `src/components/StaleBanner.tsx`, `src/components/RepoSelector.tsx`, `src/components/states/{Loading,ErrorState,EmptyState}.tsx`
- Modify: `index.html` (CSP `<meta>`)
- Test: `src/lib/data.test.ts`, `src/App.test.tsx`

**Approach:** HashRouter; tabs Operational (default) / Reporting / Admin implemented as an ARIA `tablist`/`tab`/`tabpanel` with **roving tabindex + arrow-key navigation** (WAI-ARIA APG); Admin reached by explicit nav, never rendering token UI inline with viewer content. `RepoSelector` in header renders as a **static, non-interactive label when only one repo is configured**, becoming an interactive dropdown only at 2+ repos. `data.ts` loads `BASE_URL + 'data/*.json'` (thin source seam; the "future backend swap" is a comment, not a v1 requirement — see judgment note). Global states: loading (skeletons), fetch-error (distinct banner), empty (no data files → point to Refresh workflow). Header shows "Data as of `generatedAt`" + snapshot **commit SHA** (D1). `StaleBanner` fires when `generatedAt` older than threshold; uses an ARIA live region + icon (not color alone). CSP meta per D8 (verified against real build in Unit 12): `default-src 'none'; script-src 'self'; connect-src https://api.github.com; img-src 'self' https://avatars.githubusercontent.com data:; ...`.

**Patterns to follow:** Vite `import.meta.env.BASE_URL` for base-aware fetch paths; HashRouter.

**Test scenarios:**
- Happy path: with fixture JSON, App renders Operational tab and the "data as of" + SHA header.
- Empty: no data files (fetch 404) → EmptyState pointing to Refresh workflow (not blank/error).
- Error: malformed JSON / network error → ErrorState banner, distinct from empty.
- Loading: pending fetch → skeleton state.
- Stale: `generatedAt` older than threshold → StaleBanner rendered in an ARIA live region.
- Routing: navigating to Admin does not mount token UI within Reporting/Operational trees.

**Verification:** All five states reachable with fixtures; CSP present in built `index.html`; base-path-aware data fetch works under a project Pages base.

---

- [x] **Unit 8: Operational panel**

**Goal:** Render open external PR/issue queues with staleness and summary cards.

**Requirements:** R1

**Dependencies:** Unit 7

**Files:**
- Create: `src/pages/Dashboard.tsx` (operational section), `src/components/{QueueTable,SummaryCards,StaleBadge}.tsx`
- Test: `src/components/QueueTable.test.tsx`, `src/pages/Dashboard.test.tsx`

**Approach:** PR queue sorted by age, each row linking out, showing author, ageDays, stale badge past `stalenessThresholdDays`. Issue queue same shape (classified authors only). Summary cards: open external PR count, count stale, oldest age, **awaiting-first-response count**. Per-widget empty states ("No open external PRs"). **Responsive:** below a defined breakpoint, tables switch to horizontal scroll with a sticky first column or a stacked-card layout (shared table pattern reused by Unit 10's contributor table).

**Patterns to follow:** TECH_SPEC §12.1; JSX auto-escaping for all GitHub-sourced text (no `dangerouslySetInnerHTML`).

**Test scenarios:**
- Happy path: items past threshold show stale badge; sorted oldest-first.
- Edge case: empty queue → "No open external PRs yet" (no empty table).
- Edge case: issue with unclassified author is absent from the issue queue.
- Summary cards reflect counts incl. awaiting-first-response.

**Verification:** Queues, badges, and cards match fixture data; external-only filtering holds.

---

- [x] **Unit 9: Reporting panel (charts, cohorts, responsiveness)**

**Goal:** Render lifetime trends, contributor cohorts, leaderboard, and the co-presented responsiveness block.

**Requirements:** R2, R8 (D6)

**Dependencies:** Unit 7

**Files:**
- Create: `src/pages/Dashboard.tsx` (reporting section), `src/components/charts/{TrendChart,ContributorsChart}.tsx`, `src/components/{Leaderboard,ResponsivenessBlock,ChartDataTable,ReportingReadyBanner,HistoryIncompleteBanner}.tsx`
- Test: `src/components/ResponsivenessBlock.test.tsx`, `src/components/charts/TrendChart.test.tsx`, `src/components/ReportingReadyBanner.test.tsx`

**Approach:** Recharts Line/Area/Bar in `ResponsiveContainer` wrappers with **explicit heights**. Contributor metrics labeled **"code contributors (PR-based)"** with the not-representing-issues caveat. **`ReportingReadyBanner` (active gate, not passive indicator):** when `classificationCoverage()` is below `reportingReadyCoverageThreshold`, render a prominent, **non-dismissible** banner co-located with the external-split figures ("Contributor classifications are X% unverified — figures may overstate external contribution; review in Admin before reporting"), so any screenshot carries the caveat (Operational tab stays unblocked). **`HistoryIncompleteBanner`:** when `historyComplete === false`, gate **all** lifetime/cumulative widgets (unique count, leaderboard, contributions-over-time), not just new-vs-returning. Leaderboard by merged PRs. **ResponsivenessBlock co-presents** median (+p15/p85), awaiting-first-response count, and % never-answered (with N) at equal visual weight — median never alone (R8). Each chart has an accessible `ChartDataTable` (visually-hidden/toggleable) equivalent.

**Patterns to follow:** Recharts 3 responsive-container determinate-height rule; `accessibilityLayer` default-on; percentiles-not-mean presentation.

**Test scenarios:**
- Happy path: timeseries fixture → trend chart renders series; data-table equivalent present.
- Responsiveness: block renders all three figures together; median-only rendering is not possible (assert all three present or a documented empty).
- Cohorts: "code contributors (PR-based)" label + caveat present.
- History-incomplete: when `historyComplete=false`, `HistoryIncompleteBanner` gates unique count, leaderboard, AND contributions-over-time (not just new-vs-returning).
- Reporting-ready: coverage below threshold → non-dismissible `ReportingReadyBanner` renders beside the external-split figures; above threshold → no banner.
- Edge case: zero external activity → per-widget empty states, no NaN/`0%` where "—" is correct.
- Accessibility: each chart exposes a table/text alternative.

**Verification:** Charts render with fixtures at a determinate height; responsiveness figures always co-presented; accessible alternatives exist.

---

- [x] **Unit 10: Admin panel + Contents API write**

**Goal:** Contributor management table with 3-state toggle and provenance, plus the hardened in-app `overrides.json` commit.

**Requirements:** R3, R4, R7, R9 (D1, D7, D8)

**Dependencies:** Unit 3, Unit 7

**Files:**
- Create: `src/pages/Admin.tsx`, `src/components/{ContributorTable,ClassificationToggle,TokenField,SaveStatus}.tsx`, `src/lib/github.ts` (Contents API write)
- Test: `src/lib/github.test.ts` (mocked Octokit), `src/components/ClassificationToggle.test.tsx`, `src/pages/Admin.test.tsx`

**Approach:** Table: avatar, login, PR/issue counts, first/last contribution, **classification source badge** (override / via fork heuristic / not set), and the 3-state toggle (Internal/External/Not set). Filter/search by login; filter by state; highlight `unknown`. Repo selector when multi-repo. `TokenField`: in-memory only (never storage), clear admin-only/write-capable warning + "re-enter each session" + "changes apply on next data refresh" (D1). **Initial state (no token entered):** ContributorTable + badges always render read-only from committed data (no token needed); the toggle is interactive, but changing it with no token present focuses/prompts the `TokenField` inline rather than firing a failing API call. **Keyboard:** `ClassificationToggle` is an ARIA `radiogroup` (arrow-key select, visible focus, `aria-checked`, label text not color alone). **Responsive:** contributor table uses the shared narrow-viewport pattern (Unit 8). `github.ts`: **validate the constructed `overrides.json` against the `Overrides` type before PUT** (client-side integrity; the pipeline also validates on load per Unit 5); GET `overrides.json` → blob `sha` → apply change → PUT with UTF-8-safe base64 + `sha`; **409 → re-GET fresh sha and retry** (bounded); PAT sent only as `Authorization` header; serial writes. `SaveStatus` renders in a persistent status region above the table (most-recent save state) plus a transient inline indicator on the changed row: in-progress → success (link to commit + "applies after the reclassify run, D1") → specific error ("Token invalid or missing Contents: write scope") with retry. **Optional "Refresh now"** affordance dispatches `refresh-data.yml` via the API (the admin PAT already carries scope) for pre-report reconciliation (D1).

**Execution note:** Test-first for the 409 re-GET-and-retry contract.

**Patterns to follow:** Contents API optimistic concurrency; `TextEncoder` base64 (no `Buffer`); JSX auto-escaping.

**Test scenarios:**
- Happy path: toggle change → GET sha → PUT with new content and sha → success status with commit reference.
- 409 conflict: first PUT returns 409 → re-GET fresh sha → retry succeeds; no force-write with stale sha.
- Error path: invalid token / missing scope → specific error message + retry affordance; token never logged.
- Provenance: a contributor classified by heuristic shows "via fork heuristic"; setting a differing toggle value is presented as creating an override.
- Non-ASCII login/content → base64 round-trips correctly (UTF-8 safe).
- No-token state: table renders read-only; changing a toggle with no token focuses/prompts TokenField (no failed API call).
- Validation: a malformed override payload is rejected client-side before PUT (integrity guard).
- Keyboard: toggle operable via arrow keys with visible focus and `aria-checked`.
- Token lifecycle: token held in memory only; reload clears it (not read from any storage).

**Verification:** With mocked Octokit, an override edit commits updated `overrides.json`; 409 path recovers; token never persisted; save states are explicit.

---

- [x] **Unit 11: Deploy workflow + Pages verification**

**Goal:** Confirm the build/deploy path to GitHub Pages works end-to-end.

**Requirements:** R6, R10

**Dependencies:** Unit 1, Unit 7 (buildable app)

**Files:**
- Modify: `.github/workflows/deploy.yml` (pin actions by SHA; change `paths-ignore` from `data/**` to **`data/raw/**`**)
- Test: `Test expectation: none — CI/infra unit.`

**Approach:** Ensure `base` matches the repo name; HashRouter avoids 404-fallback complexity. Confirm Pages source = "GitHub Actions". Per D10, derived data lives in `public/data/` (a Vite build input) so a data refresh **should** rebuild+redeploy with fresh data; only the bulky raw store under `data/raw/**` is `paths-ignore`d to avoid deploy churn. This reconciles the freshness coupling the review flagged.

**Verification:** Push to `main` builds and publishes to Pages; the deployed URL serves the app and reads `public/data/*.json` (present in `dist/`); a derived-data refresh redeploys with fresh data; commits touching only `data/raw/**` do not trigger a redeploy.

---

- [x] **Unit 12: Security hardening finalization + docs**

**Goal:** Lock in the security posture and document setup, retargeting, reporting-ready guidance, and privacy.

**Requirements:** R9, R6 (D4, D8)

**Dependencies:** Units 7, 10

**Files:**
- Modify: `index.html` (final CSP), `package.json` (lockfile + `npm audit` / CI check), `README.md` (incl. a Security section — no standalone SECURITY.md; single-admin tool), `.github/dependabot.yml`
- Test: `src/security/csp.test.ts`; a build-output check that `dist/index.html` emits no inline `<script>`/handlers under `script-src 'self'`

**Approach:** Finalize CSP; **verify against the actual Vite production build** that no inline script/`unsafe-inline`/`unsafe-eval` is required (Octokit bundled from npm, not a CDN/esm.sh import) and React 19 hydration works under `script-src 'self'` — the test asserts real build output, not just meta presence. Confirm no third-party scripts on any route; all GitHub-sourced text **and `overrides.json` field values** are JSX-escaped (no `dangerouslySetInnerHTML`; if Markdown bodies are ever rendered, `react-markdown` + DOMPurify — else N/A). README covers: public-repo requirement (D4), `METRICS_FETCH_TOKEN` secret setup + scope/90-day expiry/rotation (D3), admin PAT scope + short expiry, **reporting-ready guidance**, the accepted client-side-token residual risk + GitHub App fast-follow (D8), and a **contributor-label privacy/correction note** (public, permanent in git history). Add `.github/dependabot.yml` (npm + github-actions). `PROVENANCE.md` is created in Unit 6, not here.

**Test scenarios:**
- CSP meta present with `connect-src https://api.github.com` and no `unsafe-inline`.
- `Happy path (docs)`: README covers secret setup, PAT scope/expiry, reporting-ready gate, privacy note.

**Verification:** CSP test passes; `npm audit` clean (or documented exceptions); README/SECURITY cover setup, reporting-ready, and privacy.

## System-Wide Impact

- **Interaction graph:** `classify` is shared by pipeline (compute) and UI (Admin/effective display) — a change there affects both; keep it pure and single-source (D7). `data.ts` is the single read seam; `github.ts` the single write seam.
- **Error propagation:** fetch failures/rate-limit → checkpoint + exit non-fatally (resumable), never a partial commit; app fetch failures → ErrorState, never a blank dashboard; admin write failures → explicit SaveStatus error, never silent.
- **State lifecycle risks:** resumable backfill (`state.json`) must not double-count on resume (upsert by `repo+number`); same-day snapshot overwrites; commit-only-on-change avoids churn; deleted items are not re-surfaced by `updatedAt` incremental — periodic reconciliation noted (origin §7).
- **API surface parity:** both `classify` copies and all data-file shapes must match `src/types.ts`; the manifest checksums must cover every committed derived file.
- **Integration coverage:** the refresh workflow (fetch→compute→commit) and the deploy workflow are proven only by `workflow_dispatch` dry runs, not unit tests — call this out.
- **Unchanged invariants:** the committed data-file shapes (TECH_SPEC §9) and classification precedence (§10) are contracts this plan implements, not changes; the two workflows' script/dir assumptions are honored, not altered (except adding the fetch-token env and pins).

## Risks & Dependencies

| Risk | Mitigation |
|------|------------|
| `GITHUB_TOKEN` 1,000/hr insufficient for backfill on an active repo | Fine-grained PAT secret `METRICS_FETCH_TOKEN` (5,000/hr) + resumable multi-run backfill + throttling/retry (D3, D5) |
| Write-capable token in the browser (compromised dependency can exfiltrate) | CSP `connect-src` to api.github.com, in-memory-only, single-repo short-expiry PAT, lockfile+audit; documented residual risk; GitHub App path deferred (D8) |
| Committed data/ not in Vite build → read path 404s on Pages | Serve derived JSON from `public/data/` (Vite build input); deploy triggers on it (D10) |
| Full recompute impossible from a bounded raw cache | Commit complete normalized raw history to git; drop bounded-window/Release complexity for v1 (D2) |
| Deleted/spam-removed items never re-surfaced → counts drift upward | Weekly full reconciliation run; PROVENANCE defines counts as "as of last reconciliation" (D2a) |
| Override commit sits until next cron (~24h) | `on: push` reclassify-only trigger on `overrides.json` + optional in-app "Refresh now" (D1) |
| "Byte-identical" determinism vs. provenance timestamps | Scope determinism to derived data files, exclude generatedAt/manifest timestamps (Unit 5) |
| Backfill still running → partial lifetime numbers shown as complete | `historyComplete:false` gates ALL lifetime widgets, not just cohorts (Units 5/9) |
| Fork-heuristic first-load numbers trusted before overrides | Active non-dismissible ReportingReadyBanner below coverage threshold (Units 3/9) |
| "Identical across viewers" broken by mid-window override commits | Point-in-time snapshots + surfaced commit SHA; guarantee scoped to one snapshot interval (D1) |
| Supply-chain: unpinned Actions / deps exfiltrate write tokens | Pin Actions by SHA + Dependabot (npm + github-actions) (Units 1/12) |
| Fork heuristic mislabels maintainers → inflated external numbers on first load | Classification-coverage indicator + documented reporting-ready gate before sharing (P1 #4, Units 3/12) |
| `firstContributionAt` wrong under truncated backfill | Suppress new-vs-returning until `backfillComplete` (D6, Units 4/5/9) |
| Recharts `ResponsiveContainer` collapses without a sized parent | Explicit container heights (Unit 9) |
| Scheduled cron best-effort + 60-day auto-disable | Offset cron minute; `workflow_dispatch` for on-demand; document the auto-disable behavior (Unit 6) |
| GraphQL nested-connection pagination limit (plugin outer-only) | Cap nested `first:`, detect overflow, follow-up query per node (D5, Unit 4) |

## Documentation / Operational Notes

- README: public-repo requirement, `METRICS_FETCH_TOKEN` secret, Pages source = GitHub Actions, first manual `workflow_dispatch`, admin PAT scope/expiry, reporting-ready gate, contributor-label privacy note.
- PROVENANCE.md: how figures are re-derived from committed data + manifest (Information Quality Act reproducibility).
- SECURITY.md: token threat model, accepted residual risk, GitHub App fast-follow.
- Operational: watch for cron auto-disable after 60 days of inactivity; verify the stale banner is the first-line signal of a failed refresh.

## Sources & References

- **Origin document:** `docs/brainstorms/oss-contributor-dashboard-requirements.md` (esp. §3 decisions, §4 metrics, §8 flagged decisions)
- **Spec:** `TECH_SPEC.md` §5–§12, §17; `README.md`
- **Pre-existing CI:** `deploy.yml`, `refresh-data.yml` (repo root — to be moved)
- Octokit: @octokit/graphql 9, plugin-paginate-graphql 6 (outer-only), plugin-throttling, plugin-retry; `author.__typename` bot signal; `isCrossRepository` fork signal
- GitHub rate limits (GITHUB_TOKEN 1,000/hr; PAT 5,000/hr; 304 free); Contents API (blob sha, 409 re-GET retry)
- Vite 8 / Pages deploy (configure-pages@v6, upload-pages-artifact@v5, deploy-pages@v5); HashRouter
- Recharts 3.9 (ResponsiveContainer height; accessibilityLayer)
- CHAOSS Issue Response Time (author exclusion), New Contributors; right-censoring/survivorship bias; Kalliamvakou "perils" (merge under-count); DCAT-US v3 checksum; FIPS 180-4 SHA-256; W3C PROV-O
