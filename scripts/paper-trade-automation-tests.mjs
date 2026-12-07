import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const load = (name, dependencies = {}, globals = {}) => {
  const source = fs.readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const sandbox = {
    exports: {},
    require: name => name in dependencies ? dependencies[name] : require(name),
    ...globals,
  };
  vm.runInNewContext(outputText, sandbox, { filename: `${name}.ts` });
  return sandbox.exports;
};

const indicator = load("chartStochRsi");
const paper = load("paperTrade");
const closes = [...Array.from({ length: 40 }, (_, i) => 200 - i), 162, 164, 166, 168];
assert.equal(indicator.liveChartStochD(closes, 170), 100);
const watchPrice = Array.from({ length: 200 }, (_, i) => 166 + i / 100)
  .find(price => {
    const value = indicator.liveChartStochD(closes, price);
    return indicator.isStoch98(value) && value < 100;
  });
assert.ok(watchPrice);

let now = Date.parse("2026-12-04T10:00:00+05:30");
class TestDate extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
}
const ledger = [{
  id: "00000000-0000-4000-8000-000000000000", securityId: "3", entry: 170, stop: 160,
  openedAt: "2026-12-03T04:30:00.000Z", closedAt: null,
}];
let listener;
let refresh;
let failStopWrite = true;
const errors = [];
const worker = load("paperTradeAutomation", {
  "server-only": {},
  "./chartStochRsi": indicator,
  "./paperTrade": paper,
  "./entrySizing": load("entrySizing"),
  "./dhanLiveFeed": { dhanLiveFeed: {
    addListener: callback => { listener = callback; },
    subscribe() {},
    getSnapshot: () => [],
  } },
  "./historicalDataService": {
    getIndiaTradingDate: date => new Date(+date + 330 * 60_000).toISOString().slice(0, 10),
    getLatestTradingSessionDate: date => +date < Date.parse("2026-12-07") ? "2026-12-03" : "2026-12-04",
    isNseBusinessDay: date => date !== "2026-12-05",
  },
  "./paperTradeStore": {
    listPaperTrades: async () => ledger.map(trade => ({ ...trade })),
    openPaperTrade: async trade => { ledger.push(trade); return true; },
    closePaperTrade: async (id, exitPrice, closedAt) => {
      if (exitPrice === 159.75 && failStopWrite) {
        failStopWrite = false;
        throw new Error("Simulated ledger outage");
      }
      Object.assign(ledger.find(trade => trade.id === id), { exitPrice, closedAt });
    },
  },
  "./thirtyInThirtyScreenerService": { runThirtyInThirtyScreener: async () => ({
    results: ["1", "2", "3", "4", "5", "6", "7"].map(security_id => ({
      security_id, symbol: `STOCK${security_id}`,
      recent: closes.map(close => ({ trade_date: +now < Date.parse("2026-12-07") ? "2026-12-03" : "2026-12-04", close })),
    })),
  }) },
  "./tradeManagementStore": { getTradingSettings: async () => ({ totalCapital: 1_000_000, riskPercent: 0.6 }) },
}, { Date: TestDate, console: { error: (...args) => errors.push(args) }, setInterval: callback => { refresh = callback; return { unref() {} }; } });

const flush = () => new Promise(resolve => setImmediate(resolve));
const tick = (securityId, ltp, { dayLow = 160, full = true, age = 0 } = {}) => {
  const lastTradeTime = (now - age) / 1000;
  listener({ securityId, ltp, dayLow, lastTradeTime, receivedAt: now, dayQuoteTradeTime: full ? lastTradeTime : undefined });
};

worker.startPaperTradeAutomation();
await flush();
tick("1", watchPrice);
tick("1", 170, { age: 60_000 });
tick("1", 170, { full: false });
tick("1", 170, { dayLow: 170 });
tick("3", 170);
assert.equal(ledger.length, 1, "Only a fresh 100 signal with a valid current stop can enter");
tick("1", 170);
tick("1", 170);
tick("2", 170);
await flush();
assert.equal(ledger.length, 3);
assert.equal(ledger[1].quantity, 600);
assert.equal(paper.paperTarget(ledger[1]), 220);
now += 1_000;
tick("1", 219.99, { full: false });
assert.equal(ledger[1].closedAt, null);
tick("1", 220, { full: false });
tick("2", 159.75, { full: false });
tick("3", 159.75, { full: false });
await flush();
assert.equal(ledger[1].exitPrice, 220);
assert.equal(ledger[2].closedAt, null);
assert.equal(errors.length, 1);
now += 1_000;
tick("2", 165, { full: false });
refresh();
await flush();
assert.equal(ledger[2].exitPrice, 159.75, "Retry the original stop fill even after price recovers");
assert.equal(ledger[0].closedAt, null);
tick("1", 170);
assert.equal(ledger.length, 3, "Same-day re-entry must be blocked");

now = Date.parse("2026-12-05T10:00:00+05:30");
refresh();
await flush();
tick("1", 170);
assert.equal(ledger.length, 3, "Closed-day ticks must be ignored");

now = Date.parse("2026-12-07T10:00:00+05:30");
refresh();
await flush();
tick("1", 170);
assert.equal(ledger.length, 4, "The next session can enter again");
assert.notEqual(ledger[1].id, ledger[3].id);

// One legacy position and one automated position are already open.
for (const id of ["4", "5", "6", "7"]) tick(id, 170, { dayLow: 169 });
await flush();
const openTrades = ledger.filter(trade => trade.closedAt === null);
assert.equal(openTrades.length, 5, "Pending entries and legacy positions count toward the limit");
assert.equal(openTrades.some(trade => trade.securityId === "7"), false);
const cappedTrade = openTrades.find(trade => trade.securityId === "4");
assert.equal(cappedTrade.quantity, 1176);
assert.equal(cappedTrade.stop, 169);
assert.equal(paper.paperTarget(cappedTrade), 175);

now += 1_000;
tick("4", 169, { full: false });
tick("7", 170, { dayLow: 169 });
await flush();
assert.equal(cappedTrade.exitPrice, 169);
assert.equal(ledger.some(trade => trade.securityId === "7"), false, "An in-flight exit still occupies its slot");
tick("7", 170, { dayLow: 169 });
await flush();
assert.equal(ledger.filter(trade => trade.closedAt === null).length, 5, "A confirmed exit frees a slot");
assert.equal(ledger.at(-1).securityId, "7");
console.log("Paper Trade automation tests passed.");
