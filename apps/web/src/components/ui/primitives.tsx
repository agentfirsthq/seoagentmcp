import { cva, type VariantProps } from 'class-variance-authority';
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from 'react';
import { cn } from '~/lib/utils';

// Thin React wrappers over the prototype classes (styles/primitives.css, @layer components).

const button = cva('btn', {
  variants: {
    variant: { default: '', primary: 'primary', ghost: 'ghost' },
    size: { default: '', sm: 'sm' },
  },
  defaultVariants: { variant: 'default', size: 'default' },
});
export function Button({
  className,
  variant,
  size,
  type = 'button',
  ...p
}: ComponentProps<'button'> & VariantProps<typeof button>) {
  return <button type={type} className={cn(button({ variant, size }), className)} {...p} />;
}

export type Tone = 'ok' | 'bad' | 'warn' | 'info' | undefined;
export function Badge({ tone, className, ...p }: ComponentProps<'span'> & { tone?: Tone }) {
  return <span className={cn('badge', tone, className)} {...p} />;
}

export function Chip({ className, ...p }: ComponentProps<'span'>) {
  return <span className={cn('chip', className)} {...p} />;
}

export function Card({ className, ...p }: ComponentProps<'div'>) {
  return <div className={cn('card', className)} {...p} />;
}

export function Dot({ tone }: { tone?: 'bad' | 'off' | undefined }) {
  return <span className={cn('dot', tone)} />;
}

export function Switch(p: Omit<ComponentProps<'input'>, 'type'>) {
  return <input type="checkbox" className="switch" {...p} />;
}

export function Code({ className, ...p }: ComponentProps<'div'>) {
  return <div className={cn('code', className)} {...p} />;
}

export function Tabs<T extends string>({
  value,
  items,
  onChange,
}: {
  value: T;
  items: readonly (T | { value: T; label: ReactNode })[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      {items.map((it) => {
        const { value: v, label } = typeof it === 'string' ? { value: it, label: it } : it;
        return (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={v === value}
            className={cn('tab', v === value && 'on')}
            onClick={() => onChange(v)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

const iconFound = new Map<string, boolean>();
const RESERVED_HOST = /\.(?:example|test|invalid|localhost)$/i;

export function Fav({
  domain,
  size,
  className,
}: {
  domain: string;
  size?: number;
  className?: string;
}) {
  const [looked, setFound] = useState(iconFound.get(domain));
  const found = RESERVED_HOST.test(domain) ? false : looked;
  let h = 0;
  for (const c of domain) h = (h * 31 + c.charCodeAt(0)) % 360;
  const box = size ? { width: size, height: size, fontSize: size / 2 } : {};
  const remember = (ok: boolean) => {
    iconFound.set(domain, ok);
    setFound(ok);
  };
  return (
    <span
      className={cn('fav', className)}
      style={found ? box : { background: `oklch(0.6 0.15 ${h})`, ...box }}
      aria-hidden
    >
      {found === false || (
        // For a domain it doesn't know, Google answers 404 with a 16px globe, so a 16px icon means none.
        <img
          src={`https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://${domain}&size=64`}
          alt=""
          className={found ? 'size-full rounded-[inherit]' : 'hidden'}
          ref={(el) => {
            if (el?.complete && found === undefined) remember(el.naturalWidth > 16);
          }}
          onLoad={(e) => remember(e.currentTarget.naturalWidth > 16)}
          onError={() => remember(false)}
        />
      )}
      {!found && domain.charAt(0).toUpperCase()}
    </span>
  );
}

export function Av({ who }: { who: string }) {
  const kind =
    who === 'me'
      ? 'me'
      : who === 'system'
        ? 'sys'
        : /claude/.test(who)
          ? 'claude'
          : /cursor/.test(who)
            ? 'cursor'
            : /codex/.test(who)
              ? 'codex'
              : 'sys';
  const letter = { me: 'Y', sys: 'S', claude: 'C', cursor: 'Cu', codex: 'Cx' }[kind];
  return (
    <span className={cn('av', kind)} title={actorName(who)}>
      {letter}
    </span>
  );
}

export const actorName = (who: string) =>
  who === 'me'
    ? 'You'
    : who === 'system'
      ? 'Monitoring'
      : /claude/.test(who)
        ? 'Claude Code'
        : /cursor/.test(who)
          ? 'Cursor'
          : /codex/.test(who)
            ? 'Codex'
            : who;

/** A button that opens a panel below it; closes on Escape or a click outside. */
export function Popover({
  label,
  children,
  align = 'end',
}: {
  label: ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'start' | 'end';
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div className="pop" ref={ref}>
      <Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
      </Button>
      {open && (
        <div className={cn('pop-panel', align)}>
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </div>
      )}
    </div>
  );
}
