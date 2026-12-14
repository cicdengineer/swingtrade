type StochHLPoint = {
  close: number;
  daily_stoch_d?: number;
};

export function findStochHLPeak<Point extends StochHLPoint>(rows: readonly Point[]): Point | undefined {
  let peak: (Point & { daily_stoch_d: number }) | undefined;
  let trough: { d: number; close: number } | undefined;
  let inOverboughtZone = false;

  for (const point of rows) {
    const { close, daily_stoch_d: d } = point;
    if (d === undefined || !Number.isFinite(d)) continue;

    if (d > 80) {
      if (!inOverboughtZone || !peak || d > peak.daily_stoch_d) peak = { ...point, daily_stoch_d: d };
      trough = undefined;
    } else if (peak && d < 20 && (!trough || d < trough.d)) {
      trough = { d, close };
    }

    inOverboughtZone = d > 80;
  }

  if (!peak || !trough || !Number.isFinite(rows.at(-1)?.daily_stoch_d)) return;
  if (!Number.isFinite(peak.close) || !Number.isFinite(trough.close) || peak.close <= 0) return;

  // Round the percentage to keep floating-point noise out of the strict 3% comparison.
  const changePct = ((trough.close - peak.close) / peak.close) * 100;
  return Number(changePct.toFixed(10)) > -3 ? peak : undefined;
}

export function matchesStochHL(rows: readonly StochHLPoint[], currentPrice?: number): boolean {
  const peak = findStochHLPeak(rows);
  return peak !== undefined && (currentPrice === undefined || (Number.isFinite(currentPrice) && currentPrice >= peak.close));
}
