import type { ResponsivenessStats } from "../types.ts";
import { formatHours, formatPercent } from "../lib/format.ts";

/**
 * Co-presents responsiveness figures at equal visual weight so the median is
 * NEVER shown alone (R8): median TTFR with its p15–p85 range and N, the median
 * time-to-merge, and the % never-answered with its N. Never-answered PRs are
 * right-censored, so we surface the ratio, its denominator, and the timing
 * separately — never a single mean.
 */
export function ResponsivenessBlock({ stats }: { stats: ResponsivenessStats }) {
  const noData = stats.respondedCount === 0 && stats.eligibleForNeverAnswered === 0;

  return (
    <section className="responsiveness" aria-label="Responsiveness">
      <h2>Responsiveness to external contributors</h2>
      {noData ? (
        <p className="empty-note">No external PR activity to measure yet.</p>
      ) : (
        <dl className="responsiveness__grid">
          <div className="responsiveness__figure">
            <dt>Time to first response (median)</dt>
            <dd>{formatHours(stats.medianHours)}</dd>
            <p className="responsiveness__detail">
              p15–p85: {formatHours(stats.p15Hours)} – {formatHours(stats.p85Hours)} · over{" "}
              {stats.respondedCount} responded PR{stats.respondedCount === 1 ? "" : "s"}
            </p>
          </div>

          <div className="responsiveness__figure">
            <dt>Time to merge (median)</dt>
            <dd>{formatHours(stats.medianTimeToMergeHours)}</dd>
            <p className="responsiveness__detail">merged external PRs</p>
          </div>

          <div className="responsiveness__figure">
            <dt>Never answered</dt>
            <dd>{formatPercent(stats.neverAnsweredRatio)}</dd>
            <p className="responsiveness__detail">
              {stats.neverAnsweredCount} of {stats.eligibleForNeverAnswered} PRs past the
              grace window · excludes brand-new PRs
            </p>
          </div>
        </dl>
      )}
    </section>
  );
}
