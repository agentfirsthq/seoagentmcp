import { useNavigate } from '@tanstack/react-router';
import { ChevronDown, CodeXml, Globe, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { pickedSites } from '~/lib/data';
import { Button, Code, Fav, Popover } from './ui/primitives';

export function Head({
  title,
  count,
  children,
  api,
}: {
  title: ReactNode;
  count?: ReactNode;
  children?: ReactNode;
  api?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="head">
        <h1>{title}</h1>
        {count != null && <span className="muted">{count}</span>}
        <span className="sp" />
        {api && (
          <Button
            variant="ghost"
            size="sm"
            className="hide-sm"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
          >
            <CodeXml />
            API
          </Button>
        )}
        {children}
      </div>
      {api && open && (
        <div className="apibox">
          <button type="button" className="x" onClick={() => setOpen(false)} aria-label="Close">
            <X />
          </button>
          <Code>{api}</Code>
        </div>
      )}
    </>
  );
}

export function SiteCell({ domain }: { domain: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <Fav domain={domain} />
      {domain}
    </span>
  );
}

export function ListApi({
  object,
  sort,
  site,
}: {
  object: string;
  sort: string;
  site: string | undefined;
}) {
  return (
    <>
      <span className="k">query</span>({'{'} object: <span className="s">"{object}"</span>,
      {site && (
        <>
          {' '}
          filter: {'{'} site: <span className="s">"{site}"</span> {'}'},
        </>
      )}{' '}
      sort: [{'{'} {sort}: <span className="s">"desc"</span> {'}'}], period:{' '}
      <span className="s">"28d"</span> {'}'})
    </>
  );
}

export function Bar({ children }: { children: ReactNode }) {
  return <div className="bar">{children}</div>;
}

/** Picks one site or several; an empty list means every site. */
export function SitePicker({
  sites,
  value,
  onChange,
  single,
  allLabel = 'All sites',
  align = 'start',
}: {
  sites: string[];
  value: string[];
  onChange: (v: string[]) => void;
  single?: boolean | undefined;
  allLabel?: string | null | undefined;
  align?: 'start' | 'end';
}) {
  const [find, setFind] = useState('');
  const shown = sites.filter((s) => s.includes(find.trim().toLowerCase()));
  const label =
    value.length === 0 ? (
      <>
        <Globe />
        {allLabel ?? 'Pick a site'}
      </>
    ) : (
      <>
        <span className="favs">
          {value.slice(0, 3).map((d) => (
            <Fav key={d} domain={d} />
          ))}
        </span>
        {value.length === 1 ? value[0] : `${value.length} sites`}
      </>
    );
  return (
    <Popover
      align={align}
      label={
        <>
          {label}
          <ChevronDown />
        </>
      }
    >
      {(close) => (
        <div className="site-pick">
          {sites.length > 7 && (
            <input
              type="search"
              className="field"
              placeholder="Find a site"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              aria-label="Find a site"
            />
          )}
          {allLabel !== null && !find && (
            <label className="pop-check">
              <input
                type={single ? 'radio' : 'checkbox'}
                checked={value.length === 0}
                onChange={() => {
                  onChange([]);
                  if (single) close();
                }}
              />
              <Globe />
              {allLabel}
            </label>
          )}
          {shown.map((d) => (
            <label key={d} className="pop-check">
              <input
                type={single ? 'radio' : 'checkbox'}
                checked={value.includes(d)}
                onChange={() => {
                  if (single) {
                    onChange([d]);
                    close();
                  } else onChange(value.includes(d) ? value.filter((v) => v !== d) : [...value, d]);
                }}
              />
              <Fav domain={d} />
              <span className="truncate">{d}</span>
            </label>
          ))}
          {!shown.length && <span className="muted">No site matches</span>}
        </div>
      )}
    </Popover>
  );
}

/** SitePicker bound to the `?site=` search param. */
export function SiteChip({
  sites,
  value,
  single,
}: {
  sites: string[];
  value?: string | undefined;
  single?: boolean;
}) {
  const navigate = useNavigate();
  return (
    <SitePicker
      sites={sites}
      value={pickedSites(value)}
      single={single}
      allLabel={single ? null : undefined}
      onChange={(v) =>
        navigate({
          to: '.',
          search: ((p: Record<string, unknown>) => ({
            ...p,
            site: v.length ? v.join(',') : undefined,
          })) as never,
        })
      }
    />
  );
}

export function Delta({
  v,
  invert,
  fmt,
}: {
  v: number | null | undefined;
  invert?: boolean;
  fmt?: (v: number) => string;
}) {
  if (v == null || !Number.isFinite(v)) return <span className="muted">—</span>;
  const good = invert ? v < 0 : v > 0;
  // Prototype style: a triangle and the absolute value, colour says good or bad.
  const text = `${v > 0 ? '▲ ' : v < 0 ? '▼ ' : ''}${(fmt ? fmt(Math.abs(v)) : String(Math.abs(Math.round(v)))).replace(/^[+−-]/, '')}`;
  return <span className={v === 0 ? 'muted' : good ? 'up' : 'down'}>{text}</span>;
}
