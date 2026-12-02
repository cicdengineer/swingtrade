import type { PositionalDailyChart } from "./positionalDaily";

export type PositionalDaily = {
  trade_date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  is_provisional?: boolean;
};

export type PositionalCandle = PositionalDaily & { month: string; ema10?: number; volumeRatio?: number; inProgress?: boolean };

const change = (value: number, reference: number) => (value / reference - 1) * 100;
const monthNumber = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));

export function monthlyPositionalCandles(daily: PositionalDaily[], currentMonth: string, includeCurrent = false): PositionalCandle[] {
  const months: PositionalCandle[] = [];
  const valid = daily.filter(row =>
    ((!row.is_provisional && row.trade_date.slice(0, 7) < currentMonth) ||
      (includeCurrent && row.trade_date.slice(0, 7) === currentMonth)) &&
    [row.open, row.high, row.low, row.close].every(price => Number.isFinite(price) && price > 0) &&
    Number.isFinite(row.volume) && row.volume >= 0);
  const byDate = new Map<string, PositionalDaily>();
  for (const day of valid) {
    const existing = byDate.get(day.trade_date);
    if (!existing || existing.is_provisional || !day.is_provisional) byDate.set(day.trade_date, day);
  }
  for (const day of [...byDate.values()].sort((a, b) => a.trade_date.localeCompare(b.trade_date))) {
    const month = day.trade_date.slice(0, 7);
    const last = months.at(-1);
    if (last?.month !== month) {
      months.push({ ...day, month, ...(month === currentMonth && { inProgress: true }) });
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

export const positionalStages = ["Forming", "Upcoming", "Already moved"] as const;
export type PositionalStage = typeof positionalStages[number];

export const positionalFilters = {
  aboveEma: "Above 10 EMA",
  climaxVolume: "Climax Volume",
  nearEma: "Within 5% of 10 EMA",
  risingEma: "Rising 10 EMA",
};
export type PositionalFilter = keyof typeof positionalFilters;
export const positionalFilterKeys = Object.keys(positionalFilters) as PositionalFilter[];

export const positionalTrendYears = [1, 2, 3] as const;
export const defaultPositionalTrendYears = 2;

export const positionalThresholds = {
  decline: { label: "Minimum trend decline (%)", min: 5, max: 80, step: 1, initial: 15 },
  lowerClosesPct: { label: "Minimum lower monthly closes (%)", min: 35, max: 100, step: 1, initial: 52 },
  volume: { label: "Minimum bottom volume (× average)", min: 1, max: 5, step: 0.1, initial: 1.3 },
  recovery: { label: "Maximum low-to-reclaim months", min: 1, max: 12, step: 1, initial: 6 },
  minBase: { label: "Minimum base months", min: 1, max: 12, step: 1, initial: 2 },
  maxBase: { label: "Maximum base months", min: 1, max: 18, step: 1, initial: 9 },
  width: { label: "Maximum base width (%)", min: 5, max: 90, step: 1, initial: 40 },
  drift: { label: "Maximum base drift (%)", min: 2, max: 50, step: 1, initial: 18 },
  emaGap: { label: "Forming: maximum distance below 10 EMA (%)", min: 0, max: 40, step: 1, initial: 15 },
  breakoutMonths: { label: "Already moved: months above resistance", min: 1, max: 12, step: 1, initial: 4 },
};

export type PositionalThreshold = keyof typeof positionalThresholds;
export const positionalThresholdKeys = Object.keys(positionalThresholds) as PositionalThreshold[];

export function readPositionalThresholds(params = new URLSearchParams()) {
  const values = {} as Record<PositionalThreshold, number>;
  for (const key of positionalThresholdKeys) {
    const { min, max, initial, step } = positionalThresholds[key];
    const raw = params.get(key);
    const numeric = raw?.trim() ? Number(raw) : NaN;
    const value = Number.isFinite(numeric) ? Math.max(min, Math.min(max, numeric)) : initial;
    values[key] = step === 1 ? Math.trunc(value) : value;
  }
  values.maxBase = Math.max(values.minBase, values.maxBase);
  const years = Number(params.get("trendYears"));
  const trendYears = positionalTrendYears.find(option => option === years) ?? defaultPositionalTrendYears;
  return { ...values, trendMonths: trendYears * 12 };
}

type Thresholds = ReturnType<typeof readPositionalThresholds>;

function downtrendStats(trend: PositionalCandle[], settings: Thresholds) {
  const { trendMonths } = settings;
  const first = trend[0];
  const last = trend.at(-1);
  if (!last || trend.length !== trendMonths || monthNumber(last.month) - monthNumber(first.month) !== trendMonths - 1) return null;

  const declinePct = -change(last.close, first.close);
  const lowerCloses = trend.filter((bar, i) => i > 0 && bar.close < trend[i - 1].close).length;
  if (declinePct < settings.decline || lowerCloses / (trendMonths - 1) * 100 < settings.lowerClosesPct) return null;

  const segmentSize = trendMonths / 4;
  const segments = Array.from({ length: 4 }, (_, i) => trend.slice(i * segmentSize, (i + 1) * segmentSize));
  const averageCloses = segments.map(segment => segment.reduce((sum, bar) => sum + bar.close, 0) / segmentSize);
  if (averageCloses.some((average, i) => i > 0 && average >= averageCloses[i - 1])) return null;
  if (Math.max(...segments[3].map(bar => bar.high)) >= Math.max(...segments[0].map(bar => bar.high))) return null;

  return { declinePct, lowerCloses, trendMonths, trendStartMonth: first.month };
}
function strongestBottomVolume(bars: PositionalCandle[], bottom: PositionalCandle) {
  let strongest: PositionalCandle | undefined;
  for (const bar of bars) {
    if (bar.low <= bottom.low * 1.15 && bar.volumeRatio !== undefined &&
        (!strongest || bar.volumeRatio > strongest.volumeRatio!)) strongest = bar;
  }
  return strongest;
}

export function findCleanDowntrend(rows: PositionalCandle[], settings = readPositionalThresholds()) {
  const trend = rows.slice(-settings.trendMonths);
  const stats = downtrendStats(trend, settings);
  const current = trend.at(-1);
  if (!stats || !current?.ema10) return null;
  const bottom = trend.reduce((lowest, bar) => bar.low <= lowest.low ? bar : lowest);
  const bottomVolume = strongestBottomVolume(trend.slice(-(settings.recovery + 1)), bottom);
  return {
    ...stats, current, bottom, bottomVolume, emaDistancePct: change(current.close, current.ema10),
    reclaim: undefined, levels: null, breakoutAge: 0, stage: "Clean downtrend" as const,
  };
}

function findReversal(rows: PositionalCandle[], end: number, settings: Thresholds) {
  for (let index = end; index >= end - settings.recovery; index--) {
    const trendStart = index - settings.trendMonths + 1;
    if (trendStart < 0) break;
    const trend = rows.slice(trendStart, index + 1);
    const bottom = rows[index];
    if (monthNumber(rows.at(-1)!.month) - monthNumber(trend[0].month) !== rows.length - 1 - trendStart) continue;
    if (rows.slice(trendStart).some(bar => bar.low < bottom.low)) continue;

    const stats = downtrendStats(trend, settings);
    if (!stats) continue;
    const bottomVolume = strongestBottomVolume(rows.slice(index, end + 1), bottom);
    if (bottomVolume?.volumeRatio !== undefined && bottomVolume.volumeRatio >= settings.volume) {
      return { ...stats, bottom, bottomVolume };
    }
  }
  return null;
}
type PositionalLevels = {
  baseStart: string; baseEnd: string; baseMonths: number; support: number; resistance: number;
  widthPct: number; distancePct: number;
};

export function findPositionalSetup(rows: PositionalCandle[], settings = readPositionalThresholds()) {
  const current = rows.at(-1);
  if (!current?.ema10) return null;
  const emaDistancePct = change(current.close, current.ema10);
  const hasReclaimed = (index: number) => {
    const bar = rows[index];
    const before = rows[index - 1];
    return Boolean(bar?.ema10 && before?.ema10 && before.close <= before.ema10 && bar.close > bar.ema10);
  };

  if (emaDistancePct > 0) {
    for (let breakoutAge = Math.min(settings.breakoutMonths, rows.length); breakoutAge >= 0; breakoutAge--) {
      const end = rows.length - breakoutAge;
      for (let baseMonths = settings.maxBase; baseMonths >= settings.minBase; baseMonths--) {
        const reclaimIndex = end - baseMonths - 1;
        if (!hasReclaimed(reclaimIndex)) continue;
        const reclaim = rows[reclaimIndex];
        const base = rows.slice(reclaimIndex + 1, end);
        const support = Math.min(...base.map(row => row.low));
        const resistance = Math.max(reclaim.high, ...base.map(row => row.high));
        const widthPct = change(resistance, support);
        const belowEma = base.filter(row => row.ema10 && row.close < row.ema10).length;
        const driftPct = change(base.at(-1)!.close, base[0].close);
        if (widthPct > settings.width || Math.abs(driftPct) > settings.drift || belowEma > Math.floor(baseMonths / 3)) continue;
        if (breakoutAge && rows.slice(end).some(row => row.close <= resistance)) continue;
        const reversal = findReversal(rows, reclaimIndex, settings);
        if (!reversal || support <= reversal.bottom.low) continue;

        const stage: PositionalStage = breakoutAge ? "Already moved" : "Upcoming";
        const levels: PositionalLevels = {
          baseStart: base[0].month, baseEnd: base.at(-1)!.month, baseMonths, support, resistance, widthPct,
          distancePct: change(current.close, resistance),
        };
        return { ...reversal, current, emaDistancePct, reclaim, levels, stage, breakoutAge };
      }
    }
  }

  if (emaDistancePct < -settings.emaGap) return null;
  const reclaimIndex = rows.findLastIndex((_, i) => i >= rows.length - settings.maxBase - 1 && hasReclaimed(i));
  if (reclaimIndex < 0 && emaDistancePct > 0) return null;
  const reversal = findReversal(rows, reclaimIndex >= 0 ? reclaimIndex : rows.length - 1, settings);
  if (!reversal || current.close <= reversal.bottom.close) return null;
  const stage: PositionalStage = "Forming";
  return { ...reversal, current, emaDistancePct, reclaim: reclaimIndex >= 0 ? rows[reclaimIndex] : undefined, levels: null, stage, breakoutAge: 0 };
}
export function positionalAllocation(capital: number, referencePrice: number) {
  const budget = Number.isFinite(capital) && capital > 0 ? capital / 10 : 0;
  const quantity = Number.isFinite(referencePrice) && referencePrice > 0 ? Math.floor(budget / referencePrice) : 0;
  return { budget, quantity, value: quantity ? quantity * referencePrice : 0 };
}

type PositionalMatch = NonNullable<ReturnType<typeof findPositionalSetup> | ReturnType<typeof findCleanDowntrend>>;

export function scanPositionalStock(rows: PositionalCandle[], params: URLSearchParams, thresholds = readPositionalThresholds(params)) {
  const requested = params.get("stages")?.split(",") ?? positionalStages;
  const stages = positionalStages.filter(stage => requested.includes(stage));
  const clean = params.get("clean") === "1" ? findCleanDowntrend(rows, thresholds) : null;
  const setup = stages.length ? findPositionalSetup(rows, thresholds) : null;
  const match = setup && stages.includes(setup.stage) ? setup : clean;
  if (!match) return null;

  const filters: Record<PositionalFilter, boolean> = {
    aboveEma: match.emaDistancePct > 0,
    climaxVolume: (match.bottomVolume?.volumeRatio ?? 0) >= thresholds.volume,
    nearEma: Math.abs(match.emaDistancePct) <= 5,
    risingEma: match.current.ema10! > (rows.at(-2)?.ema10 ?? Infinity),
  };
  if (positionalFilterKeys.some(key => params.get(key) === "1" && !filters[key])) return null;
  return { ...match, cleanDowntrend: Boolean(clean) };
}

export type PositionalRow = PositionalMatch & {
  daily: PositionalDailyChart;
  securityId: string;
  symbol: string;
  company: string;
  candles: PositionalCandle[];
  cleanDowntrend: boolean;
};

export type PositionalScan = { month: string; latestDate?: string; live: boolean; refreshAfterMs: number; screened: number; total: number; rows: PositionalRow[] };
