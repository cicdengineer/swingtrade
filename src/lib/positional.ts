export type PositionalDaily = {
  trade_date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  is_provisional?: boolean;
};

export type PositionalCandle = PositionalDaily & { month: string; ema10?: number; volumeRatio?: number };

const change = (value: number, reference: number) => (value / reference - 1) * 100;
const monthNumber = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));

export function monthlyPositionalCandles(daily: PositionalDaily[], currentMonth: string): PositionalCandle[] {
  const months: PositionalCandle[] = [];
  const valid = daily.filter(row => !row.is_provisional && row.trade_date.slice(0, 7) < currentMonth &&
    [row.open, row.high, row.low, row.close].every(price => Number.isFinite(price) && price > 0) &&
    Number.isFinite(row.volume) && row.volume >= 0);
  for (const day of valid.sort((a, b) => a.trade_date.localeCompare(b.trade_date))) {
    const month = day.trade_date.slice(0, 7);
    const last = months.at(-1);
    if (last?.month !== month) {
      months.push({ ...day, month });
      continue;
    }
    last.high = Math.max(last.high, day.high);
    last.low = Math.min(last.low, day.low);
    last.close = day.close;
    last.volume += day.volume;
    last.trade_date = day.trade_date;
  }
  let runStart = 0;
  for (const [index, candle] of months.entries()) {
    const previous = months[index - 1];
    if (previous && monthNumber(candle.month) - monthNumber(previous.month) !== 1) runStart = index;
    if (index - runStart >= 6) {
      const average = months.slice(index - 6, index).reduce((sum, row) => sum + row.volume, 0) / 6;
      if (average > 0) candle.volumeRatio = candle.volume / average;
    }
    if (previous?.ema10 !== undefined && index - runStart >= 10) {
      candle.ema10 = previous.ema10 + (candle.close - previous.ema10) * 2 / 11;
    } else if (index - runStart === 9) {
      candle.ema10 = months.slice(runStart, index + 1).reduce((sum, row) => sum + row.close, 0) / 10;
    }
  }
  return months;
}

export function findPositionalSetup(rows: PositionalCandle[]) {
  const current = rows.at(-1);
  if (!current?.ema10 || current.close <= current.ema10) return null;

  for (let breakoutAge = 2; breakoutAge >= 0; breakoutAge--) {
    const baseEnd = rows.length - breakoutAge;
    for (let baseMonths = 9; baseMonths >= 2; baseMonths--) {
      const reclaimIndex = baseEnd - baseMonths - 1;
      const reclaim = rows[reclaimIndex];
      const before = rows[reclaimIndex - 1];
      if (!before?.ema10 || !reclaim?.ema10 || before.close > before.ema10 || reclaim.close <= reclaim.ema10) continue;

      const base = rows.slice(reclaimIndex + 1, baseEnd);
      const support = Math.min(...base.map(row => row.low));
      const resistance = Math.max(reclaim.high, ...base.map(row => row.high));
      const widthPct = change(resistance, support);
      const belowEma = base.filter(row => row.ema10 && row.close < row.ema10).length;
      const driftPct = change(base.at(-1)!.close, base[0].close);
      if (widthPct > 35 || Math.abs(driftPct) > 15 || belowEma > Math.floor(baseMonths / 3)) continue;
      const afterBase = rows.slice(baseEnd);
      if (breakoutAge && afterBase.some(row => row.close <= resistance)) continue;

      for (let bottomIndex = reclaimIndex; bottomIndex >= reclaimIndex - 6; bottomIndex--) {
        const trendStart = bottomIndex - 11;
        if (trendStart < 0) break;
        const downtrend = rows.slice(trendStart, bottomIndex + 1);
        const bottom = rows[bottomIndex];
        if (monthNumber(current.month) - monthNumber(downtrend[0].month) !== rows.length - 1 - trendStart) continue;
        if (rows.slice(trendStart, reclaimIndex + 1).some(row => row.low < bottom.low) || support <= bottom.low) continue;

        const declinePct = -change(bottom.close, downtrend[0].close);
        const lowerCloses = downtrend.filter((row, index) => index > 0 && row.close < downtrend[index - 1].close).length;
        const earlyHigh = Math.max(...downtrend.slice(0, 4).map(row => row.high));
        const lateHigh = Math.max(...downtrend.slice(-4).map(row => row.high));
        if (declinePct < 20 || lowerCloses < 6 || lateHigh >= earlyHigh) continue;

        const bottomVolume = rows.slice(bottomIndex, reclaimIndex + 1)
          .filter(row => row.low <= bottom.low * 1.15)
          .sort((a, b) => (b.volumeRatio ?? 0) - (a.volumeRatio ?? 0))[0];
        if (!bottomVolume?.volumeRatio || bottomVolume.volumeRatio < 1.5) continue;

        const distancePct = change(current.close, resistance);
        return {
          current, bottom, bottomVolume, reclaim, baseStart: base[0].month, baseEnd: base.at(-1)!.month,
          baseMonths, support, resistance, widthPct, declinePct, lowerCloses, distancePct,
          emaDistancePct: change(current.close, current.ema10),
          stage: breakoutAge ? "Monthly breakout" : distancePct >= -5 ? "Near breakout" : "Basing",
        };
      }
    }
  }
  return null;
}

export function positionalAllocation(capital: number, referencePrice: number) {
  const budget = Number.isFinite(capital) && capital > 0 ? capital / 10 : 0;
  const quantity = Number.isFinite(referencePrice) && referencePrice > 0 ? Math.floor(budget / referencePrice) : 0;
  return { budget, quantity, value: quantity ? quantity * referencePrice : 0 };
}

export type PositionalRow = NonNullable<ReturnType<typeof findPositionalSetup>> & {
  securityId: string;
  symbol: string;
  company: string;
  candles: PositionalCandle[];
};

export type PositionalScan = { month: string; latestDate?: string; screened: number; total: number; rows: PositionalRow[] };
