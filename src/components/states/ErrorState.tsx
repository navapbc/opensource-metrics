/** Distinct error banner — separate from the empty (no-data-yet) state. */
export function ErrorState({ error }: { error: Error }) {
  return (
    <div className="state state--error" role="alert">
      <h2>Couldn’t load the dashboard data</h2>
      <p>
        Something went wrong reading the committed data files. This is different
        from “no data yet” — a file exists but could not be read.
      </p>
      <pre className="state__detail">{error.message}</pre>
      <p>Try reloading. If it persists, check the latest data commit.</p>
    </div>
  );
}
