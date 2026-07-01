import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TimeseriesMonth } from "../../types.ts";
import { ChartDataTable } from "../ChartDataTable.tsx";

const CHART_HEIGHT = 300; // ResponsiveContainer needs a determinate height

/** Contributions over time: external PRs opened/merged and issues opened per month. */
export function TrendChart({ monthly }: { monthly: TimeseriesMonth[] }) {
  return (
    <figure className="chart" role="group" aria-label="Contributions over time">
      <figcaption>Contributions over time</figcaption>
      <div style={{ width: "100%", height: CHART_HEIGHT }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={monthly} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="month" />
            <YAxis allowDecimals={false} />
            <Tooltip />
            <Legend />
            <Line type="monotone" dataKey="externalPRsOpened" name="PRs opened" stroke="#0969da" />
            <Line type="monotone" dataKey="externalPRsMerged" name="PRs merged" stroke="#1a7f37" />
            <Line
              type="monotone"
              dataKey="externalIssuesOpened"
              name="Issues opened"
              stroke="#bc4c00"
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ChartDataTable
        caption="Contributions over time"
        columns={["Month", "PRs opened", "PRs merged", "Issues opened"]}
        rows={monthly.map((m) => [
          m.month,
          m.externalPRsOpened,
          m.externalPRsMerged,
          m.externalIssuesOpened,
        ])}
      />
    </figure>
  );
}
