import { defaultEmaCatchupCriteria, emaSeries, findEmaCatchup } from "./emaNoTouchLogic";
import { findBullishPennant, flagDefaults, type FlagBoundaries } from "./flagScreenerLogic";
import type { PositionalDaily } from "./positional";

export type PositionalDailyChart = {
  candles: Array<PositionalDaily & { ema10?: number }>;
  flag?: { date: string; status: "forming" | "breakout"; boundaries: FlagBoundaries; provisional: boolean };
  catchup?: { date: string; gapPct: number; provisional: boolean };
};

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
  const chart: PositionalDailyChart = { candles };
  if (catchup) chart.catchup = {
    date: catchup.current.trade_date, gapPct: catchup.currentGapPct, provisional: !!catchup.current.is_provisional,
  };

  const recentStart = candles.at(-5)?.trade_date ?? candles[0]?.trade_date;
  for (let end = candles.length; end > Math.max(0, candles.length - 5); end--) {
    const pattern = findBullishPennant(candles.slice(0, end), flagDefaults);
    if (!pattern) continue;
    const date = pattern.breakout?.trade_date ?? pattern.boundaries.endDate;
    if (recentStart && date >= recentStart) {
      chart.flag = {
        date, status: pattern.status, boundaries: pattern.boundaries,
        provisional: !!candles.find(row => row.trade_date === date)?.is_provisional,
      };
      break;
    }
  }
  return chart;
}
