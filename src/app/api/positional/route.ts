import { NextResponse } from "next/server";
import { readMarketDataBatch, readDailyPricesForWatchlist } from "@/lib/localDatabase";
import { findPositionalSetup, monthlyPositionalCandles, type PositionalRow, type PositionalScan } from "@/lib/positional";
import type { DailyPriceRecord } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" })
      .formatToParts(new Date());
    const year = Number(parts.find(part => part.type === "year")!.value);
    const month = Number(parts.find(part => part.type === "month")!.value);
    const currentMonth = `${year}-${String(month).padStart(2, "0")}`;
    const completedMonth = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
    const db = await readMarketDataBatch([]);
    const members = new Map(db.universe_members.filter(member =>
      member.is_current_constituent && member.security_id
    ).map(member => [member.security_id, member]));
    const history = new Map<string, DailyPriceRecord[]>();
    const prices = db.daily_prices.length ? db.daily_prices : await readDailyPricesForWatchlist([...members.keys()]);
    let latestDate: string | undefined;
    for (const row of prices) {
      if (!members.has(row.security_id) || row.is_provisional || row.trade_date.slice(0, 7) >= currentMonth) continue;
      if (!latestDate || row.trade_date > latestDate) latestDate = row.trade_date;
      const series = history.get(row.security_id);
      if (series) series.push(row);
      else history.set(row.security_id, [row]);
    }

    const rows: PositionalRow[] = [];
    let screened = 0;
    for (const [id, series] of history) {
      const candles = monthlyPositionalCandles(series, currentMonth);
      if (!latestDate || latestDate.slice(0, 7) !== completedMonth || candles.at(-1)?.trade_date !== latestDate) continue;
      screened++;
      const setup = findPositionalSetup(candles);
      const member = members.get(id)!;
      if (setup) rows.push({ ...setup, securityId: id, symbol: member.symbol, company: member.company_name, candles: candles.slice(-60) });
    }
    rows.sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct) || a.symbol.localeCompare(b.symbol));
    const result: PositionalScan = { month: completedMonth, latestDate, screened, total: members.size, rows };
    return NextResponse.json(result);
  } catch (error) {
    console.error("Positional scan failed", error);
    return NextResponse.json({ error: "Positional scan could not load market history." }, { status: 500 });
  }
}
