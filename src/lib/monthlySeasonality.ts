import type { DailyPriceRecord, UniverseMemberRecord } from "./types";

export const monthlySeasonalityMinimum = 3;

export const seasonalityMonths = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

type MonthlyObservation = { year: number; returnPct: number };

export type MonthlySeasonalityStock = {
  securityId: string;
  symbol: string;
  company: string;
  average: number;
  median: number;
  minimum: number;
  observations: MonthlyObservation[];
};

export function buildMonthlySeasonality(
  members: UniverseMemberRecord[],
  prices: DailyPriceRecord[],
  today: string,
) {
  const stocks = new Map(members.map(member => [member.security_id, member]));
  const currentMonth = today.slice(0, 7);
  const closes = new Map<string, Map<string, DailyPriceRecord>>();
  for (const price of prices) {
    if (!stocks.has(price.security_id) || price.trade_date > today ||
      price.is_provisional || !Number.isFinite(price.close) || price.close <= 0) continue;
    const month = price.trade_date.slice(0, 7);
    const monthly = closes.get(price.security_id) ?? new Map<string, DailyPriceRecord>();
    const previous = monthly.get(month);
    if (!previous || price.trade_date > previous.trade_date) monthly.set(month, price);
    closes.set(price.security_id, monthly);
  }

  const months = seasonalityMonths.map(() => [] as MonthlySeasonalityStock[]);
  for (const [securityId, monthly] of closes) {
    const stock = stocks.get(securityId)!;
    const history = seasonalityMonths.map(() => [] as MonthlyObservation[]);
    const ordered = [...monthly.keys()].sort();
    // The latest stored month may end mid-month when a stock's feed is stale.
    for (const month of ordered.slice(0, -1)) {
      if (month >= currentMonth) break;
      const year = Number(month.slice(0, 4));
      const index = Number(month.slice(5, 7)) - 1;
      const previousMonth = new Date(Date.UTC(year, index - 1, 1)).toISOString().slice(0, 7);
      const entry = monthly.get(previousMonth);
      if (!entry) continue;
      history[index].push({ year, returnPct: (monthly.get(month)!.close / entry.close - 1) * 100 });
    }

    history.forEach((observations, index) => {
      if (observations.length < monthlySeasonalityMinimum || observations.some(item => item.returnPct <= 0)) return;
      const returns = observations.map(item => item.returnPct).sort((a, b) => a - b);
      const midpoint = (returns.length - 1) / 2;
      months[index].push({
        securityId,
        symbol: stock.symbol,
        company: stock.company_name,
        average: returns.reduce((sum, value) => sum + value, 0) / returns.length,
        median: (returns[Math.floor(midpoint)] + returns[Math.ceil(midpoint)]) / 2,
        minimum: returns[0],
        observations: observations.reverse(),
      });
    });
  }

  return months.map(rows => rows.sort((a, b) => b.observations.length - a.observations.length ||
    b.median - a.median || a.symbol.localeCompare(b.symbol)));
}
