import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { monthlySeasonalityMinimum, seasonalityMonths, type MonthlySeasonalityStock } from "@/lib/monthlySeasonality";

const percent = (value: number) => `+${value.toFixed(2)}%`;
const pageSize = 12;

export default function MonthlySeasonalityDashboard({ months, currentMonth }: {
  months: MonthlySeasonalityStock[][];
  currentMonth: number;
}) {
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [page, setPage] = useState(0);
  const [expandedStock, setExpandedStock] = useState<string | null>(null);
  const rows = months[selectedMonth];
  const label = seasonalityMonths[selectedMonth];
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, totalPages - 1);
  const start = currentPage * pageSize;
  const visible = rows.slice(start, start + pageSize);
  const maxMedian = Math.max(1, ...rows.map(row => row.median));

  function selectPage(nextPage: number) {
    setPage(nextPage);
    setExpandedStock(null);
  }

  return <section className="panel seasonality-monthly" id="monthly-seasonality" aria-labelledby="monthly-seasonality-title">
    <div className="seasonality-month-select">
      <h2 id="monthly-seasonality-title">Monthly watchlists</h2>
      <div className="seasonality-month-picker" role="group" aria-label="Watchlist month">
        {seasonalityMonths.map((month, index) => <button key={month} type="button" aria-pressed={selectedMonth === index}
          aria-label={`${month}, ${months[index].length} qualifying stocks`}
          onClick={() => { setSelectedMonth(index); selectPage(0); }}>
          <span>{month.slice(0, 3)}</span><strong>{months[index].length}</strong>
        </button>)}
      </div>
    </div>

    <div className="seasonality-month-sheet">
      <div className="seasonality-month-banner">
        <div>
          <p>JOBPOTHE / SEASONALITY</p>
          <h3>{label} watchlist</h3>
        </div>
        <div className="seasonality-month-summary">
          {rows.length > 0 && <div><strong>100%</strong><span>Historical win rate</span></div>}
          <div><strong>{rows.length}</strong><span>Qualifying stocks</span></div>
        </div>
      </div>
      <div className="seasonality-month-caption">
        <span>Completed months · N ≥ {monthlySeasonalityMinimum} · Month-end close to close</span>
        <span aria-live="polite">{visible.length > 0 ? `Showing ${start + 1}–${start + visible.length} of ${rows.length}` : "No qualifying stocks"}</span>
      </div>
      {visible.length > 0 && <ul className="seasonality-month-grid" aria-label={`${label} qualifying stocks`}>
        {visible.map(row => {
          const expanded = expandedStock === row.securityId;
          const detailId = `monthly-returns-${row.securityId}`;
          const wins = row.observations.length;
          return <li key={row.securityId} className="seasonality-month-card">
            <button type="button" className="seasonality-month-stock" aria-expanded={expanded}
              aria-controls={expanded ? detailId : undefined} onClick={() => setExpandedStock(expanded ? null : row.securityId)}>
              <span className="seasonality-month-name"><strong>{row.symbol}</strong><small>{row.company}</small></span>
              <span className="seasonality-month-median"><strong>{percent(row.median)}</strong><small>Median return</small></span>
              <ChevronDown className="seasonality-month-chevron" aria-hidden="true" size={16} />
              <span className="seasonality-month-sample"><b>{wins}/{wins} wins</b><span>Low {percent(row.minimum)}</span></span>
              <span className="seasonality-month-bar" aria-hidden="true"><span style={{ width: `${row.median / maxMedian * 100}%` }} /></span>
            </button>
            {expanded && <div id={detailId} className="seasonality-month-detail">
              <p>Average return <strong>{percent(row.average)}</strong></p>
              <ul className="seasonality-month-history" aria-label={`${row.symbol} ${label} returns by year`}>
                {row.observations.map(item => <li key={item.year}><span>{item.year}</span><strong className="positive">{percent(item.returnPct)}</strong></li>)}
              </ul>
            </div>}
          </li>;
        })}
      </ul>}
    </div>
    {totalPages > 1 && <div className="seasonality-month-pagination">
      <button type="button" className="secondary compact" disabled={currentPage === 0}
        onClick={() => selectPage(currentPage - 1)}><ChevronLeft size={15} /> Previous</button>
      <span>Page {currentPage + 1} of {totalPages}</span>
      <button type="button" className="secondary compact" disabled={currentPage + 1 === totalPages}
        onClick={() => selectPage(currentPage + 1)}>Next <ChevronRight size={15} /></button>
    </div>}
  </section>;
}
