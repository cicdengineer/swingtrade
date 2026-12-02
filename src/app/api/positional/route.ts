import { NextResponse } from "next/server";
import { readMarketDataBatch, readDailyPricesForWatchlist } from "@/lib/localDatabase";
import { monthlyPositionalCandles, positionalStages, readPositionalThresholds, scanPositionalStock, type PositionalRow, type PositionalScan } from "@/lib/positional";
import { hasDhanCredentials, isNseMarketOpen } from "@/lib/dhan";
import { dhanLiveFeed } from "@/lib/dhanLiveFeed";
import { getIndiaTradingDate, getLatestTradingSessionDate } from "@/lib/historicalDataService";
import type { PositionalDaily } from "@/lib/positional";
import { positionalDailyChart } from "@/lib/positionalDaily";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const thresholds = readPositionalThresholds(params);
    const now = new Date();
    const today = getIndiaTradingDate(now);
    const currentMonth = today.slice(0, 7);
    const latestSession = getLatestTradingSessionDate(now);
    const marketOpen = isNseMarketOpen(now);
    const db = await readMarketDataBatch([]);
    const members = new Map(db.universe_members.filter(member =>
      member.is_current_constituent && member.security_id
    ).map(member => [member.security_id, member]));
    const history = new Map<string, PositionalDaily[]>();
    const prices = db.daily_prices.length ? db.daily_prices : await readDailyPricesForWatchlist([...members.keys()]);
    let latestDate: string | undefined;
    let latestOfficialDate: string | undefined;
    for (const row of prices) {
      if (!members.has(row.security_id) || row.trade_date > today ||
          (row.is_provisional && row.trade_date.slice(0, 7) !== currentMonth)) continue;
      if (!latestDate || row.trade_date > latestDate) latestDate = row.trade_date;
      if (!row.is_provisional && (!latestOfficialDate || row.trade_date > latestOfficialDate)) latestOfficialDate = row.trade_date;
      const series = history.get(row.security_id);
      if (series) series.push(row);
      else history.set(row.security_id, [row]);
    }

    const latestStoredDate = latestDate;
    const liveSession = marketOpen ? today : latestSession;
    let live = false;
    if (liveSession.slice(0, 7) === currentMonth && hasDhanCredentials()) {
      try {
        const ids = [...members.keys()];
        if (marketOpen && ids.length) dhanLiveFeed.subscribe(ids);
        for (const tick of dhanLiveFeed.getSnapshot(ids)) {
          const { lastTradeTime, dayQuoteTradeTime, dayOpen, dayHigh, dayLow, ltp, volume } = tick;
          if (!lastTradeTime || lastTradeTime !== dayQuoteTradeTime || getIndiaTradingDate(new Date(lastTradeTime * 1000)) !== liveSession ||
              !dayOpen || !dayHigh || !dayLow || volume === undefined) continue;
          const series = history.get(tick.securityId);
          if (!series || series.some(row => row.trade_date === liveSession && !row.is_provisional) ||
              !series.some(row => row.trade_date === latestStoredDate || row.trade_date === latestOfficialDate)) continue;
          series.push({
            trade_date: liveSession, open: dayOpen, high: Math.max(dayHigh, ltp), low: Math.min(dayLow, ltp),
            close: ltp, volume, is_provisional: true,
          });
          live ||= marketOpen;
          if (!latestDate || liveSession > latestDate) latestDate = liveSession;
        }
      } catch {
        // Stored daily prices are still usable when the quote feed is unavailable.
      }
    }

    const rows: PositionalRow[] = [];
    let screened = 0;
    for (const [id, series] of history) {
      const candles = monthlyPositionalCandles(series, currentMonth, true);
      const last = candles.at(-1);
      if (!last || (last.trade_date !== latestDate && last.trade_date !== latestStoredDate &&
          !(marketOpen && last.trade_date === latestOfficialDate))) continue;
      if (!last.inProgress && last.month !== latestSession.slice(0, 7)) continue;
      screened++;
      const setup = scanPositionalStock(candles, params, thresholds);
      const member = members.get(id)!;
      if (!setup) continue;
      const chartStart = candles.findIndex((candle, index) =>
        index >= candles.length - 60 || candle.month === setup.trendStartMonth
      );
      rows.push({ ...setup, securityId: id, symbol: member.symbol, company: member.company_name,
        candles: candles.slice(chartStart), daily: positionalDailyChart(series, liveSession) });
    }
    const stageOrder = ["Clean downtrend", ...positionalStages];
    rows.sort((a, b) => stageOrder.indexOf(a.stage) - stageOrder.indexOf(b.stage) ||
      Math.abs(a.levels?.distancePct ?? a.emaDistancePct) - Math.abs(b.levels?.distancePct ?? b.emaDistancePct) ||
      a.symbol.localeCompare(b.symbol));
    const result: PositionalScan = { month: currentMonth, latestDate, live, refreshAfterMs: marketOpen ? 60_000 : 300_000, screened, total: members.size, rows };
    return NextResponse.json(result);
  } catch (error) {
    console.error("Positional scan failed", error);
    return NextResponse.json({ error: "Positional scan could not load market history." }, { status: 500 });
  }
}
