// Portfolio and Screener use the same 14/14/3/3 Wilder StochRSI calculation as the scan.
export function chartStochDValues(closes: number[]) {
  const rsi: Array<number | undefined> = Array(closes.length).fill(undefined);
  if (closes.length <= 14) return rsi;
  let gain = 0;
  let loss = 0;
  for (let index = 1; index <= 14; index += 1) {
    const change = closes[index] - closes[index - 1];
    gain += Math.max(change, 0);
    loss += Math.max(-change, 0);
  }
  let averageGain = gain / 14;
  let averageLoss = loss / 14;
  rsi[14] = averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);
  for (let index = 15; index < closes.length; index += 1) {
    const change = closes[index] - closes[index - 1];
    averageGain = (averageGain * 13 + Math.max(change, 0)) / 14;
    averageLoss = (averageLoss * 13 + Math.max(-change, 0)) / 14;
    rsi[index] = averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);
  }
  const rawK = rsi.map((value, index) => {
    if (value === undefined || index < 27) return undefined;
    const window = rsi.slice(index - 13, index + 1) as number[];
    const low = Math.min(...window);
    const high = Math.max(...window);
    return high === low ? 0 : ((value - low) / (high - low)) * 100;
  });
  const smooth = (values: Array<number | undefined>) => values.map((_, index) => {
    if (index < 2) return undefined;
    const window = values.slice(index - 2, index + 1);
    return window.every((value) => value !== undefined) ? (window as number[]).reduce((sum, value) => sum + value, 0) / 3 : undefined;
  });
  return smooth(smooth(rawK));
}

export const isStoch98 = (value: number | undefined) => value !== undefined && value > 98;

export function liveChartStochD(closesBeforeSession: number[], liveClose: number) {
  return chartStochDValues([...closesBeforeSession, liveClose]).at(-1);
}
