/**
 * Shown when the initial backfill hasn't completed (historyComplete === false).
 * Gates ALL lifetime/cumulative widgets — unique counts, leaderboard, and
 * contributions-over-time — not just new-vs-returning (plan D6), because
 * partial history would make those numbers look complete when they aren't.
 */
export function HistoryIncompleteBanner() {
  return (
    <div className="history-banner" role="status">
      <span className="history-banner__icon" aria-hidden="true">
        ⏳
      </span>
      <p>
        <strong>Historical backfill in progress.</strong> Lifetime figures
        (contributions over time, unique contributors, and the leaderboard) are
        hidden until the full history has been fetched, so partial data isn’t
        mistaken for the complete picture. Responsiveness metrics below reflect
        the data collected so far.
      </p>
    </div>
  );
}
