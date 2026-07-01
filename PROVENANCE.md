# Data provenance & reproducibility

This dashboard is built for client reporting where numbers must be **defensible,
auditable, and reproducible** (consistent with the Information Quality Act's
reproducibility expectations). This document explains how every figure can be
re-derived and verified from what is committed to this repository.

## What is committed

| Path | Role |
| --- | --- |
| `data/raw/prs.json`, `data/raw/issues.json` | Complete normalized raw history fetched from the GitHub GraphQL API (sorted-key, deterministic JSON). The source of truth for re-derivation. |
| `data/raw/state.json` | Fetch checkpoint: end cursors, `updatedAt` watermark, and `backfillComplete`. |
| `public/data/current.json` | Operational snapshot (open external PR/issue queues + summary). |
| `public/data/contributors.json` | All known contributors + classification. |
| `public/data/timeseries.json` | Monthly trends, responsiveness, leaderboard. |
| `public/data/snapshots/YYYY-MM-DD.json` | Dated point-in-time bundle (append-only, same-day overwrite). |
| `public/data/manifest.json` | Per-file **SHA-256** (FIPS 180-4) + provenance metadata. |
| `overrides.json` | Admin internal/external classifications (source of truth). |

The **git history is the persistence layer and audit trail** — every refresh is
a commit by `github-actions[bot]`, and every reported figure corresponds to a
specific commit SHA (surfaced in the dashboard header).

## How to reproduce the figures

1. Check out the commit whose numbers you want to verify (the dashboard header
   shows the snapshot commit SHA).
2. Verify file integrity against the manifest:
   ```
   # each entry in public/data/manifest.json .files maps a repo-relative path
   # to its SHA-256; recompute and compare:
   shasum -a 256 data/raw/prs.json
   ```
3. Re-derive the metrics from the committed raw history without any network
   call:
   ```
   npm ci
   npm run reclassify   # recomputes public/data/* from data/raw/* + overrides.json
   ```
   The **derived data files are deterministic** (canonical sorted-key JSON):
   given identical `data/raw/*` and `overrides.json`, `current.json`,
   `contributors.json`, and `timeseries.json` are byte-identical. The only
   time-varying fields, excluded from that guarantee, are `generatedAt` and the
   manifest's fetch timestamp / tool versions.

## Metric semantics (defensibility)

- **Internal vs. external** follows a fixed precedence: manual override → PR
  fork heuristic → issues with no override are hidden. Bots are excluded.
- **Time-to-first-response** is the median (with p15/p85) over **responded**
  external PRs only, measured from PR open to the first non-author, non-bot
  review or comment. The author's own comments and bot comments are excluded.
- **% never-answered** is reported **separately**, with its N, and **excludes
  PRs younger than the grace window** (`responseGraceDays`) so brand-new
  unanswered PRs don't bias the figure. Medians/percentiles are reported, never
  a bare mean — never-answered PRs are right-censored.
- **Merged** is separated from **closed-without-merge**; self-merges are flagged.
- All calendar bucketing is **UTC**.
- **New vs. returning** contributors are PR-based and are **suppressed until the
  initial backfill completes** (`historyComplete`), along with all other
  lifetime/cumulative widgets.

## Count semantics: "as of last reconciliation" (D2a)

Daily refreshes are **incremental** (they fetch items changed since the
watermark). Incremental fetches never re-surface items that were **deleted or
spam-removed upstream**, so raw counts could drift upward over time. To correct
this, a **weekly full reconciliation** rebuilds the raw history from scratch.

Between reconciliations, contribution counts are best understood as
**"contributions observed as of the last full reconciliation"** — the
`manifest.json` records the fetch timestamp and `backfillComplete` state for the
committed snapshot.

## Privacy note

Contributor classifications (internal/external, keyed by GitHub login) are
committed to a public repository and therefore **permanent in git history**. See
the README security/privacy section for the consent and correction path.
