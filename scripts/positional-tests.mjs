import assert from "node:assert/strict";
import { findPositionalSetup, monthlyPositionalCandles, positionalAllocation, readPositionalThresholds, scanPositionalStock } from "../src/lib/positional.ts";

import { earningsMonthlySession } from "../src/lib/earnings.ts";

const closes = [
  ...Array.from({ length: 12 }, (_, i) => 166 - i),
  150, 145, 143, 139, 133, 128, 122, 120, 113, 105, 97, 82,
  121, 120, 122, 121, 134, 135,
];
const date = index => new Date(Date.UTC(2020, index, 20)).toISOString().slice(0, 10);
const daily = closes.map((close, i) => ({
  trade_date: date(i), open: close - 1, high: close + 2, low: close - 2, close, volume: i === 23 ? 200 : 100,
}));

const monthly = monthlyPositionalCandles(daily, "2022-04");
assert.equal(monthly.length, 27);
assert.equal(monthly[9].ema10, 161.5);
assert.equal(monthly[23].volumeRatio, 2);
const base = findPositionalSetup(monthly);
assert.equal(base.stage, "Upcoming");
assert.equal(base.trendMonths, 24);
assert.equal(base.trendStartMonth, "2020-01");
assert.equal(base.levels.baseMonths, 2);
assert.equal(base.reclaim.month, "2022-01");
assert.equal(base.levels.resistance, 124);

const forming = findPositionalSetup(monthlyPositionalCandles(daily, "2022-02"));
assert.equal(forming.stage, "Forming");
assert.equal(forming.levels, null);
assert.equal(forming.reclaim.month, "2022-01");
const recovery = [...daily.slice(0, 24), { ...daily[24], open: 96, close: 103, high: 104, low: 95 }];
const preReclaim = findPositionalSetup(monthlyPositionalCandles(recovery, "2022-02"));
assert.equal(preReclaim.stage, "Forming");
assert.equal(preReclaim.reclaim, undefined);
assert.equal(findPositionalSetup(monthlyPositionalCandles(recovery, "2022-02"), readPositionalThresholds(new URLSearchParams("emaGap=0"))), null);
const strict = readPositionalThresholds(new URLSearchParams("volume=2.5"));
assert.equal(findPositionalSetup(monthly, strict), null);
assert.equal(readPositionalThresholds(new URLSearchParams("minBase=30&maxBase=3")).maxBase, 12);
const breakout = findPositionalSetup(monthlyPositionalCandles(daily, "2022-07"));
assert.equal(breakout.stage, "Already moved");
assert.equal(breakout.levels.resistance, 124);
assert.equal(breakout.levels.baseMonths, 3);
assert.equal(findPositionalSetup(monthlyPositionalCandles(daily.filter((_, index) => index !== 24), "2022-07")), null);
assert.equal(findPositionalSetup(monthlyPositionalCandles(daily.map(row => ({ ...row, volume: 100 })), "2022-07")), null);

const first = { ...daily[0], trade_date: "2020-01-02", open: 151, high: 179, low: 145, volume: 250 };
const provisional = { ...daily[0], trade_date: "2020-01-30", close: 1000, volume: 9999, is_provisional: true };
const [aggregated] = monthlyPositionalCandles([daily[0], provisional, daily[1], first], "2020-02");
assert.deepEqual(aggregated, { ...daily[0], month: "2020-01", open: 151, high: 179, low: 145, volume: 350 });
assert.deepEqual(positionalAllocation(100_000, 333), { budget: 10_000, quantity: 30, value: 9_990 });
assert.deepEqual(positionalAllocation(100_000, 0), { budget: 10_000, quantity: 0, value: 0 });
const cleanOnly = new URLSearchParams("clean=1&stages=");
const downtrend = monthlyPositionalCandles(daily, "2022-01");
const cleanBelowEma = scanPositionalStock(downtrend, cleanOnly);
assert.equal(cleanBelowEma.stage, "Clean downtrend");
assert.ok(cleanBelowEma.emaDistancePct < 0);
assert.equal(scanPositionalStock(downtrend, new URLSearchParams("clean=1&stages=&aboveEma=1")), null);
assert.equal(scanPositionalStock(downtrend, new URLSearchParams("clean=1&stages=&climaxVolume=1")).stage, "Clean downtrend");
const normalVolume = monthlyPositionalCandles(daily.map(bar => ({ ...bar, volume: 100 })), "2022-01");
assert.equal(scanPositionalStock(normalVolume, cleanOnly).stage, "Clean downtrend");
assert.equal(scanPositionalStock(normalVolume, new URLSearchParams("clean=1&stages=&climaxVolume=1")), null);
const cleanAboveEma = scanPositionalStock(monthlyPositionalCandles(daily, "2022-02"),
  new URLSearchParams("clean=1&stages=&aboveEma=1"));
