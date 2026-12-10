import "server-only";
import { isAbovePreviousDailyHigh } from "./emaNoTouchLogic";
import { runEmaNoTouchScreener } from "./emaNoTouchScreenerService";
import { runQullamaggieScreener } from "./qullamaggieScreenerService";
import { getSeasonalStocks } from "./seasonalStocksService";
import { findStochHigh } from "./stochHigh";
import { runStochRsiScreener } from "./stochRsiScreenerService";
import { findSwingHigh } from "./swingHigh";
import { runThirtyInThirtyScreener } from "./thirtyInThirtyScreenerService";
import { runVolumeSellingScreener } from "./volumeSellingScreenerService";

export async function loadEarlyVolumeCandidates(session: string, previousSession: string) {
  const [thirty, q, ema, stoch, seasonal, selling] = await Promise.allSettled([
    runThirtyInThirtyScreener({ universe: "ALL", showAll: true }),
    runQullamaggieScreener({ universe: "ALL" }),
    runEmaNoTouchScreener({ universe: "ALL" }),
    runStochRsiScreener({ universe: "ALL" }),
    getSeasonalStocks(Number(session.slice(5, 7)) - 1),
    runVolumeSellingScreener(),
  ] as const);
  if (thirty.status === "rejected") throw thirty.reason;
  const seasonalRows = seasonal.status === "fulfilled" ? seasonal.value.results : [];
  const watchlist = new Set([
    ...seasonalRows.map(row => row.security_id),
    ...(q.status === "fulfilled" ? q.value.results.filter(row => row.qualifies).map(row => row.security_id) : []),
    ...(stoch.status === "fulfilled" ? stoch.value.results.filter(row => row.qualifies).map(row => row.security_id) : []),
    ...(selling.status === "fulfilled" ? selling.value.results.filter(row => row.signal_age < 21).map(row => row.security_id) : []),
  ]);
  const emaIds = new Set(ema.status === "fulfilled" ? ema.value.results.map(row => row.security_id) : []);
  const rows = new Map(thirty.value.results.map(row => [row.security_id, row]));
  for (const row of seasonalRows) if (!rows.has(row.security_id)) rows.set(row.security_id, row);
  return new Map([...rows.values()].flatMap(row => {
    const history = row.recent.filter(candle => candle.trade_date < session && !candle.is_provisional);
    if (history.at(-1)?.trade_date !== previousSession) return [];
    const unconditional = watchlist.has(row.security_id) || row.qualifies ||
      Boolean(findStochHigh(row.recent)?.qualifies) || (row.monthly_stoch_d ?? 0) > 79;
    const emaCatchup = emaIds.has(row.security_id);
    const swing = Boolean(findSwingHigh(row.recent)?.qualifies);
    if (!unconditional && !emaCatchup && !swing) return [];
    const volume = history.slice(-20);
    const averageVolume = volume.reduce((sum, candle) => sum + candle.volume, 0) / volume.length;
    if (!(averageVolume > 0)) return [];
    return [[row.security_id, {
      symbol: row.symbol,
      averageVolume,
      matches: (price: number) => unconditional ||
        (emaCatchup && isAbovePreviousDailyHigh(history, price, session)) ||
        (swing && Boolean(findSwingHigh(history, price)?.qualifies)),
    }] as const];
  }));
}
