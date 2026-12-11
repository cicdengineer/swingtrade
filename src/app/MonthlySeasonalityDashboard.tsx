import { Fragment, useState } from "react";
import { monthlySeasonalityMinimum, seasonalityMonths, type MonthlySeasonalityStock } from "@/lib/monthlySeasonality";

const percent = (value: number) => `+${value.toFixed(2)}%`;

export default function MonthlySeasonalityDashboard({ months, currentMonth }: {
  months: MonthlySeasonalityStock[][];
  currentMonth: number;
}) {
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [expandedStock, setExpandedStock] = useState<string | null>(null);
  const rows = months[selectedMonth];
  const label = seasonalityMonths[selectedMonth];

  return <section className="panel seasonality-monthly" id="monthly-seasonality" aria-labelledby="monthly-seasonality-title">
    <div className="panel-head">
      <div>
        <h2 id="monthly-seasonality-title">Monthly watchlists</h2>
        <p>Stocks that gained in every observed {label}. At least {monthlySeasonalityMinimum} completed observations required.</p>
        <small>Returns compare consecutive month-end closes. Select a stock to see its returns by year.</small>
      </div>
    </div>
    <div className="seasonality-month-picker" role="group" aria-label="Watchlist month">
      {seasonalityMonths.map((month, index) => <button key={month} type="button" aria-pressed={selectedMonth === index}
        onClick={() => { setSelectedMonth(index); setExpandedStock(null); }}>
        <span>{month}</span><strong>{months[index].length}</strong>
      </button>)}
    </div>
    <div className="seasonality-month-results" aria-live="polite">
      <h3>{label} · {rows.length} qualifying {rows.length === 1 ? "stock" : "stocks"}</h3>
    </div>
    {rows.length === 0 ? <p className="panel-empty">No stocks in the applied filters have a 100% historical win rate for {label}.</p> :
      <div className="table-wrap">
        <table aria-label={`${label} stocks with a 100% historical win rate`}>
          <thead><tr><th scope="col">Stock</th><th scope="col">Win rate</th><th scope="col">Wins / N</th>
            <th scope="col">Median</th><th scope="col">Average</th><th scope="col">Smallest gain</th></tr></thead>
          <tbody>{rows.map(row => {
            const expanded = expandedStock === row.securityId;
            const detailId = `monthly-returns-${row.securityId}`;
            return <Fragment key={row.securityId}>
              <tr>
                <td><button type="button" className="seasonality-month-stock" aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined} onClick={() => setExpandedStock(expanded ? null : row.securityId)}>
                  <strong>{row.symbol} <span aria-hidden="true">{expanded ? "▴" : "▾"}</span></strong><small>{row.company}</small>
                </button></td>
                <td className="positive">100%</td><td>{row.observations.length} / {row.observations.length}</td>
                <td className="positive">{percent(row.median)}</td><td>{percent(row.average)}</td><td>{percent(row.minimum)}</td>
              </tr>
              {expanded && <tr id={detailId}><td colSpan={6}>
                <ul className="seasonality-month-history" aria-label={`${row.symbol} ${label} returns by year`}>
                  {row.observations.map(item => <li key={item.year}><span>{item.year}</span><strong className="positive">{percent(item.returnPct)}</strong></li>)}
                </ul>
              </td></tr>}
            </Fragment>;
          })}</tbody>
        </table>
      </div>}
  </section>;
}
