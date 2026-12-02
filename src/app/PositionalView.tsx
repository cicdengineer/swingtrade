"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { defaultPositionalTrendYears, positionalAllocation, positionalFilterKeys, positionalFilters, positionalStages, positionalThresholdKeys, positionalThresholds, positionalTrendYears, type PositionalRow, type PositionalScan } from "@/lib/positional";
import type { EarningsEvent } from "@/lib/earnings";
import { EarningsMarkers, useEarnings } from "./EarningsMarkers";
import styles from "./PositionalView.module.css";

const price = (value: number) => value.toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const percent = (value: number) => `${value.toFixed(1)}%`;
const currentPriceLabel = (row: PositionalRow) => row.current.inProgress ? "Month-to-date price" : "Monthly close";

function MonthlyChart({ row, events, compact = false }: { row: PositionalRow; events?: EarningsEvent[]; compact?: boolean }) {
  const trendStart = row.candles.findIndex(bar => bar.month === row.trendStartMonth);
  const tileStart = Math.min(Math.max(0, row.candles.length - 30), Math.max(0, trendStart));
  const bars = compact ? row.candles.slice(tileStart) : row.candles;
  const width = compact ? 340 : 1100;
  const priceHeight = compact ? 120 : 350;
  const volumeHeight = compact ? 38 : 82;
  const volumeBottom = volumeHeight - (compact ? 12 : 22);
  const right = width - (compact ? 6 : 68);
  const gap = (right - 6) / bars.length;
  const x = (index: number) => 6 + (index + 0.5) * gap;
  const emaValues = bars.flatMap(bar => bar.ema10 === undefined ? [] : [bar.ema10]);
  const low = Math.min(...bars.map(bar => bar.low), ...emaValues) * 0.97;
  const high = Math.max(...bars.map(bar => bar.high), ...emaValues) * 1.03;
  const y = (value: number) => 7 + (high - value) / (high - low) * (priceHeight - 15);
  const maxVolume = Math.max(1, ...bars.map(bar => bar.volume));
  const levels = row.levels;
  const baseIndex = bars.findIndex(bar => bar.month === levels?.baseStart);
  const grid = Array.from({ length: 4 }, (_, i) => low + (high - low) * i / 3);
  const labelStep = compact ? Math.max(6, Math.ceil(bars.length / 5)) : 12;
  const bodyWidth = Math.max(1, gap * 0.58);

  return <span className={`${styles.chart}${compact ? "" : ` ${styles.expandedChart}`}`}>
    <span className={styles.plot}>
      <span className={styles.legend}>
        <span className={styles.candleKey}>Monthly candles</span><span className={styles.emaKey}>10 EMA</span>
        {row.current.inProgress && <span className={styles.emaKey}>MTD candle</span>}
        {!compact && levels && <><span className={styles.supportKey}>Base support</span><span className={styles.resistanceKey}>Base resistance</span></>}
        <span className={styles.highVolumeKey}>High volume</span><span className={styles.lowVolumeKey}>Low volume</span>
      </span>
      <svg viewBox={`0 0 ${width} ${priceHeight}`} role="img" aria-label={`${row.symbol} monthly candlesticks with 10 EMA`}>
        {grid.map(level => <g key={level}>
          <line x1="0" x2={right} y1={y(level)} y2={y(level)} className={styles.gridline} />
          {!compact && <text x={right + 5} y={y(level) + 3}>{Math.round(level).toLocaleString("en-IN")}</text>}
        </g>)}
        {!compact && levels && [levels.support, levels.resistance].map((level, index) => <line key={index} className={index ? styles.resistance : styles.support}
          x1={x(Math.max(0, baseIndex))} x2={right} y1={y(level)} y2={y(level)}>
          <title>{index ? "Base resistance" : "Base support"} {price(level)}</title>
        </line>)}
        {bars.map((bar, i) => {
          const color = bar.close >= bar.open ? "var(--positional-up)" : "var(--positional-down)";
          return <g key={bar.month}>
            {!compact && <title>{`${bar.month}${bar.inProgress ? ` MTD through ${bar.trade_date}` : ""} · O ${price(bar.open)} · H ${price(bar.high)} · L ${price(bar.low)} · C ${price(bar.close)} · EMA ${bar.ema10 === undefined ? "—" : price(bar.ema10)} · Volume ${bar.volume.toLocaleString("en-IN")}`}</title>}
            <line x1={x(i)} x2={x(i)} y1={y(bar.high)} y2={y(bar.low)} stroke={color} />
            <rect x={x(i) - bodyWidth / 2} y={y(Math.max(bar.open, bar.close))} width={bodyWidth}
              height={Math.max(1, Math.abs(y(bar.open) - y(bar.close)))} fill={color}
              stroke={bar.inProgress ? "#e6a11d" : undefined} />
          </g>;
        })}
        <path className={styles.ema} d={bars.map((bar, i) => bar.ema10 === undefined ? "" :
          `${i > 0 && bars[i - 1].ema10 !== undefined ? "L" : "M"}${x(i)},${y(bar.ema10)}`).join(" ")} />
      </svg>
      <EarningsMarkers events={events} history={row.candles} visible={bars} monthly candles interactive={!compact}
        leftPaddingPct={6 / width * 100} rightPaddingPct={(width - right) / width * 100} />
      <svg className={styles.volume} viewBox={`0 0 ${width} ${volumeHeight}`} role="img" aria-label="Monthly volume">
        <line x1="6" x2={right} y1="1" y2="1" className={styles.gridline} />
        {bars.map((bar, i) => {
          const ratio = bar.volumeRatio;
          const color = ratio !== undefined && ratio >= 1.5 ? "var(--positional-high-volume)"
            : ratio !== undefined && ratio <= 0.3 ? "var(--positional-low-volume)"
            : bar.close >= bar.open ? "var(--positional-up)" : "var(--positional-down)";
          const barHeight = bar.volume / maxVolume * (volumeBottom - 5);
          return <g key={bar.month}>
            {!compact && <title>{`${bar.month} · ${bar.volume.toLocaleString("en-IN")} shares${ratio === undefined ? "" : ` · ${ratio.toFixed(2)}× prior six-month average`}`}</title>}
            <rect x={x(i) - bodyWidth / 2} y={volumeBottom - barHeight} width={bodyWidth} height={barHeight} fill={color} rx="1" />
            {i % labelStep === 0 && i < bars.length - 4 && <text x={x(i)} y={volumeHeight - 3} textAnchor={i === 0 ? "start" : "middle"}>{bar.month}</text>}
          </g>;
        })}
        <text x={right} y={volumeHeight - 3} textAnchor="end">{bars.at(-1)?.month}</text>
      </svg>
    </span>
  </span>;
}

