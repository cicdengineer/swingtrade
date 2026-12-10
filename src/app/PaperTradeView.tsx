"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { EARLY_VOLUME_EXIT_TIME, isAutomatedPaperTrade, paperExitTrigger, paperPnl, paperSide, paperTarget, type PaperStrategy, type PaperTrade } from "@/lib/paperTrade";

const money = (value: number) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 2,
}).format(value);
const marketTime = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
});

async function requestLedger(strategy: PaperStrategy, method = "GET", body?: object) {
  const response = await fetch(`/api/paper-trade?strategy=${strategy}`, {
    method, cache: "no-store",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Paper Trade is unavailable.");
  return result as { trades: PaperTrade[] };
}

type Quote = { securityId: string; ltp: number; lastTradeTime?: number; receivedAt: number };
const quoteTime = (quote: Quote) => quote.lastTradeTime ? quote.lastTradeTime * 1000 : quote.receivedAt;

export default function PaperTradeView({ chart, strategy = "stoch98" }: {
  strategy?: PaperStrategy;
  chart: (points: { date: string; cumulative: number }[]) => ReactNode;
}) {
  const early = strategy === "early-volume";
  const [trades, setTrades] = useState<PaperTrade[] | null>(null);
  const ledgerRevision = useRef(0);
  const [ledgerError, setLedgerError] = useState("");
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [status, setStatus] = useState("Connecting to Dhan");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [exitPrice, setExitPrice] = useState("");
  const [saving, setSaving] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const revision = ledgerRevision.current;
      try {
        const result = await requestLedger(strategy);
        if (active && revision === ledgerRevision.current) {
          setTrades(result.trades);
          setLedgerError("");
        }
      } catch (error) {
        if (active) setLedgerError((error as Error).message);
      } finally {
        if (active) timer = setTimeout(refresh, 5_000);
      }
    }
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [strategy]);

  const open = trades?.filter(trade => trade.closedAt === null) ?? [];
  const closed = trades?.filter(trade => trade.closedAt !== null)
    .sort((a, b) => b.closedAt!.localeCompare(a.closedAt!)) ?? [];
  const ids = [...new Set(open.map(trade => trade.securityId))].sort().join(",");
  useEffect(() => {
    if (!ids) return;
    const source = new EventSource(`/api/portfolio/live?ids=${encodeURIComponent(ids)}`);
    const update = (ticks: Quote[]) => setQuotes(previous => {
      const next = { ...previous };
      for (const tick of ticks) {
        const old = next[tick.securityId];
        if (!old || quoteTime(tick) >= quoteTime(old)) next[tick.securityId] = tick;
      }
      return next;
    });
    source.addEventListener("snapshot", event => update(JSON.parse(event.data)));
    source.addEventListener("tick", event => update([JSON.parse(event.data)]));
    source.addEventListener("status", event => setStatus(JSON.parse(event.data).message));
    source.onerror = () => setStatus("Dhan feed reconnecting");
    return () => source.close();
  }, [ids]);

  function mark(trade: PaperTrade) {
    const quote = quotes[trade.securityId];
    return quote && quoteTime(quote) >= Date.parse(trade.openedAt) ? quote : undefined;
  }

  async function close(id: string) {
    setSaving(true);
    setError("");
    try {
      const result = await requestLedger(strategy, "PATCH", { id, exitPrice: Number(exitPrice) });
      ledgerRevision.current++;
      setTrades(result.trades);
      setEditing(null);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const chartDays = new Map<string, number>();
  const marketDate = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Kolkata" });
  let realized = 0;
  let wins = 0;
  let losses = 0;
  for (const trade of [...closed].reverse()) {
    const pnl = paperPnl(trade, trade.exitPrice!);
    realized += pnl;
    wins += Number(pnl > 0);
    losses += Number(pnl < 0);
    chartDays.set(marketDate.format(new Date(trade.closedAt!)), realized);
  }
  const points = [...chartDays].map(([date, cumulative]) => ({ date, cumulative }));
  if (points.length) points.unshift({ date: points[0].date, cumulative: 0 });
  const unquoted = open.filter(trade => !mark(trade)).length;
  const unrealized = open.reduce((total, trade) => total + paperPnl(trade, mark(trade)?.ltp ?? trade.entry), 0);
  const today = marketDate.format(new Date());
  const dailyRealized = closed.filter(trade => marketDate.format(new Date(trade.closedAt!)) === today)
    .reduce((total, trade) => total + paperPnl(trade, trade.exitPrice!), 0);
  const invested = open.reduce((total, trade) => total + trade.entry * trade.quantity, 0);
  const risk = open.reduce((total, trade) => total + Math.abs(trade.entry - trade.stop) * trade.quantity, 0);
  const kpis = [
    ...(early ? [
      ["Daily MTM", money(dailyRealized + unrealized), unquoted ? `${unquoted} awaiting quotes` : "Today’s realized plus open P&L"],
      ["Total invested", money(invested), "Open positions at entry value"],
      ["Outstanding risk", money(risk), "Entry-to-stop risk on open positions"],
    ] : []),
    ["Overall P&L", money(realized + unrealized), unquoted ? `${unquoted} awaiting quotes` : ""],
    ["Open P&L", money(unrealized), `${open.length} position(s)`],
    ["Realized P&L", money(realized), `${closed.length} closed`],
    ["Win rate", closed.length ? `${(100 * wins / closed.length).toFixed(1)}%` : "—", `${wins} wins · ${losses} losses`],
  ];

  return <section className="portfolio-page">
    <div className="data-toolbar"><div><h2>{early ? "Early Vol simulation portfolio" : "Simulation portfolio"}</h2>
      <small>{early
        ? "All watchlists · Early Vol entries 9:15–9:45 IST · Long day-low / short day-high stop · 5R target or 3:15 IST exit · 20% per entry · 5 open positions"
        : "Stoch98 watch above 98 · Auto entry at 100 · Day-low stop or 5R exit · Up to 20% of capital per entry · Up to 5 open positions · Quote times in IST"}</small>
    </div>{ids && <small role="status">{status}</small>}</div>
    {(error || ledgerError) && <div className="error" role="alert">{error || ledgerError}</div>}
    {!trades && !error && <p role="status">Loading paper trades…</p>}
    {trades && <>
      <div className="dashboard-kpi-grid">{kpis.map(([label, value, detail]) =>
        <div className="dashboard-kpi" key={label}><span>{label}</span><b>{value}</b>{detail && <small>{detail}</small>}</div>
      )}</div>
      <section className="panel dashboard-panel"><div className="panel-head"><h2>Cumulative realized P&amp;L</h2></div>
        {points.length ? chart(points) : <p className="panel-empty">The chart starts after the first paper trade closes.</p>}
      </section>
      <section className="panel"><div className="panel-head"><h2>Open positions</h2></div>
        {open.length ? <div className="table-wrap"><table>
          <thead><tr><th>Stock</th>{early && <th>Side</th>}<th>Qty</th><th>Entry</th><th>{early ? "Stop loss" : "Daily-low SL"}</th><th>5R target</th><th>Invested</th><th>Initial risk</th><th>Last quote</th><th>Open P&amp;L</th><th>Exit</th></tr></thead>
          <tbody>{open.map(trade => {
            const automated = isAutomatedPaperTrade(trade.id);
            const quote = mark(trade);
            const pnl = quote ? paperPnl(trade, quote.ltp) : undefined;
            return <tr key={trade.id}>
              <td><b>{trade.symbol}</b><small className="sample-warning">{marketTime.format(new Date(trade.openedAt))}</small></td>{early && <td>{paperSide(trade)}</td>}
              <td>{trade.quantity.toLocaleString("en-IN")}</td><td>{money(trade.entry)}</td><td>{money(trade.stop)}</td>
              <td>{automated ? money(paperTarget(trade)) : "—"}</td>
              <td>{money(trade.entry * trade.quantity)}</td><td>{money(Math.abs(trade.entry - trade.stop) * trade.quantity)}</td>
              <td>{quote ? <>{money(quote.ltp)}<small className="sample-warning">{marketTime.format(quoteTime(quote))}</small></> : "Awaiting quote"}
                {quote && paperExitTrigger(trade, quote.ltp) === "Stop loss" && <small className="sample-warning negative">Stop reached</small>}</td>
              <td className={pnl === undefined ? undefined : pnl >= 0 ? "positive" : "negative"}>{pnl === undefined ? "—" : money(pnl)}</td>
              <td>{automated ? "Automatic" : editing === trade.id ? <form className="toolbar-actions" onSubmit={event => { event.preventDefault(); void close(trade.id); }}>
                <input className="plain-input" aria-label={`Exit price for ${trade.symbol}`} type="number" min="0.01" max="1000000000" step="any" required value={exitPrice} onChange={event => setExitPrice(event.target.value)} disabled={saving}/>
                <button className="primary compact" type="submit" disabled={saving}>Confirm exit</button>
                <button className="secondary compact" type="button" disabled={saving} onClick={() => setEditing(null)}>Cancel</button>
              </form> : <button className="secondary compact" type="button" disabled={saving} onClick={() => {
                setEditing(trade.id);
                setExitPrice(quote ? quote.ltp.toFixed(2) : "");
              }}>Close</button>}</td>
            </tr>;
          })}</tbody>
        </table></div> : <p className="panel-empty">{early ? "Waiting for a live Early Vol entry." : "Waiting for a live Stoch98 entry at 100."}</p>}
      </section>
      <section className="panel"><div className="panel-head"><h2>{showHistory ? "Closed positions" : "Recently closed positions"}</h2>
        {closed.length > 5 && <button className="secondary compact" onClick={() => setShowHistory(!showHistory)}>{showHistory ? "Show recent" : `Show all ${closed.length}`}</button>}</div>
        {closed.length ? <div className="table-wrap"><table>
          <thead><tr><th>Stock</th>{early && <th>Side</th>}<th>Opened</th><th>Closed</th><th>Qty</th><th>Entry</th><th>{early ? "Stop loss" : "Daily-low SL"}</th><th>Exit</th><th>Exit reason</th><th>Realized P&amp;L</th></tr></thead>
          <tbody>{(showHistory ? closed : closed.slice(0, 5)).map(trade => {
            const pnl = paperPnl(trade, trade.exitPrice!);
            return <tr key={trade.id}><td><b>{trade.symbol}</b></td>{early && <td>{paperSide(trade)}</td>}<td>{marketTime.format(new Date(trade.openedAt))}</td><td>{marketTime.format(new Date(trade.closedAt!))}</td>
              <td>{trade.quantity.toLocaleString("en-IN")}</td><td>{money(trade.entry)}</td><td>{money(trade.stop)}</td>
              <td>{money(trade.exitPrice!)}</td><td>{early && Date.parse(trade.closedAt!) >= Date.parse(`${marketDate.format(new Date(trade.openedAt))}T${EARLY_VOLUME_EXIT_TIME}+05:30`)
                ? "Time exit" : isAutomatedPaperTrade(trade.id) ? paperExitTrigger(trade, trade.exitPrice!) : "Manual"}</td><td className={pnl >= 0 ? "positive" : "negative"}>{money(pnl)}</td></tr>;
          })}</tbody>
        </table></div> : <p className="panel-empty">No closed positions yet.</p>}
      </section>
    </>}
  </section>;
}