assert.equal(cleanAboveEma.stage, "Clean downtrend");
assert.ok(cleanAboveEma.emaDistancePct > 0);
assert.equal(scanPositionalStock(downtrend.slice(-23), cleanOnly), null);
assert.equal(scanPositionalStock(downtrend.filter((_, i) => i !== 19), cleanOnly), null);
assert.equal(scanPositionalStock(monthly, new URLSearchParams("stages=Upcoming")).stage, "Upcoming");
assert.equal(scanPositionalStock(monthly, new URLSearchParams("stages=Already+moved")), null);
const oneYear = readPositionalThresholds(new URLSearchParams("trendYears=1"));
const threeYears = readPositionalThresholds(new URLSearchParams("trendYears=3"));
assert.equal(findPositionalSetup(monthly.slice(-15), oneYear).trendMonths, 12);
assert.equal(findPositionalSetup(monthly.slice(-15)), null);
assert.equal(findPositionalSetup(monthly, threeYears), null);
assert.equal(readPositionalThresholds(new URLSearchParams("trendYears=4")).trendMonths, 24);

const lateSelloff = daily.map((bar, i) => i >= 6 && i < 12
  ? { ...bar, open: bar.open + 20, high: bar.high + 20, low: bar.low + 20, close: bar.close + 20 }
  : bar);
assert.equal(scanPositionalStock(monthlyPositionalCandles(lateSelloff, "2022-01"), cleanOnly), null);
assert.equal(findPositionalSetup(monthlyPositionalCandles(lateSelloff, "2022-07")), null);

const longHistory = [
  ...Array.from({ length: 12 }, (_, i) => {
    const close = 190 - i;
    return { ...daily[0], trade_date: date(i), open: close - 1, close, high: close + 2, low: close - 2 };
  }),
  ...daily.map((bar, i) => ({ ...bar, trade_date: date(i + 12) })),
];
const longClean = scanPositionalStock(monthlyPositionalCandles(longHistory, "2023-01"),
  new URLSearchParams("clean=1&stages=&trendYears=3"));
assert.equal(longClean.trendMonths, 36);
assert.equal(findPositionalSetup(monthlyPositionalCandles(longHistory, "2023-07"), threeYears).stage, "Already moved");
const earningsMonths = [{ trade_date: "2025-01-31" }, { trade_date: "2025-02-28" }, { trade_date: "2025-04-30" }];
const monthlyFilings = [
  { periodEnd: "2024-09-30", filedAt: "2025-01-02 16:00:00" },
  { periodEnd: "2024-12-31", filedAt: "2025-01-31 15:30:00" },
  { periodEnd: "2025-01-31", filedAt: "2025-02-28 15:31:00" },
  { periodEnd: "2025-02-28", filedAt: "2025-03-04 12:00:00" },
];
assert.deepEqual(earningsMonthlySession(monthlyFilings, earningsMonths), [
  { ...monthlyFilings[0], session: "2025-01-31" },
  { ...monthlyFilings[1], session: "2025-02-28" },
]);

const intramonth = [
  { ...daily[28], volume: 80 },
  { ...daily[28], close: 130, volume: 30, is_provisional: true },
  { ...daily[29], trade_date: "2022-05-23", open: 136, high: 145, low: 130, close: 141, volume: 60, is_provisional: true },
  { ...daily[29], trade_date: "2022-05-23", open: 136, high: 146, low: 129, close: 143, volume: 65, is_provisional: true },
];
const throughApril = monthlyPositionalCandles(daily.slice(0, 28), "2022-05");
const withMay = monthlyPositionalCandles([...daily.slice(0, 28), ...intramonth, daily[29]], "2022-05", true);
const may = withMay.at(-1);
assert.equal(may.month, "2022-05");
assert.equal(may.inProgress, true);
assert.equal(may.open, daily[28].open);
assert.equal(may.high, 146);
assert.equal(may.low, 129);
assert.equal(may.close, 143);
assert.equal(may.volume, 145);
assert.equal(may.ema10, throughApril.at(-1).ema10 + (143 - throughApril.at(-1).ema10) * 2 / 11);
assert.equal(findPositionalSetup(throughApril).stage, "Upcoming");
assert.equal(findPositionalSetup(withMay).stage, "Already moved");
assert.equal(positionalAllocation(100_000, may.close).quantity, 69);
console.log("Positional aggregation, 1–3 year downtrends, stages, scan filters, and allocation checks passed.");
