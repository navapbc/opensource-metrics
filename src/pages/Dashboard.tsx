// Operational + Reporting views. Unit 7 provides the resource-state plumbing;
// Units 8 (operational widgets) and 9 (reporting charts) fill the "ok" views.

import type { Resource } from "../hooks/useResource.ts";
import { useResource } from "../hooks/useResource.ts";
import { loadContributors, loadTimeseries } from "../lib/data.ts";
import { classificationCoverage } from "../lib/classify.ts";
import { appConfig } from "../lib/appConfig.ts";
import { Loading } from "../components/states/Loading.tsx";
import { EmptyState } from "../components/states/EmptyState.tsx";
import { ErrorState } from "../components/states/ErrorState.tsx";
import { SummaryCards } from "../components/SummaryCards.tsx";
import { QueueTable } from "../components/QueueTable.tsx";
import { TrendChart } from "../components/charts/TrendChart.tsx";
import { ContributorsChart } from "../components/charts/ContributorsChart.tsx";
import { Leaderboard } from "../components/Leaderboard.tsx";
import { ResponsivenessBlock } from "../components/ResponsivenessBlock.tsx";
import { ReportingReadyBanner } from "../components/ReportingReadyBanner.tsx";
import { HistoryIncompleteBanner } from "../components/HistoryIncompleteBanner.tsx";
import type { Contributor, Current, Timeseries } from "../types.ts";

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
  const tsRes = useResource(loadTimeseries);
  const contribRes = useResource(loadContributors);

  if (tsRes.status === "loading" || contribRes.status === "loading") {
    return <Loading label="Loading reporting data…" />;
  }
  if (tsRes.status === "empty" || contribRes.status === "empty") return <EmptyState />;
  if (tsRes.status === "error") return <ErrorState error={tsRes.error} />;
  if (contribRes.status === "error") return <ErrorState error={contribRes.error} />;

  return (
    <ReportingView timeseries={tsRes.data} contributors={contribRes.data} />
  );
}

function ReportingView({
  timeseries,
  contributors,
}: {
  timeseries: Timeseries;
  contributors: Contributor[];
}) {
  const coverage = classificationCoverage(contributors);

  return (
    <section aria-label="Reporting view" className="reporting">
      <h1>Reporting</h1>
      <p className="section-lede">How community contribution has grown over the project’s life.</p>

      {/* Active gate co-located with the external-split figures. */}
      <ReportingReadyBanner
        coverage={coverage}
        threshold={appConfig.reportingReadyCoverageThreshold}
      />

      {timeseries.historyComplete ? (
        <>
          <TrendChart monthly={timeseries.monthly} />
          <ContributorsChart monthly={timeseries.monthly} />
          <Leaderboard leaders={timeseries.leaderboard} />
        </>
      ) : (
        <HistoryIncompleteBanner />
      )}

      {/* Responsiveness is co-presented regardless of backfill state. */}
      <ResponsivenessBlock stats={timeseries.responsiveness} />
    </section>
  );
}
