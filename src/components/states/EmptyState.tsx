/**
 * First-run state: no data files exist yet. Points the admin at the Refresh
 * workflow rather than showing a blank screen or an error.
 */
export function EmptyState() {
  return (
    <div className="state state--empty">
      <h2>No data yet</h2>
      <p>
        The pipeline hasn’t committed any metrics for this repository yet. Run
        the data refresh to populate the dashboard:
      </p>
      <ol>
        <li>
          Open the repository’s <strong>Actions</strong> tab.
        </li>
        <li>
          Select the <strong>Refresh data</strong> workflow and choose{" "}
          <strong>Run workflow</strong> (mode: <code>fetch</code>).
        </li>
        <li>
          When it finishes, it commits <code>public/data/*.json</code> and the
          dashboard redeploys with fresh data.
        </li>
      </ol>
    </div>
  );
}
