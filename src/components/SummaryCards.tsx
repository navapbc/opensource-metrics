import type { CurrentSummary } from "../types.ts";

interface Card {
  label: string;
  value: number | string;
  hint?: string;
}

/** Operational headline cards: open PRs, stale, oldest age, awaiting response. */
export function SummaryCards({ summary }: { summary: CurrentSummary }) {
  const cards: Card[] = [
    { label: "Open external PRs", value: summary.openExternalPRCount },
    { label: "Stale PRs", value: summary.stalePRCount, hint: "past the staleness threshold" },
    {
      label: "Oldest open PR",
      value:
        summary.oldestOpenPRAgeDays === null
          ? "—"
          : `${summary.oldestOpenPRAgeDays}d`,
    },
    {
      label: "Awaiting first response",
      value: summary.awaitingFirstResponseCount,
      hint: "no maintainer reply yet",
    },
    { label: "Open external issues", value: summary.openExternalIssueCount },
  ];

  return (
    <ul className="summary-cards" aria-label="Operational summary">
      {cards.map((c) => (
        <li key={c.label} className="summary-card">
          <span className="summary-card__value">{c.value}</span>
          <span className="summary-card__label">{c.label}</span>
          {c.hint && <span className="summary-card__hint">{c.hint}</span>}
        </li>
      ))}
    </ul>
  );
}
