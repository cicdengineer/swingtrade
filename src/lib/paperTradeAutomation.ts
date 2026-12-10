import "server-only";
import { createHash } from "node:crypto";
import { liveChartStochD, isStoch98 } from "./chartStochRsi";
import { dhanLiveFeed } from "./dhanLiveFeed";
import { loadEarlyVolumeCandidates } from "./earlyVolumePaperCandidates";
import { positionSizingFromStop, type EntrySizingSettings } from "./entrySizing";
import { getIndiaTradingDate, getIntradayData, getLatestTradingSessionDate, isNseBusinessDay } from "./historicalDataService";
import { EARLY_VOLUME_ENTRY_END, EARLY_VOLUME_EXIT_TIME, EARLY_VOLUME_RATIO, isAutomatedPaperTrade, MAX_PAPER_ALLOCATION_PERCENT, MAX_PAPER_POSITIONS, paperExitTrigger, paperTarget, type PaperStrategy, type PaperTrade } from "./paperTrade";
import { closePaperTrade, listPaperTrades, openPaperTrade } from "./paperTradeStore";
import { runThirtyInThirtyScreener } from "./thirtyInThirtyScreenerService";
import { getTradingSettings } from "./tradeManagementStore";

type Tick = ReturnType<typeof dhanLiveFeed.getSnapshot>[number];

