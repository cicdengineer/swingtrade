import type { DailyPriceRecord, SeasonalStatisticsRecord, SeasonalWindow } from "./types";

export type SeasonalityMovement = {
  closeDate: string;
  monthReturn: number | null;
  seasonReturn: number | null;
};

export function eligibleSeasonalityStocks(rows: SeasonalStatisticsRecord[]) {
  const ranked = rows.filter(row => row.observation_count >= 3).sort((a, b) =>
    b.observation_count - a.observation_count || a.universe_name.localeCompare(b.universe_name)
  );
  const stocks = new Map<string, SeasonalStatisticsRecord>();
  for (const row of ranked) {
    if (!stocks.has(row.security_id)) stocks.set(row.security_id, row);
  }
  return [...stocks.values()];
}

export function seasonalityDashboardMovement(
  stocks: SeasonalStatisticsRecord[],
  prices: DailyPriceRecord[],
  window: SeasonalWindow,
  today: string,
) {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  const monthKey = (index: number) => new Date(Date.UTC(year, index, 1)).toISOString().slice(0, 7);
  const currentMonth = monthKey(month);
  const previousMonth = monthKey(month - 1);
  const monthsIntoWindow = (month - window.startMonth + 12) % 12;
  const startMonth = monthsIntoWindow < 3 ? monthKey(month - monthsIntoWindow) : null;
  const ids = new Set(stocks.map(row => row.security_id));
  const closes = new Map<string, { current?: DailyPriceRecord; previous?: DailyPriceRecord; entry?: DailyPriceRecord }>();

  for (const price of prices) {
    if (!ids.has(price.security_id) || price.trade_date > today || !Number.isFinite(price.close) || price.close <= 0) continue;
    const key = price.trade_date.slice(0, 7);
    if (key !== currentMonth && key !== previousMonth && key !== startMonth) continue;
    const stock = closes.get(price.security_id) ?? {};
    if (key === currentMonth && (!stock.current || price.trade_date > stock.current.trade_date)) stock.current = price;
    if (key === previousMonth && (!stock.previous || price.trade_date > stock.previous.trade_date)) stock.previous = price;
    if (key === startMonth && (!stock.entry || price.trade_date < stock.entry.trade_date)) stock.entry = price;
    closes.set(price.security_id, stock);
  }

  const movements: Record<string, SeasonalityMovement> = Object.create(null);
  for (const [id, { current, previous, entry }] of closes) {
    if (!current) continue;
    movements[id] = {
      closeDate: current.trade_date,
      monthReturn: previous ? (current.close / previous.close - 1) * 100 : null,
      seasonReturn: entry ? (current.close / entry.close - 1) * 100 : null,
    };
  }
  return { currentMonth, startMonth, movements };
}

export type SeasonalityDashboardData = ReturnType<typeof seasonalityDashboardMovement>;
