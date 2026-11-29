import assert from "node:assert/strict";
import { findPositionalSetup, monthlyPositionalCandles, positionalAllocation, readPositionalThresholds, scanPositionalStock } from "../src/lib/positional.ts";

const closes = [
  ...Array.from({ length: 12 }, () => 155),
  150, 145, 143, 139, 133, 128, 122, 120, 113, 105, 97, 82,
  121, 120, 122, 121, 134, 135,
];
const date = index => new Date(Date.UTC(2020, index, 20)).toISOString().slice(0, 10);
const daily = closes.map((close, i) => ({
  trade_date: date(i), open: close - 1, high: close + 2, low: close - 2, close, volume: i === 23 ? 200 : 100,
}));

const monthly = monthlyPositionalCandles(daily, "2022-04");
assert.equal(monthly.length, 27);
assert.equal(monthly[9].ema10, 155);
assert.equal(monthly[23].volumeRatio, 2);
const base = findPositionalSetup(monthly);
assert.equal(base.stage, "Upcoming");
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

const first = { ...daily[0], trade_date: "2020-01-02", open: 151, high: 159, low: 145, volume: 250 };
const provisional = { ...daily[0], trade_date: "2020-01-30", close: 1000, volume: 9999, is_provisional: true };
const [aggregated] = monthlyPositionalCandles([daily[0], provisional, daily[1], first], "2020-02");
assert.deepEqual(aggregated, { ...daily[0], month: "2020-01", open: 151, high: 159, low: 145, volume: 350 });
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
assert.equal(scanPositionalStock(downtrend.slice(-11), cleanOnly), null);
assert.equal(scanPositionalStock(downtrend.filter((_, i) => i !== 19), cleanOnly), null);
assert.equal(scanPositionalStock(monthly, new URLSearchParams("stages=Upcoming")).stage, "Upcoming");
assert.equal(scanPositionalStock(monthly, new URLSearchParams("stages=Already+moved")), null);
console.log("Positional aggregation, stages, clean downtrends, scan filters, and allocation checks passed.");