function tradeId(strategy: PaperStrategy, session: string, securityId: string) {
  // Version 8 IDs identify automated positions and make same-day entries idempotent.
  const hash = createHash("sha256").update(`paper-${strategy}:${session}:${securityId}`).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

const quotePrice = (price: number) => Math.round(price * 100) / 100;

function startWorker(strategy: PaperStrategy) {
  const early = strategy === "early-volume";
  let entryEnd = 0;
  let exitTime = 0;
  let nextRecovery = 0;
  let earlyCandidates = new Map<string, { symbol: string; averageVolume: number; matches: (price: number) => boolean }>();
  let session = "";
  let opensAt = 0;
  let closesAt = 0;
  let screenerUpdatedAt = 0;
  let settings: EntrySizingSettings | undefined;
  let refreshing = false;
  let ledgerReady = false;
  let revision = 0;
  const enteredToday = new Set<string>();
  const open = new Map<string, PaperTrade>();
  const writing = new Map<string, Promise<boolean>>();
  const exiting = new Set<string>();
  const triggeredExits = new Map<string, { trade: PaperTrade; price: number; closedAt: string }>();
  let candidates = new Map<string, { symbol: string; closes: number[] }>();

  function saveExit(id: string) {
    const exit = triggeredExits.get(id);
    if (!exit || exiting.has(id)) return;
    exiting.add(id);
    void (writing.get(id) ?? Promise.resolve(true)).then(async inserted => {
      if (inserted) await closePaperTrade(exit.trade.id, exit.price, exit.closedAt, strategy);
      triggeredExits.delete(id);
      if (open.get(id)?.id === exit.trade.id) open.delete(id);
    }).catch(error => console.error("Paper trade exit failed", error))
      .finally(() => { revision++; exiting.delete(id); });
  }

  function processTick(tick: Tick) {
    const now = Date.now();
    const tradedAt = (tick.lastTradeTime ?? 0) * 1000;
    if (!ledgerReady || now < opensAt || (!early && now >= closesAt) || tradedAt < opensAt || tradedAt >= closesAt ||
        tradedAt > now || now - tradedAt > 45_000 || now - tick.receivedAt > 45_000) return;

    const id = tick.securityId;
    const price = quotePrice(tick.ltp);
    if (!Number.isFinite(price) || price <= 0) return;
    const position = open.get(id);
    if (position) {
      const cutoff = Date.parse(`${getIndiaTradingDate(new Date(position.openedAt))}T${EARLY_VOLUME_EXIT_TIME}+05:30`);
      if (!isAutomatedPaperTrade(position.id) || tradedAt < Date.parse(position.openedAt) || triggeredExits.has(id)) return;
      if (early && tradedAt >= cutoff + 90_000) return;
      if (!(early && tradedAt >= cutoff) && !paperExitTrigger(position, price)) return;
      triggeredExits.set(id, { trade: position, price, closedAt: new Date(tradedAt).toISOString() });
      saveExit(id);
      return;
    }

    if (early && (now >= entryEnd || tradedAt >= entryEnd)) return;
    if (!settings || open.size >= MAX_PAPER_POSITIONS || enteredToday.has(id) || writing.has(id) || triggeredExits.has(id) ||
        tick.dayQuoteTradeTime !== tick.lastTradeTime || !tick.dayLow) return;
    const candidate = early ? earlyCandidates.get(id) : candidates.get(id);
    if (!candidate) return;
    let side: "Long" | "Short" = "Long";
    if (early) {
      const signal = earlyCandidates.get(id)!;
      const dayOpen = quotePrice(tick.dayOpen ?? 0);
      if (!dayOpen || price === dayOpen || (tick.volume ?? 0) < signal.averageVolume * EARLY_VOLUME_RATIO || !signal.matches(price)) return;
      if (price < dayOpen) side = "Short";
    } else {
      const stochD = liveChartStochD(candidates.get(id)!.closes, tick.ltp);
      if (!isStoch98(stochD) || stochD !== 100) return;
    }
    const stop = quotePrice(side === "Short" ? tick.dayHigh ?? 0 : tick.dayLow);
    const sizing = positionSizingFromStop(price, stop, settings, side);
    if (early && paperTarget({ entry: price, stop }) <= 0) return;
    const allocationPaise = Math.floor(settings.totalCapital * MAX_PAPER_ALLOCATION_PERCENT);
    const quantity = Math.min(sizing.quantity, Math.floor(allocationPaise / Math.round(price * 100)));
    if (!sizing.valid || !Number.isSafeInteger(quantity) || quantity < 1) return;

    const trade: PaperTrade = {
      id: tradeId(strategy, session, id), securityId: id, symbol: candidate.symbol,
      entry: price, stop, quantity, capital: settings.totalCapital, riskPercent: settings.riskPercent,
      openedAt: new Date(tradedAt).toISOString(), exitPrice: null, closedAt: null,
    };
    open.set(id, trade);
    enteredToday.add(id);
    const write = openPaperTrade(trade, strategy);
    writing.set(id, write);
    void write.then(inserted => {
      if (!inserted) {
        open.delete(id);
        ledgerReady = false;
      }
    }).catch(error => {
      open.delete(id);
      triggeredExits.delete(id);
      enteredToday.delete(id);
      ledgerReady = false;
      console.error("Paper trade entry failed", error);
    }).finally(() => { revision++; writing.delete(id); });
  }

  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
      triggeredExits.forEach((_, id) => saveExit(id));
      const now = new Date();
      const today = getIndiaTradingDate(now);
      if (today !== session) {
        session = today;
        opensAt = Date.parse(`${today}T09:15:00+05:30`);
        closesAt = isNseBusinessDay(today) ? Date.parse(`${today}T15:30:00+05:30`) : opensAt;
        ledgerReady = false;
        screenerUpdatedAt = 0;
        candidates.clear();
        earlyCandidates.clear();
        entryEnd = Math.min(closesAt, Date.parse(`${today}T${EARLY_VOLUME_ENTRY_END}+05:30`));
        exitTime = Date.parse(`${today}T${EARLY_VOLUME_EXIT_TIME}+05:30`);
        enteredToday.clear();
        open.clear();
      }
      if (!early && (+now < opensAt || +now >= closesAt)) return;
      const readRevision = revision;
      const trades = await listPaperTrades(strategy);
      if (revision === readRevision && !writing.size && !exiting.size) {
        open.clear();
        enteredToday.clear();
        for (const trade of trades) {
          if (trade.closedAt === null && (!open.has(trade.securityId) || isAutomatedPaperTrade(trade.id))) {
            open.set(trade.securityId, trade);
          }
          if (isAutomatedPaperTrade(trade.id) && getIndiaTradingDate(new Date(trade.openedAt)) === today) {
            enteredToday.add(trade.securityId);
          }
        }
        ledgerReady = true;
      }
      const openIds = [...open.keys()];
      if (openIds.length) {
        dhanLiveFeed.subscribe(openIds);
        dhanLiveFeed.getSnapshot(openIds).forEach(processTick);
      }

      if (early) {
        if (+now >= nextRecovery && (+now >= exitTime + 90_000 || [...open.values()].some(trade => getIndiaTradingDate(new Date(trade.openedAt)) < today))) {
          nextRecovery = +now + 60_000;
          await Promise.all([...open.values()].filter(trade => {
            const date = getIndiaTradingDate(new Date(trade.openedAt));
            return (date < today || +now >= exitTime + 90_000) && !triggeredExits.has(trade.securityId);
          }).map(async trade => {
            const id = trade.securityId;
            const cutoff = Date.parse(`${getIndiaTradingDate(new Date(trade.openedAt))}T${EARLY_VOLUME_EXIT_TIME}+05:30`);
            const days = Math.ceil((+now - cutoff) / 86_400_000) + 1;
            const bars = await getIntradayData(id, 1, days);
            const bar = bars.find(row => {
              const time = Date.parse(row.date);
              return time >= cutoff && time < cutoff + 15 * 60_000 && Number.isFinite(row.open) && row.open > 0;
            });
            if (!bar || open.get(id)?.id !== trade.id || triggeredExits.has(id)) return;
            triggeredExits.set(id, { trade, price: quotePrice(bar.open), closedAt: bar.date });
            saveExit(id);
          }).map(recovery => recovery.catch(error => console.error("Early Vol time-exit recovery failed", error))));
        }
        if (+now >= opensAt - 60_000 && +now < entryEnd && +now - screenerUpdatedAt >= 60_000) {
          [earlyCandidates, settings] = await Promise.all([
            loadEarlyVolumeCandidates(today, getLatestTradingSessionDate(now)), getTradingSettings(),
          ]);
          screenerUpdatedAt = +now;
          const ids = [...earlyCandidates.keys()];
          dhanLiveFeed.subscribe(ids);
          dhanLiveFeed.getSnapshot(ids).sort((a, b) => (a.lastTradeTime ?? 0) - (b.lastTradeTime ?? 0)).forEach(processTick);
        }
        return;
      }

      if (+now - screenerUpdatedAt >= 60_000) {
        const [scan, nextSettings] = await Promise.all([
          runThirtyInThirtyScreener({ universe: "ALL", showAll: true }),
          getTradingSettings(),
        ]);
        const previousSession = getLatestTradingSessionDate(now);
        candidates = new Map(scan.results.flatMap(row => {
          const last = row.recent.at(-1);
          if (!last || last.trade_date < previousSession || last.trade_date > today ||
              (last.trade_date === today && !last.is_provisional)) return [];
          const history = last.trade_date === today ? row.recent.slice(0, -1) : row.recent;
          return [[row.security_id, { symbol: row.symbol, closes: history.map(candle => candle.close) }] as const];
        }));
        const ids = [...candidates.keys()];
        settings = nextSettings;
        screenerUpdatedAt = +now;
        if (ids.length) {
          dhanLiveFeed.subscribe(ids);
          dhanLiveFeed.getSnapshot(ids).forEach(processTick);
        }
      }
    } catch (error) {
      console.error("Paper trade automation refresh failed", error);
    } finally {
      refreshing = false;
    }
  }

  dhanLiveFeed.addListener(processTick);
  void refresh();
  return setInterval(() => void refresh(), 10_000);
}

export function startPaperTradeAutomation() {
  const state = globalThis as typeof globalThis & { __paperTradeTimer?: ReturnType<typeof setInterval> };
  state.__paperTradeTimer ??= startWorker("stoch98");
  state.__paperTradeTimer.unref();
}

export function startEarlyVolumePaperTradeAutomation() {
  const state = globalThis as typeof globalThis & { __earlyVolumePaperTimer?: ReturnType<typeof setInterval> };
  state.__earlyVolumePaperTimer ??= startWorker("early-volume");
  state.__earlyVolumePaperTimer.unref();
}
