import { ArrowUpRight, BarChart3, CalendarDays, Target, Trophy } from "lucide-react";
import { eligibleSeasonalityStocks, type SeasonalityDashboardData } from "@/lib/seasonalityDashboard";
import type { SeasonalStatisticsRecord } from "@/lib/types";

const percent = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
const direction = (value: number) => value < 0 ? "negative" : value > 0 ? "positive" : "";

export default function SeasonalityDashboards({ rows, data, windowLabel, onSelect }: {
  rows: SeasonalStatisticsRecord[];
  data: SeasonalityDashboardData;
  windowLabel: string;
  onSelect: (row: SeasonalStatisticsRecord) => void;
}) {
  const stocks = eligibleSeasonalityStocks(rows);
  const monthLabel = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${data.currentMonth}-01T00:00:00Z`));
  const boards = [
    { title: "Highest win rate", description: "Share of historical windows with a gain", accent: "green", icon: Trophy, metric: (row: SeasonalStatisticsRecord) => row.historical_win_rate },
    { title: "Highest average return", description: "Mean return across historical windows", accent: "blue", icon: BarChart3, metric: (row: SeasonalStatisticsRecord) => row.avg_return },
    { title: "Highest median return", description: "Middle return across historical windows", accent: "violet", icon: Target, metric: (row: SeasonalStatisticsRecord) => row.median_return },
    { title: "Strongest month to date", description: `${monthLabel} return from the prior month’s last close`, accent: "amber", icon: CalendarDays, metric: (row: SeasonalStatisticsRecord) => data.movements[row.security_id]?.monthReturn },
  ];

  return <section className="seasonality-dashboards" aria-labelledby="seasonality-watchlist-title">
    <div className="seasonality-dashboards-heading">
      <div>
        <h2 id="seasonality-watchlist-title">Seasonal watchlists</h2>
        <p>{windowLabel} · {stocks.length} stocks with at least 3 historical observations</p>
      </div>
      <p>{data.startMonth
        ? "Window return starts at the first available close. The median gap is shown in percentage points."
        : "Median comparisons are available when the selected window is in progress."}</p>
    </div>
    {stocks.length === 0 ? <p className="panel panel-empty">No stocks match the applied filters with N ≥ 3.</p> :
      <div className="seasonality-dashboard-grid">{boards.map(({ title, description, accent, icon: Icon, metric }) => {
        const top = stocks.flatMap(row => {
          const value = metric(row);
          return value == null || !Number.isFinite(value) ? [] : [{ row, value }];
        }).sort((a, b) => b.value - a.value || b.row.observation_count - a.row.observation_count ||
          a.row.symbol.localeCompare(b.row.symbol)).slice(0, 10);
        const scale = accent === "green" ? 100 : Math.max(1, ...top.map(({ value }) => Math.abs(value)));

        return <section className={`panel seasonality-board seasonality-board-${accent}`} key={title}>
          <div className="seasonality-board-title">
            <Icon aria-hidden="true" size={19} />
            <div><h3>{title}</h3><p>{description}</p></div>
            {top.length > 0 && <span>Top {top.length}</span>}
          </div>
          {top.length === 0 ? <p className="panel-empty">No returns available for this ranking.</p> :
            <ol>{top.map(({ row, value }, index) => {
              const movement = data.movements[row.security_id];
              const monthReturn = movement?.monthReturn ?? null;
              const seasonReturn = movement?.seasonReturn ?? null;
              const gap = seasonReturn === null ? null : seasonReturn - row.median_return;
              return <li key={row.security_id}>
                <button type="button" className="seasonality-rank" onClick={() => onSelect(row)}>
                  <span className="seasonality-rank-number" aria-hidden="true">{index + 1}</span>
                  <span className="seasonality-rank-stock">
                    <strong>{row.symbol}</strong>
                    <small title={row.company_name}>N {row.observation_count} · {row.company_name}</small>
                  </span>
                  <span className="seasonality-rank-metric">
                    <strong className={value < 0 ? "negative" : undefined}>{accent === "green" ? `${value.toFixed(1)}%` : percent(value)}</strong>
                    <span className="seasonality-rank-track" aria-hidden="true"><span style={{ width: `${Math.abs(value) / scale * 100}%` }} /></span>
                  </span>
                  <ArrowUpRight aria-hidden="true" size={14} />
                  <span className="seasonality-rank-context">
                    {accent !== "amber" && <span><abbr title="Month to date">MTD</abbr> <b className={monthReturn === null ? "" : direction(monthReturn)}>{monthReturn === null ? "—" : percent(monthReturn)}</b></span>}
                    {data.startMonth && <span>Window <b className={seasonReturn === null ? "" : direction(seasonReturn)}>{seasonReturn === null ? "—" : percent(seasonReturn)}</b></span>}
                    <span>Median <b>{percent(row.median_return)}</b></span>
                    {gap !== null && <span className={direction(gap)}>{Math.abs(gap).toFixed(1)} pp {gap === 0 ? "from median" : gap > 0 ? "above median" : "below median"}</span>}
                    {movement && <time dateTime={movement.closeDate}>{movement.closeDate}</time>}
                  </span>
                </button>
              </li>;
            })}</ol>}
        </section>;
      })}</div>}
  </section>;
}
