import { defaultEmaCatchupCriteria, emaSeries, findEmaCatchup } from "./emaNoTouchLogic";
import { findRecentBullishFlag, type FlagBoundaries } from "./flagScreenerLogic";
import type { PositionalDaily } from "./positional";

export type PositionalDailyChart = {
  candles: Array<PositionalDaily & { ema10?: number }>;
  flag?: { date: string; status: "forming" | "breakout"; boundaries: FlagBoundaries; provisional: boolean };
  catchup?: { date: string; gapPct: number; provisional: boolean };
  swingHigh?: { date: string; price: number };
};

function previousMonth(date: string) {
  const month = new Date(`${date}T00:00:00Z`);
  const day = month.getUTCDate();
  month.setUTCDate(0);
  month.setUTCDate(Math.min(day, month.getUTCDate()));
  return month.toISOString().slice(0, 10);
}

export function previousDailySwingHigh(candles: PositionalDaily[]) {
  const completed = candles.filter(bar => !bar.is_provisional);
  const flank = 3;
  for (let index = completed.length - flank - 1; index >= flank; index--) {
    const bar = completed[index];
    if (completed.slice(index - flank, index).every(left => left.high <= bar.high) &&
        completed.slice(index + 1, index + flank + 1).every(right => right.high < bar.high)) {
      return { date: bar.trade_date, price: bar.high };
    }
  }
}

export function positionalDailyChart(series: PositionalDaily[], liveSession: string): PositionalDailyChart {
  const byDate = new Map<string, PositionalDaily>();
  for (const row of series) {
    if ((row.is_provisional && row.trade_date !== liveSession) ||
        ![row.open, row.high, row.low, row.close].every(value => Number.isFinite(value) && value > 0) ||
        !Number.isFinite(row.volume) || row.volume < 0) continue;
    const previous = byDate.get(row.trade_date);
    if (!previous || previous.is_provisional || !row.is_provisional) {
      const { trade_date, open, high, low, close, volume, is_provisional } = row;
      byDate.set(trade_date, { trade_date, open, high, low, close, volume, is_provisional });
    }
  }
  const rows = [...byDate.values()].sort((a, b) => a.trade_date.localeCompare(b.trade_date));
  const ema = emaSeries(rows.map(row => row.close), 10);
  const candles = rows.map((row, index) => ({ ...row, ema10: ema[index] })).slice(-63);
  const catchup = findEmaCatchup(rows, defaultEmaCatchupCriteria, true);
  const chart: PositionalDailyChart = { candles, swingHigh: previousDailySwingHigh(candles) };
  if (catchup) chart.catchup = {
    date: catchup.current.trade_date, gapPct: catchup.currentGapPct, provisional: !!catchup.current.is_provisional,
  };

  const pattern = findRecentBullishFlag(candles, previousMonth(liveSession));
  if (pattern) chart.flag = {
    date: pattern.date, status: pattern.status, boundaries: pattern.boundaries,
    provisional: !!byDate.get(pattern.date)?.is_provisional,
  };
  return chart;
}
