// Hand-rolled SVG charts for MR-3's actual shapes (3-bar rollup, 12-month trend).
// Replaces recharts; see docs/03-recharts-removal-plan.md.

import { useEffect, useRef, useState } from "react";

// Tailwind's `@theme inline` inlines --color-* into utilities and emits no
// custom property, so the theme's real variables are --approved / --pending /
// --disapproved (index.css, with dark-mode values).
const fillFor = (key: string) => `var(--${key})`;

/** Round a value up to a friendly axis maximum (1, 2, 2.5, 5 × 10ⁿ). */
function niceMax(v: number) {
  if (v <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5].find((s) => v <= s * mag) ?? 10;
  return step * mag;
}

const TICKS = [0, 0.25, 0.5, 0.75, 1];

/** Tick values that never repeat: small maxima get integer ticks, large ones get quarters. */
function tickValues(max: number): number[] {
  if (max <= 4) return Array.from({ length: max + 1 }, (_, i) => i);
  return TICKS.map((f) => Math.round(max * f));
}

/** One muted line shown in place of a chart when there is nothing to draw. */
function ChartEmpty() {
  return (
    <p className="px-6 py-10 text-center text-sm text-muted-foreground" role="status">
      Nothing to chart yet. This fills in as documents are registered.
    </p>
  );
}

