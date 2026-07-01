import { timeAgo } from "../lib/format.ts";

const DEFAULT_STALE_HOURS = 36; // refresh is daily; >1.5 days signals a failure

/**
 * Warns when the committed data is older than the threshold — the first-line
 * signal of a failed scheduled refresh. Uses an ARIA live region and a warning
 * icon (not color alone) for accessibility.
 */
export function StaleBanner({
  generatedAt,
  now,
  thresholdHours = DEFAULT_STALE_HOURS,
}: {
  generatedAt: string;
  now: number;
  thresholdHours?: number;
}) {
  const ageHours = (now - new Date(generatedAt).getTime()) / (60 * 60 * 1000);
  if (ageHours <= thresholdHours) return null;

  return (
    <div className="stale-banner" role="status" aria-live="polite">
      <span className="stale-banner__icon" aria-hidden="true">
        ⚠
      </span>
      <span>
        <strong>Data may be stale.</strong> Last refreshed{" "}
        {timeAgo(generatedAt, now)}. The scheduled refresh may have failed —
        check the Refresh data workflow.
      </span>
    </div>
  );
}
