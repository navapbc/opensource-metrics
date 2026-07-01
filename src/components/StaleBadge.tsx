/** Badge marking an open item past the staleness threshold (text, not color alone). */
export function StaleBadge() {
  return (
    <span className="badge badge--stale" title="Older than the staleness threshold">
      Stale
    </span>
  );
}
