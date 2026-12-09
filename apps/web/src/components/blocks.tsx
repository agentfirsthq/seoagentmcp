import type { ReactNode } from 'react';
import { cn } from '~/lib/utils';

/** Position moves in places, signed: "+1.2" / "−0.4". */
export const moved = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;

export function Kpi({
  label,
  value,
  delta,
  className,
}: {
  label: string;
  value: string;
  delta?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('card kpi', className)}>
      <span className="muted">{label}</span>
      <span className="kpi-v">{value}</span>
      <span className="kpi-d">{delta}</span>
    </div>
  );
}

export function Block({
  title,
  count,
  more,
  className,
  children,
}: {
  title: string;
  count?: ReactNode;
  more?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn('card w', className)}>
      <header>
        <h2>{title}</h2>
        {count != null && <span className="n">{count}</span>}
        {more && <span className="more">{more}</span>}
      </header>
      {children}
    </section>
  );
}
