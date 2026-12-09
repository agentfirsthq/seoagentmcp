import { useSvgId } from './base';

const TONE = { up: 'var(--success)', down: 'var(--danger)', flat: 'var(--accent)' };

/** Catmull-Rom through the points as cubic Béziers, control points clamped to the plot so peaks don't overshoot. */
const smooth = (pts: [number, number][], top: number, bottom: number) =>
  pts
    .map(([x, y], i) => {
      if (!i) return `M${x},${y}`;
      const [x0, y0] = pts[i - 2] ?? pts[i - 1] ?? [x, y];
      const [x1, y1] = pts[i - 1] ?? [x, y];
      const [x3, y3] = pts[i + 1] ?? [x, y];
      const clamp = (v: number) => Math.min(bottom, Math.max(top, v));
      const c1 = [x1 + (x - x0) / 6, clamp(y1 + (y - y0) / 6)];
      const c2 = [x - (x3 - x1) / 6, clamp(y - (y3 - y1) / 6)];
      return `C${c1.map((v) => v.toFixed(2))} ${c2.map((v) => v.toFixed(2))} ${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join('');

/** Table-cell sparkline: smooth line over a fading fill, a dot on the latest value; tone colors the trend. */
export function Spark({
  values,
  h = 24,
  tone,
  color,
  className,
}: {
  values: number[];
  h?: number;
  tone?: keyof typeof TONE | undefined;
  color?: string;
  className?: string;
}) {
  const id = useSvgId();
  const hi = Math.max(...values);
  if (values.length < 2 || hi <= 0)
    return (
      <svg className={className} height={h} width="100%" display="block" aria-hidden>
        <line
          x1="0"
          x2="100%"
          y1={h - 2}
          y2={h - 2}
          stroke="var(--border)"
          strokeWidth="2"
          strokeDasharray="2 4"
          strokeLinecap="round"
        />
      </svg>
    );
  const stroke = color ?? TONE[tone ?? 'flat'];
  const lo = Math.min(0, ...values);
  const n = values.length;
  const top = 3;
  const bottom = h - 2;
  const pts = values.map(
    (v, i) =>
      [(i / (n - 1)) * 100, bottom - ((v - lo) / (hi - lo)) * (bottom - top)] as [number, number],
  );
  const d = smooth(pts, top, bottom);
  const last = pts[n - 1] ?? [100, bottom];
  return (
    <span
      className={className}
      style={{ position: 'relative', display: 'block', height: h }}
      aria-hidden
    >
      <svg
        viewBox={`0 0 100 ${h}`}
        preserveAspectRatio="none"
        width="100%"
        height={h}
        display="block"
        overflow="visible"
        aria-hidden
      >
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={stroke} stopOpacity="0.35" />
            <stop offset="1" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${d}L100,${h}L0,${h}Z`} fill={`url(#${id})`} />
        <path
          d={d}
          fill="none"
          stroke={stroke}
          strokeWidth="1.75"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span
        style={{
          position: 'absolute',
          left: '100%',
          top: `${(last[1] / h) * 100}%`,
          width: 6,
          height: 6,
          margin: '-3px 0 0 -3px',
          borderRadius: '50%',
          background: stroke,
          boxShadow: `0 0 0 2px var(--card), 0 0 8px ${stroke}`,
        }}
      />
    </span>
  );
}
