import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TimeseriesMonth } from "../../types.ts";
import { ChartDataTable } from "../ChartDataTable.tsx";

const CHART_HEIGHT = 300;

/** Monthly unique external contributors, split new vs returning (PR-based). */
export function ContributorsChart({ monthly }: { monthly: TimeseriesMonth[] }) {
  return (
    <figure className="chart" role="group" aria-label="External contributors per month">
      <figcaption>Code contributors (PR-based), new vs returning</figcaption>
      <div style={{ width: "100%", height: CHART_HEIGHT }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={monthly} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="month" />
            <YAxis allowDecimals={false} />
            <Tooltip />
            <Legend />
            <Bar dataKey="newExternalContributors" name="New" stackId="c" fill="#0969da" />
            <Bar
              dataKey="returningExternalContributors"
              name="Returning"
              stackId="c"
              fill="#8250df"
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="chart__caveat">
        Counts code contributors (PR-based) only — it does not represent people
        who engage solely through issues.
      </p>
      <ChartDataTable
        caption="External contributors per month"
        columns={["Month", "Unique", "New", "Returning"]}
        rows={monthly.map((m) => [
          m.month,
          m.uniqueExternalContributors,
          m.newExternalContributors,
          m.returningExternalContributors,
        ])}
      />
    </figure>
  );
}
