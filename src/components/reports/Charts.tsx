/**
 * Dependency-free inline SVG charts (RPT-4). Every chart has a title and description for screen
 * readers, axis labels, and value labels; colour is never the only signal (values are printed).
 */
import { useId } from "react";

export interface Point {
  label: string;
  value: number;
}

const fmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
export const formatValue = (n: number) => fmt.format(n);

/** Rounds up to a tidy axis maximum (1, 2, 2.5, 5 × 10^n). */
export function niceMax(max: number): number {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= max) return m * p;
  return 10 * p;
}

/** Horizontal bars: labels stay readable on a 360 px phone however long they are. */
export function BarChart({
  title,
  points,
  valueLabel,
}: {
  title: string;
  points: Point[];
  valueLabel: string;
}) {
  const id = useId();
  const row = 34;
  const labelW = 132;
  const width = 560;
  const plotW = width - labelW - 64;
  const top = 8;
  const height = top + points.length * row + 34;
  const max = niceMax(Math.max(0, ...points.map((p) => p.value)));
  const x = (v: number) => labelW + (Math.max(0, v) / max) * plotW;
  const ticks = [0, max / 2, max];
  return (
    <svg
      role="img"
      aria-labelledby={`${id}-t ${id}-d`}
      viewBox={`0 0 ${width} ${height}`}
      className="h-auto w-full max-w-2xl"
    >
      <title id={`${id}-t`}>{title}</title>
      <desc id={`${id}-d`}>
        {`Bar chart of ${valueLabel.toLowerCase()}: ${points.map((p) => `${p.label} ${formatValue(p.value)}`).join("; ")}.`}
      </desc>
      {ticks.map((t) => (
        <g key={t}>
          <line
            x1={x(t)}
            x2={x(t)}
            y1={top}
            y2={height - 26}
            className="stroke-slate-200"
          />
          <text
            x={x(t)}
            y={height - 12}
            textAnchor="middle"
            className="fill-slate-600 text-[11px]"
          >
            {formatValue(t)}
          </text>
        </g>
      ))}
      <text
        x={labelW + plotW / 2}
        y={height}
        textAnchor="middle"
        className="fill-slate-700 text-[11px]"
      >
        {valueLabel}
      </text>
      {points.map((p, i) => {
        const y = top + i * row;
        const w = Math.max(2, x(p.value) - labelW);
        return (
          <g key={`${p.label}-${i}`}>
            <text
              x={labelW - 8}
              y={y + row / 2 + 4}
              textAnchor="end"
              className="fill-slate-800 text-[12px]"
            >
              {p.label.length > 20 ? `${p.label.slice(0, 19)}…` : p.label}
            </text>
            <rect
              x={labelW}
              y={y + 6}
              width={w}
              height={row - 12}
              rx={3}
              className="fill-sky-700"
            />
            <text
              x={labelW + w + 6}
              y={y + row / 2 + 4}
              className="fill-slate-900 text-[12px] font-semibold"
            >
              {formatValue(p.value)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export interface Series {
  name: string;
  points: Point[];
}

const SERIES_CLASSES = [
  "stroke-sky-700 fill-sky-700",
  "stroke-amber-600 fill-amber-600",
  "stroke-emerald-700 fill-emerald-700",
  "stroke-fuchsia-700 fill-fuchsia-700",
];
const MARKERS = ["circle", "square", "triangle", "diamond"] as const;

function Marker({
  kind,
  cx,
  cy,
}: {
  kind: (typeof MARKERS)[number];
  cx: number;
  cy: number;
}) {
  if (kind === "circle") return <circle cx={cx} cy={cy} r={4} />;
  if (kind === "square")
    return <rect x={cx - 4} y={cy - 4} width={8} height={8} />;
  if (kind === "triangle")
    return (
      <polygon
        points={`${cx},${cy - 5} ${cx + 5},${cy + 4} ${cx - 5},${cy + 4}`}
      />
    );
  return (
    <polygon
      points={`${cx},${cy - 5} ${cx + 5},${cy} ${cx},${cy + 5} ${cx - 5},${cy}`}
    />
  );
}

/** Line chart over time buckets; up to 4 series, each with its own marker shape. */
export function LineChart({
  title,
  labels,
  series,
  valueLabel,
  xLabel,
}: {
  title: string;
  labels: string[];
  series: Series[];
  valueLabel: string;
  xLabel: string;
}) {
  const id = useId();
  const width = 560;
  const height = 260;
  const left = 48;
  const right = 16;
  const top = 16;
  const bottom = 56;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const max = niceMax(
    Math.max(0, ...series.flatMap((s) => s.points.map((p) => p.value))),
  );
  const x = (i: number) =>
    left + (labels.length <= 1 ? plotW / 2 : (i / (labels.length - 1)) * plotW);
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const shown = series.slice(0, 4);
  const step = Math.max(1, Math.ceil(labels.length / 8));
  return (
    <figure className="max-w-2xl">
      <svg
        role="img"
        aria-labelledby={`${id}-t ${id}-d`}
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
      >
        <title id={`${id}-t`}>{title}</title>
        <desc id={`${id}-d`}>
          {`Line chart of ${valueLabel.toLowerCase()} by ${xLabel.toLowerCase()}. ${shown
            .map(
              (s) =>
                `${s.name}: ${s.points.map((p) => `${p.label} ${formatValue(p.value)}`).join(", ")}`,
            )
            .join(". ")}.`}
        </desc>
        {[0, max / 2, max].map((t) => (
          <g key={t}>
            <line
              x1={left}
              x2={width - right}
              y1={y(t)}
              y2={y(t)}
              className="stroke-slate-200"
            />
            <text
              x={left - 6}
              y={y(t) + 4}
              textAnchor="end"
              className="fill-slate-600 text-[11px]"
            >
              {formatValue(t)}
            </text>
          </g>
        ))}
        {labels.map((l, i) =>
          i % step === 0 || i === labels.length - 1 ? (
            <text
              key={l}
              x={x(i)}
              y={height - bottom + 18}
              textAnchor="middle"
              className="fill-slate-700 text-[11px]"
            >
              {l}
            </text>
          ) : null,
        )}
        <text
          x={left + plotW / 2}
          y={height - 12}
          textAnchor="middle"
          className="fill-slate-700 text-[11px]"
        >
          {xLabel}
        </text>
        <text
          x={12}
          y={top + plotH / 2}
          textAnchor="middle"
          transform={`rotate(-90 12 ${top + plotH / 2})`}
          className="fill-slate-700 text-[11px]"
        >
          {valueLabel}
        </text>
        {shown.map((s, si) => {
          const pts = labels.map((l, i) => {
            const p = s.points.find((pp) => pp.label === l);
            return { i, v: p?.value ?? 0 };
          });
          return (
            <g key={s.name} className={SERIES_CLASSES[si]}>
              <polyline
                fill="none"
                strokeWidth={2}
                points={pts.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")}
              />
              {pts.map((p) => (
                <g key={p.i}>
                  <Marker
                    kind={MARKERS[si] ?? "circle"}
                    cx={x(p.i)}
                    cy={y(p.v)}
                  />
                  {shown.length === 1 ? (
                    <text
                      x={x(p.i)}
                      y={y(p.v) - 9}
                      textAnchor="middle"
                      className="fill-slate-900 stroke-none text-[11px] font-semibold"
                    >
                      {formatValue(p.v)}
                    </text>
                  ) : null}
                </g>
              ))}
            </g>
          );
        })}
      </svg>
      {shown.length > 1 ? (
        <figcaption className="mt-2 flex flex-wrap gap-4 text-sm">
          {shown.map((s, si) => (
            <span key={s.name} className="inline-flex items-center gap-1">
              <svg
                aria-hidden="true"
                viewBox="-6 -6 12 12"
                className={`h-3 w-3 ${SERIES_CLASSES[si]}`}
              >
                <Marker kind={MARKERS[si] ?? "circle"} cx={0} cy={0} />
              </svg>
              {s.name}
            </span>
          ))}
        </figcaption>
      ) : null}
    </figure>
  );
}