function PositionalSizingTile({ row, cash, capital, onCashChange }: {
  row: PositionalRow; cash: string; capital: number | null; onCashChange: (value: string) => void;
}) {
  const size = positionalAllocation(capital ?? 0, row.current.close);
  return <div className={styles.sizing}>
    <div className="entry-sizing-tile good">
      <div>
        <span>Flat 10% sizing</span>
        <strong>{capital === null ? "—" : `${size.quantity.toLocaleString("en-IN")} qty`}</strong>
        <small className="entry-value">{capital === null ? "Enter available capital" : price(size.value)}</small>
      </div>
      <div>
        <span>{currentPriceLabel(row)}</span>
        <b>{price(row.current.close)}</b>
        {capital !== null && <small className="entry-value">Budget {price(size.budget)}</small>}
      </div>
    </div>
    <label className={styles.cash}>Available capital (INR)
      <input className="plain-input" type="number" min="0" value={cash} placeholder="Enter available cash" onChange={e => onCashChange(e.target.value)} />
    </label>
  </div>;
}

function DailyChart({ row }: { row: PositionalRow }) {
  const { candles, flag, catchup, swingHigh } = row.daily;
  const last = candles.at(-1);
  if (!last) return <p>Daily history is unavailable.</p>;
  const low = Math.min(...candles.map(bar => Math.min(bar.low, bar.ema10 ?? bar.low)), flag?.boundaries.lowerEnd ?? Infinity, flag?.boundaries.lowerStart ?? Infinity);
  const high = Math.max(...candles.map(bar => Math.max(bar.high, bar.ema10 ?? bar.high)), flag?.boundaries.upperEnd ?? 0, flag?.boundaries.upperStart ?? 0);
  const gap = 1010 / candles.length;
  const x = (index: number) => 10 + (index + 0.5) * gap;
  const y = (value: number) => 310 - (value - low) / (high - low || 1) * 290;
  const dateX = (date: string) => x(candles.findIndex(bar => bar.trade_date === date));
  const bounds = flag?.boundaries;
  const catchupBar = catchup && candles.find(bar => bar.trade_date === catchup.date);
  const breakoutBar = flag?.status === "breakout" && candles.find(bar => bar.trade_date === flag.date);
  const maxVolume = Math.max(1, ...candles.map(bar => bar.volume));

  return <>
    <p className={styles.dailySignals}>
      <span className={flag ? styles.stage : undefined}>{flag ? `Bullish flag · ${flag.status === "breakout" ? "Breakout" : "Setup"} · ${flag.date}${flag.provisional ? " · provisional" : ""}` : "No bullish flag in the past month"}</span>
      <span className={catchup ? styles.stage : undefined}>{catchup ? `10 EMA Catchup · ${catchup.gapPct.toFixed(1)}% above EMA${catchup.provisional ? " · provisional" : ""}` : "No 10 EMA Catchup on the latest candle"}</span>
    </p>
    <div className={`${styles.chart} ${styles.expandedChart}`}>
      <div className={styles.plot}>
        <div className={styles.legend}><span className={styles.candleKey}>Daily candles</span><span className={styles.emaKey}>10 EMA</span><span className={styles.candleKey}>Volume</span>
          {swingHigh && <span className={styles.swingHighKey}>Previous swing high {price(swingHigh.price)}</span>}
        </div>
        <svg viewBox="0 0 1100 386" role="img" aria-label={`${row.symbol} daily candlesticks, volume, and 10 EMA`}>
          {Array.from({ length: 4 }, (_, index) => {
            const level = low + (high - low) * index / 3;
            return <g key={index}><line x1="10" x2="1020" y1={y(level)} y2={y(level)} className={styles.gridline} />
              <text x="1026" y={y(level) + 4}>{price(level)}</text></g>;
          })}
          {candles.map((bar, index) => {
            const color = bar.close >= bar.open ? "var(--positional-up)" : "var(--positional-down)";
            const volumeHeight = bar.volume / maxVolume * 40;
            return <g key={bar.trade_date}>
              <title>{`${bar.trade_date}${bar.is_provisional ? " · provisional" : ""} · O ${price(bar.open)} · H ${price(bar.high)} · L ${price(bar.low)} · C ${price(bar.close)} · Volume ${bar.volume.toLocaleString("en-IN")}`}</title>
              <line x1={x(index)} x2={x(index)} y1={y(bar.high)} y2={y(bar.low)} stroke={color} />
              <rect x={x(index) - gap * 0.3} y={y(Math.max(bar.open, bar.close))} width={gap * 0.6}
                height={Math.max(1, Math.abs(y(bar.open) - y(bar.close)))} fill={color} stroke={bar.is_provisional ? "#e6a11d" : undefined} />
              <rect x={x(index) - gap * 0.3} y={365 - volumeHeight} width={gap * 0.6} height={volumeHeight} fill={color} />
              {index % 12 === 0 && index < candles.length - 5 && <text x={x(index)} y="383" textAnchor={index === 0 ? "start" : "middle"}>{bar.trade_date}</text>}
            </g>;
          })}
          <text x="1020" y="383" textAnchor="end">{last.trade_date}{last.is_provisional && " · provisional"}</text>
          <polyline className={styles.ema} points={candles.flatMap((bar, index) => bar.ema10 === undefined ? [] : [`${x(index)},${y(bar.ema10)}`]).join(" ")} />
          {swingHigh && <line x1={dateX(swingHigh.date)} x2="1020" y1={y(swingHigh.price)} y2={y(swingHigh.price)} className={styles.swingHighLine}>
            <title>{`Previous daily swing high · ${swingHigh.date} · ${price(swingHigh.price)}`}</title>
          </line>}
          {bounds && <g className={styles.flagLines}>
            <line x1={dateX(bounds.startDate)} y1={y(bounds.upperStart)} x2={dateX(bounds.endDate)} y2={y(bounds.upperEnd)} />
            <line x1={dateX(bounds.startDate)} y1={y(bounds.lowerStart)} x2={dateX(bounds.endDate)} y2={y(bounds.lowerEnd)} />
          </g>}
          {breakoutBar && <circle cx={dateX(breakoutBar.trade_date)} cy={y(breakoutBar.close)} r="5" className={styles.flagLines} fill="none"><title>Flag breakout</title></circle>}
          {catchupBar && catchupBar.ema10 !== undefined && <circle cx={dateX(catchupBar.trade_date)} cy={y(catchupBar.ema10)} r="6" className={styles.ema}><title>10 EMA Catchup</title></circle>}
        </svg>
      </div>
    </div>
  </>;
}
function Metrics({ row }: { row: PositionalRow }) {
  const metrics = [
    [currentPriceLabel(row), price(row.current.close)],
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
    ["Price vs resistance", percent(levels.distancePct)],
    ["Price to base support", percent((1 - levels.support / row.current.close) * 100)],
  );
  if (row.breakoutAge) metrics.push(["Consecutive candles above resistance", String(row.breakoutAge)]);
  return <dl className={styles.metrics}>{metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
export default function PositionalView() {
  const [scan, setScan] = useState<PositionalScan | null>(null);
  const [request, setRequest] = useState({ query: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cash, setCash] = useState("");
  const [selected, setSelected] = useState<PositionalRow | null>(null);
  const [timeframe, setTimeframe] = useState<"monthly" | "daily">("monthly");
  const [flagOnly, setFlagOnly] = useState(false);
  const [catchupOnly, setCatchupOnly] = useState(false);
  const visibleRows = scan?.rows.filter(row => (!flagOnly || row.daily.flag) && (!catchupOnly || row.daily.catchup));
  const { results: earnings, unavailable: earningsUnavailable } = useEarnings(true);
  const dialog = useRef<HTMLDialogElement>(null);
  const capital = cash !== "" && Number.isFinite(Number(cash)) && Number(cash) >= 0 ? Number(cash) : null;

  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function load(manual: boolean) {
      if (manual) setLoading(true);
      setError("");
      let delay = 60_000;
      try {
        const response = await fetch(`/api/positional?${request.query}`, { cache: "no-store", signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Positional scan failed.");
        if (controller.signal.aborted) return;
        const data: PositionalScan = result;
        delay = data.refreshAfterMs;
        setScan(result);
        setSelected(previous => previous
          ? data.rows.find(row => row.securityId === previous.securityId) ?? null
          : null);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Positional scan failed.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = window.setTimeout(() => void load(false), delay);
        }
      }
    }
    void load(true);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [request]);

  useEffect(() => {
    if (selected && !dialog.current?.open) dialog.current?.showModal();
    if (!selected && dialog.current?.open) dialog.current.close();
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
        <p>Clean Stocks measures through the latest available candle, including the open month. Setup stages measure into the reversal low. Each of four equal periods must have a lower average close than the one before it.</p>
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
    <fieldset className={`${styles.stages} ${styles.dailyFilters}`}>
      <legend>Daily chart filters</legend>
      <label><input type="checkbox" checked={flagOnly} onChange={event => setFlagOnly(event.target.checked)} /> Bullish flag in the past month</label>
      <label><input type="checkbox" checked={catchupOnly} onChange={event => setCatchupOnly(event.target.checked)} /> 10 EMA Catchup</label>
    </fieldset>
    {scan && <p role="status">{visibleRows?.length} setups{(flagOnly || catchupOnly) && ` of ${scan.rows.length} monthly matches`} · {scan.screened} of {scan.total} stocks screened · Scan month {scan.month}{scan.latestDate && ` · Data through ${scan.latestDate}`}{scan.live && " · Live quotes included"}</p>}
    {scan && !scan.screened && <p>Recent monthly data is unavailable. Refresh the market history and run the scan again.</p>}
    {scan && scan.screened > 0 && !scan.rows.length && <p>No stocks meet the monthly setup rules.</p>}
    {!!scan?.rows.length && !visibleRows?.length && <p>No monthly setups match the selected daily filters.</p>}
    <div className={styles.tiles}>
      {visibleRows?.map(row => <article className={`panel ${styles.tile}`} key={row.securityId}>
        <button type="button" className={styles.open} aria-label={`Open ${row.symbol} monthly chart`} onClick={() => { setTimeframe("monthly"); setSelected(row); }}>
          <span className={styles.tileHeader}><strong>{row.symbol}</strong><span className={styles.stage}>{row.stage}</span></span>
          <small>{row.company}</small>
          <MonthlyChart row={row} events={earnings[row.symbol.toUpperCase()]} compact />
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
              <span>{selected.current.month} · {selected.current.inProgress ? `In progress through ${selected.current.trade_date}` : "Monthly close"}</span>
            </div>
          </div>
          <button className="secondary" onClick={() => dialog.current?.close()}>Close</button>
        </header>
        <div className={styles.popupBody}>
          <PositionalSizingTile row={selected} cash={cash} capital={capital} onCashChange={setCash} />
          <div className={styles.chartShell}>
            <div className={`chart-toolbar ${styles.chartToolbar}`}>
              <div><p className="eyebrow">{timeframe === "monthly" ? "Monthly chart" : "Daily chart"}</p>
                {timeframe === "monthly" && <span>10 EMA · Volume vs. the prior six completed months</span>}</div>
              <div className={styles.chartActions}>
                <div role="group" aria-label="Chart timeframe" className={styles.chartActions}>
                  <button type="button" className="secondary compact" aria-pressed={timeframe === "monthly"} onClick={() => setTimeframe("monthly")}>Monthly</button>
                  <button type="button" className="secondary compact" aria-pressed={timeframe === "daily"} onClick={() => setTimeframe("daily")}>Daily</button>
                </div>
                <a className="secondary compact tradingview-link" href={`https://in.tradingview.com/chart/?symbol=${encodeURIComponent(`NSE:${selected.symbol}`)}&interval=${timeframe === "monthly" ? "1M" : "1D"}`} target="_blank" rel="noreferrer">↗ TradingView</a>
              </div>
            </div>
            {timeframe === "monthly" ? <MonthlyChart row={selected} events={earnings[selected.symbol.toUpperCase()]} /> : <DailyChart row={selected} />}
          </div>
          {timeframe === "monthly" && <>
            {earningsUnavailable && <p className={styles.chartNote}>NSE earnings markers are temporarily unavailable.</p>}
            <Metrics row={selected} />
          </>}
        </div>
      </>}
    </dialog>
  </section>;
}
