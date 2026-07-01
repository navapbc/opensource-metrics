/** Skeleton placeholder shown while data loads. */
export function Loading({ label = "Loading data…" }: { label?: string }) {
  return (
    <div className="state state--loading" aria-busy="true" aria-live="polite">
      <div className="skeleton skeleton--bar" />
      <div className="skeleton skeleton--bar" />
      <div className="skeleton skeleton--block" />
      <span className="visually-hidden">{label}</span>
    </div>
  );
}
