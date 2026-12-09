import { day } from '../format';
import { indexTo100 } from '../stats';
import {
  dayTicks,
  line,
  px,
  Tip,
  TipRow,
  tickAnchor,
  useHoverTip,
  useSvgId,
  useWidth,
} from './base';

type Series = { label: string; values: number[] };

/** Two measures indexed to their first non-zero day = 100 on one axis; the main series glows. */
export function GlowLine({ dates, a, c }: { dates: string[]; a: Series; c: Series }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const id = useSvgId();
  const { hover, tip, show, hide } = useHoverTip();
  const H = 190;
  const T = 12;
  const B = 22;
  const R = 40;
  const n = dates.length;
  const iw = W - R;
  const A = indexTo100(a.values);
  const C = indexTo100(c.values);
  const all = [...A, ...C];
  const lo = Math.floor(Math.min(...all) / 50) * 50;
  const hi = Math.max(lo + 50, Math.ceil(Math.max(...all) / 50) * 50);
  const x = (i: number) => (i / Math.max(n - 1, 1)) * iw;
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const path = (s: number[]) => line(s.map((v, i) => [x(i), y(v)]));
  const ex = x(n - 1);
  const ea = y(A[n - 1] ?? 100);
  const ec = y(C[n - 1] ?? 100);
  const labels = dayTicks(n, iw);
  return (
    <div ref={ref}>
      <svg
        className="ch"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${a.label} and ${c.label}, indexed`}
      >
        <defs>
          <pattern id={`${id}d`} width="16" height="16" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" style={{ fill: 'var(--faint)' }} />
          </pattern>
          <linearGradient id={`${id}f`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--c1)', stopOpacity: 0.22 }} />
            <stop offset="1" style={{ stopColor: 'var(--c1)', stopOpacity: 0 }} />
          </linearGradient>
          <filter id={`${id}g`} x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation="5" />
          </filter>
        </defs>
        <rect x="0" y={T} width={iw} height={H - T - B} fill={`url(#${id}d)`} />
        <line x1="0" x2={iw} y1={y(100)} y2={y(100)} style={{ stroke: 'var(--faint)' }} />
        <path d={`${path(A)}L${ex},${H - B}L0,${H - B}Z`} fill={`url(#${id}f)`} />
        <path
          d={path(C)}
          fill="none"
          style={{ stroke: 'var(--muted)' }}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d={path(A)}
          fill="none"
          style={{ stroke: 'var(--c1)' }}
          strokeWidth="6"
          opacity=".35"
          filter={`url(#${id}g)`}
        />
        <path
          d={path(A)}
          fill="none"
          style={{ stroke: 'var(--c1)' }}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <circle cx={ex} cy={ea} r="4" className="pulse" style={{ fill: 'var(--c1)' }}>
          <animate attributeName="r" values="4;13" dur="1.8s" repeatCount="indefinite" />
          <animate attributeName="opacity" values=".45;0" dur="1.8s" repeatCount="indefinite" />
        </circle>
        <circle
          cx={ex}
          cy={ea}
          r="4.5"
          style={{ fill: 'var(--c1)', stroke: 'var(--card)' }}
          strokeWidth="2"
        />
        <circle
          cx={ex}
          cy={ec}
          r="4"
          style={{ fill: 'var(--muted)', stroke: 'var(--card)' }}
          strokeWidth="2"
        />
        <text x={ex + 10} y={ea + 4} style={{ fill: 'var(--foreground)' }}>
          {Math.round(A[n - 1] ?? 100)}
        </text>
        <text x={ex + 10} y={ec + 4}>
          {Math.round(C[n - 1] ?? 100)}
        </text>
        {labels.map((i) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor={tickAnchor(i, n)}>
            {day(dates[i] ?? '')}
          </text>
        ))}
        {hover >= 0 && (
          <g>
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={T}
              y2={H - B}
              style={{ stroke: 'var(--faint)' }}
            />
            <circle
              cx={x(hover)}
              cy={y(A[hover] ?? 100)}
              r="4"
              style={{ fill: 'var(--c1)', stroke: 'var(--card)' }}
              strokeWidth="2"
            />
            <circle
              cx={x(hover)}
              cy={y(C[hover] ?? 100)}
              r="4"
              style={{ fill: 'var(--muted)', stroke: 'var(--card)' }}
              strokeWidth="2"
            />
          </g>
        )}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: hover-only crosshair */}
        <rect
          x="0"
          y="0"
          width={iw}
          height={H - B}
          fill="transparent"
          onMouseMove={(e) => {
            const i = Math.max(0, Math.min(n - 1, Math.round((px(e) / iw) * (n - 1))));
            show(
              i,
              e,
              <>
                <div className="d">{day(dates[i] ?? '')}</div>
                <TipRow
                  k={a.label}
                  v={`${a.values[i]} · ${Math.round(A[i] ?? 0)}`}
                  sw="var(--c1)"
                />
                <TipRow
                  k={c.label}
                  v={`${c.values[i]} · ${Math.round(C[i] ?? 0)}`}
                  sw="var(--muted)"
                />
              </>,
            );
          }}
          onMouseLeave={hide}
        />
      </svg>
      <Tip tip={tip} />
    </div>
  );
}
