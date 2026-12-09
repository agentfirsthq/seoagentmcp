import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

// Plain SVG charts ported from the prototype: viewBox width = rendered px width.

const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Measured width of the chart box; 720 during SSR, min 240 like the prototype. `fixed` skips measuring. */
export function useWidth<T extends HTMLElement>(fixed?: number): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(720);
  useIso(() => {
    const el = ref.current;
    if (!el || fixed) return;
    const ro = new ResizeObserver(() => setW(Math.max(240, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [fixed]);
  return [ref, fixed ?? w];
}

export const useSvgId = () => useId().replace(/:/g, '');

/** Indexes of `n` days to label, evenly spread so labels sit at least ~70px apart in `width`. */
export function dayTicks(n: number, width: number): number[] {
  const count = Math.min(n, Math.max(2, Math.floor(width / 70)));
  const out = Array.from({ length: count }, (_, k) =>
    Math.round((k * (n - 1)) / Math.max(count - 1, 1)),
  );
  return [...new Set(out)];
}

export const nice = (top: number) =>
  [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].find(
    (k) => top / k <= 4,
  ) ?? 100000;

export const line = (pts: [number, number][]) =>
  pts.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');

export const tickAnchor = (i: number, n: number) =>
  i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';

type TipState = { x: number; y: number; body: ReactNode } | null;

export function useHoverTip() {
  const [hover, setHover] = useState(-1);
  const [tip, setTip] = useState<TipState>(null);
  return {
    hover,
    tip,
    show(i: number, e: React.MouseEvent, body: ReactNode) {
      setHover(i);
      setTip({ x: e.clientX, y: e.clientY, body });
    },
    hide() {
      setHover(-1);
      setTip(null);
    },
  };
}

export function Tip({ tip }: { tip: TipState }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  useIso(() => {
    if (!tip || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    let x = tip.x + 14;
    let y = tip.y - r.height - 10;
    if (x + r.width > innerWidth - 8) x = tip.x - r.width - 14;
    if (y < 8) y = tip.y + 16;
    setPos({ left: x, top: y });
  }, [tip]);
  return (
    <div ref={ref} className="chart-tip" style={{ ...pos, opacity: tip ? 1 : 0 }}>
      {tip?.body}
    </div>
  );
}

export function TipRow({ k, v, sw }: { k: ReactNode; v: ReactNode; sw?: string }) {
  return (
    <div className="r">
      <span>
        {sw && <i className="sw" style={{ background: sw }} />}
        {k}
      </span>
      <b>{v}</b>
    </div>
  );
}

export const px = (e: React.MouseEvent<SVGElement>) =>
  e.clientX -
  (e.currentTarget.ownerSVGElement ?? (e.currentTarget as SVGSVGElement)).getBoundingClientRect()
    .left;
