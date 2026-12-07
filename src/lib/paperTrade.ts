export const MAX_PAPER_POSITIONS = 5;
export const MAX_PAPER_ALLOCATION_PERCENT = 20;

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
  Math.round((price - trade.entry) * trade.quantity * 100) / 100;

export const isAutomatedPaperTrade = (id: string) => id[14] === "8";

export const paperTarget = (trade: Pick<PaperTrade, "entry" | "stop">) =>
  (Math.round(trade.entry * 100) * 6 - Math.round(trade.stop * 100) * 5) / 100;

export function paperExitTrigger(trade: Pick<PaperTrade, "entry" | "stop">, price: number) {
  if (price <= trade.stop) return "Stop loss";
  if (price >= paperTarget(trade)) return "5R target";
}
