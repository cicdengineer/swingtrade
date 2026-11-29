"use client";

import { useEffect, useState } from "react";
import { earningsMonthlySession, earningsSession, type EarningsBySymbol, type EarningsEvent } from "@/lib/earnings";

export function useEarnings(enabled: boolean) {
  const [results, setResults] = useState<EarningsBySymbol>({});
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      let delay = 15 * 60_000;
      try {
        const response = await fetch("/api/earnings", { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) { setResults(data); setUnavailable(false); }
      } catch {
        if (!controller.signal.aborted) setUnavailable(true);
        delay = 60_000;
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, delay);
      }
    }
    void refresh();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [enabled]);
  return { results, unavailable };
}

type Row = { trade_date: string };
export function EarningsMarkers({ events, history, visible, candles = false, rightPaddingPct = 0, monthly = false, interactive = true, leftPaddingPct = 0 }: {
  events?: EarningsEvent[]; history: Row[]; visible: Row[]; candles?: boolean; rightPaddingPct?: number; monthly?: boolean; interactive?: boolean; leftPaddingPct?: number;
}) {
  const [opened, setOpened] = useState<string>();
  if (!events?.length) return null;
  const sessions = monthly ? earningsMonthlySession(events, history) : earningsSession(events, history);
  const byCandle = new Map<number, EarningsEvent[]>();
  for (const { session, periodEnd, filedAt } of sessions) {
    const index = visible.findIndex(row => row.trade_date === session);
    if (index < 0) continue;
    const eventsAtCandle = byCandle.get(index) ?? [];
    eventsAtCandle.push({ periodEnd, filedAt });
    byCandle.set(index, eventsAtCandle);
  }
  const markers = Array.from(byCandle, ([index, eventsAtCandle]) => {
    const fraction = candles ? (index + 0.5) / visible.length : index / Math.max(1, visible.length - 1);
    return {
      key: eventsAtCandle[0].periodEnd,
      details: eventsAtCandle.map(({ periodEnd, filedAt }) => `Quarter ended ${periodEnd} · NSE filing ${filedAt.slice(0, 16)} IST`),
      percent: leftPaddingPct + fraction * (100 - rightPaddingPct - leftPaddingPct),
    };
  });
  if (!markers.length) return null;
  return <span className="earnings-track" aria-label="Quarterly earnings">
    {markers.map(({ key, details, percent }) => {
      const detail = details.join(" · ");
      return <span key={key} className="earnings-position" style={{ left: `clamp(9px, ${percent}%, calc(100% - 9px))` }}>
        {interactive ? <button type="button" aria-label={detail} className="earnings-dot"
          onKeyDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); setOpened(key); }}
          onBlur={() => setOpened(undefined)}>E</button> : <span className="earnings-dot" title={detail}>E</span>}
        {interactive && <span role="tooltip" className={`earnings-tip ${percent > 50 ? "align-right" : ""} ${opened === key ? "open" : ""}`}>{detail}</span>}
      </span>;
    })}
  </span>;
}