/** Rounded-top bar; `r` degrades safely for short or zero-height bars. */
function barPath(x: number, y: number, w: number, h: number, r = 4) {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}a${rr},${rr} 0 0 1 ${rr},${-rr}h${w - 2 * rr}a${rr},${rr} 0 0 1 ${rr},${rr}V${y + h}Z`;
}

export function RollupBars({
  data,
  height = 330,
}: {
  data: { key: string; label: string; value: number }[];
  height?: number;
}) {
  // Same 1:1 measured-width drawing as MonthlyTrend: the chart fills whichever column it
  // is given (a Reports third, a narrow phone) and the axis text never scales with it.
  const boxRef = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState(440);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.floor(entries[0].contentRect.width);
      if (w > 0) setMeasured(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = measured;
  const H = height;
  const m = { top: 24, right: 8, bottom: 28, left: 32 };
  const iw = W - m.left - m.right;
  const ih = H - m.top - m.bottom;
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const bw = data.length > 0 ? Math.min((iw / data.length) * 0.55, 64) : 0;
  const summary = data
    .map((d) => `${d.label} ${d.value.toLocaleString()}`)
    .join(", ");

  if (data.every((d) => d.value === 0)) {
    return <ChartEmpty />;
  }

  return (
    <div ref={boxRef}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label={`Documents by status: ${summary}`}
        className="w-full"
      >
      {tickValues(max).map((v) => {
        const y = m.top + ih * (1 - v / max);
        return (
          <g key={v}>
            <line
              x1={m.left}
              x2={W - m.right}
              y1={y}
              y2={y}
              className="stroke-border"
              strokeDasharray="3 3"
            />
            <text
              x={m.left - 8}
              y={y + 4}
              textAnchor="end"
              fontSize="12"
              className="fill-muted-foreground"
            >
              {v.toLocaleString()}
            </text>
          </g>
        );
      })}
      {data.map((d, i) => {
        const cx = m.left + (iw / data.length) * (i + 0.5);
        const h = (d.value / max) * ih;
        const barTop = m.top + ih - h;
        return (
          <g key={d.key}>
            <path d={barPath(cx - bw / 2, barTop, bw, h)} fill={fillFor(d.key)}>
              <title>{`${d.label}: ${d.value.toLocaleString()}`}</title>
            </path>
            {d.value > 0 && (
              <text
                x={cx}
                y={barTop - 6}
                textAnchor="middle"
                fontSize="12"
                className="fill-foreground font-medium tabular-nums"
              >
                {d.value.toLocaleString()}
              </text>
            )}
            <text
              x={cx}
              y={H - 8}
              textAnchor="middle"
              fontSize="13"
              className="fill-muted-foreground"
            >
              {d.label}
            </text>
          </g>
        );
      })}
      </svg>
    </div>
  );
}

type MonthRow = { month: string; approved: number; pending: number; disapproved: number };

const SERIES = [
  { key: "approved", label: "Approved" },
  { key: "pending", label: "Pending" },
  { key: "disapproved", label: "Disapproved" },
] as const satisfies { key: keyof Omit<MonthRow, "month">; label: string }[];

export function MonthlyTrend({ data, height = 390 }: { data: MonthRow[]; height?: number }) {
  // The plot is drawn 1:1 at whatever width the card gives it, so a wide screen stretches
  // the series across the card instead of parking a 672px island in the middle of it, and
  // a narrow one keeps the axis text at 12px instead of shrinking it with the viewBox.
  const boxRef = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState(672);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.floor(entries[0].contentRect.width);
      if (w > 0) setMeasured(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = measured;
  const H = height;
  const m = { top: 12, right: 12, bottom: 28, left: 32 };
  const iw = W - m.left - m.right;
  const ih = H - m.top - m.bottom;
  const max = niceMax(Math.max(0, ...data.flatMap((d) => SERIES.map((s) => d[s.key]))));

  const x = (i: number) => m.left + (data.length > 1 ? (iw / (data.length - 1)) * i : iw / 2);
  const y = (v: number) => m.top + ih * (1 - v / max);
  const totals = SERIES.map(
    (s) =>
      `${s.label} ${data.reduce((sum, d) => sum + d[s.key], 0).toLocaleString()}`,
  ).join(" · ");

  const empty = data.every((d) => SERIES.every((s) => d[s.key] === 0));

  if (empty) return <div ref={boxRef}><ChartEmpty /></div>;

  // Below ~480px of plot the twelve month labels collide, so every other one shows; the
  // hover bands still cover every month and the inline readout carries exact figures.
  const months = data.map((d, i) => ({ d, i })).filter(({ i }) => W >= 480 || i % 2 === 0);
  const active = activeIdx != null ? data[activeIdx] : null;

  return (
    <div ref={boxRef} className="space-y-2">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label={`Documents registered per month by current status. Twelve-month totals: ${totals}`}
        className="w-full"
        onMouseLeave={() => setActiveIdx(null)}
      >
        {tickValues(max).map((v) => {
          const ty = m.top + ih * (1 - v / max);
          return (
            <g key={v}>
              <line
                x1={m.left}
                x2={W - m.right}
                y1={ty}
                y2={ty}
                className="stroke-border"
                strokeDasharray="3 3"
              />
              <text
                x={m.left - 8}
                y={ty + 4}
                textAnchor="end"
                fontSize="12"
                className="fill-muted-foreground"
              >
                {v.toLocaleString()}
              </text>
            </g>
          );
        })}
        {activeIdx != null && (
          <line
            x1={x(activeIdx)}
            x2={x(activeIdx)}
            y1={m.top}
            y2={m.top + ih}
            className="stroke-border"
            strokeWidth="1.5"
          />
        )}
        {months.map(({ d, i }) => (
          <text
            key={d.month}
            x={x(i)}
            y={H - 8}
            textAnchor="middle"
            fontSize="12"
            className={activeIdx === i ? "fill-foreground font-medium" : "fill-muted-foreground"}
          >
            {d.month}
          </text>
        ))}
        {SERIES.map((s) => (
          <g key={s.key}>
            <polyline
              points={data.map((d, i) => `${x(i)},${y(d[s.key])}`).join(" ")}
              fill="none"
              stroke={fillFor(s.key)}
              strokeWidth="2"
              strokeLinejoin="round"
            />
            {data.map((d, i) =>
              d[s.key] > 0 || activeIdx === i ? (
                <circle
                  key={`${s.key}-${d.month}`}
                  cx={x(i)}
                  cy={y(d[s.key])}
                  r={activeIdx === i ? "4" : "2.5"}
                  fill={fillFor(s.key)}
                />
              ) : null,
            )}
          </g>
        ))}
        {data.map((d, i) => {
          const bw = data.length > 1 ? iw / (data.length - 1) : iw;
          return (
            <rect
              key={d.month}
              x={x(i) - bw / 2}
              y={m.top}
              width={bw}
              height={ih}
              fill="transparent"
              onMouseEnter={() => setActiveIdx(i)}
            >
              <title>
                {`${d.month}: ${SERIES.map((s) => `${s.label} ${d[s.key]}`).join(" · ")}`}
              </title>
            </rect>
          );
        })}
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {SERIES.map((s) => (
            <span key={s.key} className="flex items-center gap-1.5">
              <span
                className="size-2.5 rounded-full"
                style={{ background: fillFor(s.key) }}
                aria-hidden
              />
              {s.label}
            </span>
          ))}
        </div>
        <span className="tabular-nums">
          {active
            ? `${active.month}: ${SERIES.map((s) => `${s.label} ${active[s.key]}`).join(" · ")}`
            : `12-mo total: ${totals}`}
        </span>
      </div>
      <details className="border-t pt-2">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          Monthly values
        </summary>
        <ul className="divide-y text-xs" aria-label="Monthly document counts by current status">
          <li className="grid grid-cols-[3rem_repeat(3,minmax(0,1fr))] gap-2 py-2 font-medium">
            <span>Month</span>
            {SERIES.map((s) => <span key={s.key} className="wrap-anywhere text-right">{s.label}</span>)}
          </li>
          {data.map((d) => (
            <li key={d.month} className="grid grid-cols-[3rem_repeat(3,minmax(0,1fr))] gap-2 py-2 tabular-nums">
              <span className="font-medium">{d.month}</span>
              {SERIES.map((s) => (
                <span key={s.key} className="text-right">
                  <span className="sr-only">{s.label}: </span>
                  {d[s.key].toLocaleString()}
                </span>
              ))}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
