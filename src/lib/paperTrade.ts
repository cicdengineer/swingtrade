export const MAX_PAPER_POSITIONS = 5;
export const MAX_PAPER_ALLOCATION_PERCENT = 20;

export type PaperStrategy = "stoch98" | "early-volume";

export const EARLY_VOLUME_RATIO = 0.3;
export const EARLY_VOLUME_ENTRY_END = "09:45:00";
export const EARLY_VOLUME_EXIT_TIME = "15:15:00";
export const paperSide = (trade: Pick<PaperTrade, "entry" | "stop">) =>
  trade.stop > trade.entry ? "Short" : "Long";

export type PaperTrade = {
  id: string;
  securityId: string;
  symbol: string;
  entry: number;
  stop: number;
  quantity: number;
  capital: number;
  riskPercent: number;
  openedAt: string;
  exitPrice: number | null;
  closedAt: string | null;
};

export const paperPnl = (trade: PaperTrade, price: number) =>
  Math.round((price - trade.entry) * (paperSide(trade) === "Short" ? -1 : 1) * trade.quantity * 100) / 100;

export const isAutomatedPaperTrade = (id: string) => id[14] === "8";

export const paperTarget = (trade: Pick<PaperTrade, "entry" | "stop">) =>
  (Math.round(trade.entry * 100) * 6 - Math.round(trade.stop * 100) * 5) / 100;

export function paperExitTrigger(trade: Pick<PaperTrade, "entry" | "stop">, price: number) {
  const direction = paperSide(trade) === "Short" ? -1 : 1;
  if ((price - trade.stop) * direction <= 0) return "Stop loss";
  if ((price - paperTarget(trade)) * direction >= 0) return "5R target";
}
