"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { defaultPositionalTrendYears, positionalAllocation, positionalFilterKeys, positionalFilters, positionalStages, positionalThresholdKeys, positionalThresholds, positionalTrendYears, type PositionalRow, type PositionalScan } from "@/lib/positional";
import styles from "./PositionalView.module.css";

const price = (value: number) => value.toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const percent = (value: number) => `${value.toFixed(1)}%`;

function MonthlyChart({ row, compact = false }: { row: PositionalRow; compact?: boolean }) {
  const trendStart = row.candles.findIndex(bar => bar.month === row.trendStartMonth);
  const tileStart = Math.min(Math.max(0, row.candles.length - 30), Math.max(0, trendStart));
  const bars = compact ? row.candles.slice(tileStart) : row.candles;
  const width = compact ? 340 : 1100;
  const height = compact ? 165 : 475;
  const right = width - (compact ? 6 : 68);
  const priceBottom = height - (compact ? 47 : 102);
  const volumeBottom = height - 23;
  const gap = (right - 6) / bars.length;
  const x = (index: number) => 6 + (index + 0.5) * gap;
  const emaValues = bars.flatMap(bar => bar.ema10 === undefined ? [] : [bar.ema10]);
  const low = Math.min(...bars.map(bar => bar.low), ...emaValues) * 0.97;
  const high = Math.max(...bars.map(bar => bar.high), ...emaValues) * 1.03;
  const y = (value: number) => 7 + (high - value) / (high - low) * (priceBottom - 7);
  const maxVolume = Math.max(1, ...bars.map(bar => bar.volume));
  const levels = row.levels;
  const baseIndex = bars.findIndex(bar => bar.month === levels?.baseStart);
  const grid = Array.from({ length: 4 }, (_, i) => low + (high - low) * i / 3);
  const labelStep = compact ? Math.max(6, Math.ceil(bars.length / 5)) : 12;
  const bottomVolumeMonth = row.bottomVolume?.month;

  return <span className={`${styles.chart}${compact ? "" : ` ${styles.expandedChart}`}`}>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${row.symbol} monthly candlesticks with 10 EMA and volume`}>
      {grid.map(level => <g key={level}>
        <line x1="0" x2={right} y1={y(level)} y2={y(level)} className={styles.gridline} />
        {!compact && <text x={right + 5} y={y(level) + 3}>{Math.round(level).toLocaleString("en-IN")}</text>}
      </g>)}
      {!compact && levels && [levels.support, levels.resistance].map((level, index) => <line key={index} className={index ? styles.resistance : styles.support}
        x1={x(Math.max(0, baseIndex))} x2={right} y1={y(level)} y2={y(level)}>
        <title>{index ? "Base resistance" : "Base support"} {price(level)}</title>
      </line>)}
      {bars.map((bar, i) => {
        const color = bar.close >= bar.open ? "#10b495" : "#f35b75";
        const volumeHeight = bar.volume / maxVolume * (volumeBottom - priceBottom - 8);
        const bodyWidth = Math.max(1, gap * 0.62);
        return <g key={bar.month}>
          {!compact && <title>{`${bar.month} · O ${price(bar.open)} · H ${price(bar.high)} · L ${price(bar.low)} · C ${price(bar.close)} · EMA ${bar.ema10 === undefined ? "—" : price(bar.ema10)} · Volume ${bar.volume.toLocaleString("en-IN")}`}</title>}
          <line x1={x(i)} x2={x(i)} y1={y(bar.high)} y2={y(bar.low)} stroke={color} />
          <rect x={x(i) - bodyWidth / 2} y={y(Math.max(bar.open, bar.close))} width={bodyWidth}
            height={Math.max(1, Math.abs(y(bar.open) - y(bar.close)))} fill={color} />
          <rect x={x(i) - bodyWidth / 2} y={volumeBottom - volumeHeight} width={bodyWidth} height={volumeHeight}
            fill={bar.month === bottomVolumeMonth ? "#9670fa" : color} opacity={bar.month === bottomVolumeMonth ? 1 : 0.6} />
          {i % labelStep === 0 && i < bars.length - 4 && <text x={x(i)} y={height - 7} textAnchor={i === 0 ? "start" : "middle"}>{bar.month}</text>}
        </g>;
      })}
      <text x={right} y={height - 7} textAnchor="end">{bars.at(-1)?.month}</text>
      <path className={styles.ema} d={bars.map((bar, i) => bar.ema10 === undefined ? "" :
        `${i > 0 && bars[i - 1].ema10 !== undefined ? "L" : "M"}${x(i)},${y(bar.ema10)}`).join(" ")} />
    </svg>
    <span className={styles.legend}><span>Monthly</span><span className={styles.emaKey}>10 EMA</span>{bottomVolumeMonth && <span className={styles.volumeKey}>Bottom volume</span>}{!compact && levels && <><span className={styles.supportKey}>Base support</span><span className={styles.resistanceKey}>Base resistance</span></>}</span>
  </span>;
}

function Metrics({ row, capital }: { row: PositionalRow; capital: number | null }) {
  const size = positionalAllocation(capital ?? 0, row.current.close);
  const metrics = [
    ["Monthly close", price(row.current.close)],
    ["10 EMA / distance", `${price(row.current.ema10!)} / ${percent(row.emaDistancePct)}`],
    [`${row.trendMonths}-month decline`, `−${percent(row.declinePct)} · ${row.lowerCloses}/${row.trendMonths - 1} lower closes`],
    [row.stage === "Clean downtrend" ? `${row.trendMonths}-month low` : "Reversal low", `${price(row.bottom.low)} · ${row.bottom.month}`],
    ["Bottom volume", row.bottomVolume ? `${row.bottomVolume.volumeRatio!.toFixed(2)}× · ${row.bottomVolume.month}` : "—"],
  ];
  const levels = row.levels;
  if (row.stage !== "Clean downtrend") metrics.push(["10 EMA reclaimed", row.reclaim?.month ?? "Awaiting reclaim"]);
  if (levels) metrics.push(
    ["Base", `${levels.baseMonths} mo · ${percent(levels.widthPct)} wide`],
    ["Base period", `${levels.baseStart} to ${levels.baseEnd}`],
    ["Resistance", price(levels.resistance)],
    ["Base support", price(levels.support)],
    ["Close vs resistance", percent(levels.distancePct)],
    ["Close to base support", percent((1 - levels.support / row.current.close) * 100)],
  );
  if (row.breakoutAge) metrics.push(["Consecutive closes above resistance", String(row.breakoutAge)]);
  if (capital !== null) metrics.push(
    ["10% budget", price(size.budget)],
    ["10% sizing at close", `${size.quantity} shares · ${price(size.value)}`],
  );
  return <dl className={styles.metrics}>{metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
export default function PositionalView() {
  const [scan, setScan] = useState<PositionalScan | null>(null);
  const [request, setRequest] = useState({ query: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cash, setCash] = useState("");
  const [selected, setSelected] = useState<PositionalRow | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const capital = cash !== "" && Number.isFinite(Number(cash)) && Number(cash) >= 0 ? Number(cash) : null;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/positional?${request.query}`, { cache: "no-store", signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Positional scan failed.");
        setScan(result);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Positional scan failed.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [request]);

  useEffect(() => {
    if (selected && !dialog.current?.open) dialog.current?.showModal();
  }, [selected]);

  function runScan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const stages = form.getAll("stage");
    const clean = form.has("clean");
    if (!stages.length && !clean) {
      setError("Select Clean Stocks or at least one setup stage.");
      return;
    }
    if (Number(form.get("minBase")) > Number(form.get("maxBase"))) {
      setError("Minimum base months must be at most the maximum.");
      return;
    }
    const query = new URLSearchParams({ stages: stages.join(",") });
    if (clean) query.set("clean", "1");
    for (const key of positionalFilterKeys) if (form.has(key)) query.set(key, "1");
    query.set("trendYears", String(form.get("trendYears")));
    for (const key of positionalThresholdKeys) query.set(key, String(form.get(key) ?? ""));
    setRequest({ query: query.toString() });
  }

  return <section className="research-page">
    <div className="data-toolbar">
      <div><h2>Positional</h2><small>Nifty 500 and Nifty Smallcap 500 · Monthly setups · 3–24 month holding horizon</small></div>
      <button className="primary" form="positional-settings" type="submit" disabled={loading}>{loading ? "Scanning…" : "Run scan"}</button>
    </div>
    <details className={`panel ${styles.controls}`}>
      <summary>Scan settings</summary>
      <form id="positional-settings" onSubmit={runScan}>
        <fieldset className={styles.stages}>
          <legend>Include stocks by pattern</legend>
          <label><input name="clean" type="checkbox" />Clean Stocks</label>
          {positionalStages.map(stage => <label key={stage}><input name="stage" type="checkbox" value={stage} defaultChecked />{stage}</label>)}
        </fieldset>
        <p>The lookback applies to every pattern. Clean Stocks measures through the latest completed month, and setup stages measure into the reversal low. Each of four equal periods must have a lower average close than the one before it.</p>
        <fieldset className={styles.stages}>
          <legend>Require selected conditions</legend>
          {positionalFilterKeys.map(key => <label key={key}><input name={key} type="checkbox" />{positionalFilters[key]}</label>)}
        </fieldset>
        <p>Climax Volume uses the minimum bottom-volume multiple below. Each checked condition must pass.</p>
        <div className={styles.thresholds}>
          <label>Downtrend lookback
            <select className="plain-input" name="trendYears" defaultValue={defaultPositionalTrendYears}>
              {positionalTrendYears.map(years => <option key={years} value={years}>{years === 1 ? "1 year" : `${years} years`}</option>)}
            </select>
          </label>
          {positionalThresholdKeys.map(key => {
            const { label, min, max, step, initial } = positionalThresholds[key];
            return <label key={key}>{label}<input className="plain-input" name={key} type="number" min={min} max={max} step={step} defaultValue={initial} required /></label>;
          })}
        </div>
        <div className={styles.actions}>
          <button className="primary" type="submit" disabled={loading}>Apply and run</button>
          <button className="secondary" type="reset" onClick={() => setError("")}>Reset settings</button>
        </div>
      </form>
    </details>
    {error && <p role="alert">{error}</p>}
    {scan && <p role="status">{scan.rows.length} setups · {scan.screened} of {scan.total} stocks screened · Completed month {scan.month}{scan.latestDate && ` · Data through ${scan.latestDate}`}</p>}
    {scan && !scan.screened && <p>Completed-month data is unavailable. Refresh the market history and run the scan again.</p>}
    {scan && scan.screened > 0 && !scan.rows.length && <p>No stocks meet the monthly setup rules.</p>}
    <div className={styles.tiles}>
      {scan?.rows.map(row => <article className={`panel ${styles.tile}`} key={row.securityId}>
        <button type="button" className={styles.open} aria-label={`Open ${row.symbol} monthly chart`} onClick={() => setSelected(row)}>
          <span className={styles.tileHeader}><strong>{row.symbol}</strong><span className={styles.stage}>{row.stage}</span></span>
          <small>{row.company}</small>
          <MonthlyChart row={row} compact />
        </button>

      </article>)}
    </div>
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="positional-chart-title" onClose={() => setSelected(null)} onClick={event => {
      if (event.target !== event.currentTarget) return;
      const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
        event.currentTarget.close();
      }
    }}>
      {selected && <>
        <header className={styles.popupHeader}>
          <div>
            <h2 id="positional-chart-title">{selected.symbol} <small>{selected.company}</small></h2>
            <div className={styles.popupTags}>
              <span className={styles.stage}>{selected.stage}</span>
              {selected.cleanDowntrend && selected.stage !== "Clean downtrend" && <span className={styles.stage}>Clean downtrend</span>}
              <span>{selected.current.month} · Monthly close</span>
            </div>
          </div>
          <button className="secondary" onClick={() => dialog.current?.close()}>Close</button>
        </header>
        <div className={styles.popupBody}>
          <MonthlyChart row={selected} />
          <Metrics row={selected} capital={capital} />
          <div className={styles.sizing}>
            <label className={styles.cash}>Available capital (INR)
              <input className="plain-input" type="number" min="0" value={cash} placeholder="Enter available cash" onChange={e => setCash(e.target.value)} />
            </label>
            <p>Position size uses 10% of available capital, rounded down to whole shares at the monthly close.</p>
          </div>
        </div>
      </>}
    </dialog>
  </section>;
}
