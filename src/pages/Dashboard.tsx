// Operational + Reporting views. Unit 7 provides the resource-state plumbing;
// Units 8 (operational widgets) and 9 (reporting charts) fill the "ok" views.

import type { Resource } from "../hooks/useResource.ts";
import { useResource } from "../hooks/useResource.ts";
import { loadTimeseries } from "../lib/data.ts";
import { Loading } from "../components/states/Loading.tsx";
import { EmptyState } from "../components/states/EmptyState.tsx";
import { ErrorState } from "../components/states/ErrorState.tsx";
import { SummaryCards } from "../components/SummaryCards.tsx";
import { QueueTable } from "../components/QueueTable.tsx";
import type { Current } from "../types.ts";

export function Operational({ resource }: { resource: Resource<Current> }) {
  if (resource.status === "loading") return <Loading label="Loading operational data…" />;
  if (resource.status === "empty") return <EmptyState />;
  if (resource.status === "error") return <ErrorState error={resource.error} />;

  const { summary, openExternalPRs, openExternalIssues } = resource.data;

  return (
    <section aria-label="Operational view" className="operational">
      <h1>Operational</h1>
      <p className="section-lede">What community work is open now, and what’s waiting on us.</p>

      <SummaryCards summary={summary} />

      <QueueTable
        items={openExternalPRs}
        caption="Open external pull requests"
        emptyMessage="No open external PRs right now."
      />
      <QueueTable
        items={openExternalIssues}
        caption="Open external issues"
        emptyMessage="No open external issues right now."
      />
    </section>
  );
}

export function Reporting() {
  const resource = useResource(loadTimeseries);
  if (resource.status === "loading") return <Loading label="Loading reporting data…" />;
  if (resource.status === "empty") return <EmptyState />;
  if (resource.status === "error") return <ErrorState error={resource.error} />;

  // Unit 9 replaces this with charts, cohorts, leaderboard, responsiveness.
  return (
    <section aria-label="Reporting view">
      <h1>Reporting</h1>
      <p>{resource.data.monthly.length} months of history.</p>
    </section>
  );
}
