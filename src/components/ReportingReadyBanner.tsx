import { formatPercent } from "../lib/format.ts";

/**
 * Active reporting-ready gate (P1 #4), not a passive indicator. When
 * classification coverage is below the threshold, a prominent, NON-dismissible
 * banner is rendered beside the external-split figures so any screenshot
 * carries the caveat. Returns null (no banner) once coverage clears the bar.
 * The Operational tab is intentionally left unblocked.
 */
export function ReportingReadyBanner({
  coverage,
  threshold,
}: {
  coverage: number;
  threshold: number;
}) {
  if (coverage >= threshold) return null;
  const unverified = formatPercent(1 - coverage);

  return (
    <div className="reporting-banner" role="alert">
      <span className="reporting-banner__icon" aria-hidden="true">
        ⚠
      </span>
      <p>
        <strong>Not yet reporting-ready.</strong> Contributor classifications
        are <strong>{unverified} unverified</strong> — external contribution
        figures may be overstated by the fork heuristic. Review and confirm
        classifications in <strong>Admin</strong> before sharing this report.
      </p>
    </div>
  );
}
