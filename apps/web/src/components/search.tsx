import { useNavigate } from '@tanstack/react-router';
import {
  ArrowRight,
  CornerDownLeft,
  FileText,
  Globe,
  LayoutDashboard,
  Search as SearchIcon,
  SquareKanban,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { source } from '~/lib/data';
import { type Found, find, type Hit } from '~/lib/search';

type Target = { to: string; search?: object; params?: object };
type Item = Hit & { icon: ReactNode; go: Target };

const PAGES: Item[] = [
  ['Tasks', '/tasks'],
  ['Dashboards', '/dashboards'],
  ['Sites', '/sites'],
  ['Queries', '/queries'],
  ['Pages', '/pages'],
  ['Changes', '/changes'],
  ['Setup checklist', '/onboarding/done'],
  ['Settings · Connections', '/settings/connections'],
  ['Settings · Agents', '/settings/agents'],
  ['Settings · Notifications', '/settings/notifications'],
  ['Settings · API keys', '/settings/keys'],
  ['Settings · Budget', '/settings/budget'],
].map(([label, to]) => ({
  id: `go:${to}`,
  group: 'Go to',
  label: label as string,
  icon: <ArrowRight />,
  go: { to: to as string },
}));

async function loadItems(): Promise<Item[]> {
  const ds = source();
  const [sites, tasks, dashboards, pages, queries] = await Promise.all([
    ds.listSites(),
    ds.listTasks(),
    ds.listDashboards(),
    ds.listPages(),
    ds.listQueries(),
  ]);
  return [
    ...sites.map((s) => ({
      id: `site:${s.domain}`,
      group: 'Sites',
      label: s.display_name || s.domain,
      ...(s.display_name && s.display_name !== s.domain && { hint: s.domain }),
      icon: <Globe />,
      go: { to: '/sites/$domain', params: { domain: s.domain } },
    })),
    ...tasks.map((t) => ({
      id: `task:${t.id}`,
      group: 'Tasks',
      label: t.title,
      hint: `${t.id} · ${t.site}`,
      icon: <SquareKanban />,
      go: { to: '/tasks/$id', params: { id: t.id } },
    })),
    ...dashboards.map((d) => ({
      id: `dash:${d.id}`,
      group: 'Dashboards',
      label: d.title,
      hint: d.site ?? 'All sites',
      icon: <LayoutDashboard />,
      go: { to: '/dashboards/$id', params: { id: d.id } },
    })),
    ...pages.map((p) => ({
      id: `page:${p.site}${p.path}`,
      group: 'Pages',
      label: p.path,
      hint: p.site,
      icon: <FileText />,
      go: { to: '/page', search: { site: p.site, path: p.path } },
    })),
    ...queries.map((q) => ({
      id: `query:${q.site}:${q.query}`,
      group: 'Queries',
      label: q.query,
      hint: q.top_path ? `${q.site}${q.top_path}` : q.site,
      icon: <SearchIcon />,
      go: q.top_path
        ? { to: '/page', search: { site: q.site, path: q.top_path } }
        : { to: '/queries', search: { site: q.site } },
    })),
  ];
}

export function SearchButton() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      <button type="button" className="nav" title="Search (⌘K)" onClick={() => setOpen(true)}>
        <SearchIcon />
        <span className="lbl">Search</span>
        <span className="cmdk-hint">⌘K</span>
      </button>
      {open && <Palette onClose={() => setOpen(false)} />}
    </>
  );
}

let cache: Item[] | null = null;

function Palette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Item[] | null>(cache);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    dialog.current?.showModal();
    loadItems()
      .then((all) => {
        cache = all;
        setItems(all);
      })
      .catch(() => setFailed(true));
  }, []);

  const found: Found<Item> = useMemo(() => find(q, PAGES, items ?? []), [q, items]);
  const flat = found.flatMap((g) => g.items);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset the cursor whenever the query changes
  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-i="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const pick = useCallback(
    (item: Item | undefined) => {
      if (!item) return;
      onClose();
      void navigate(item.go as never);
    },
    [navigate, onClose],
  );

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (flat.length ? (a + step + flat.length) % flat.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(flat[active]);
    }
  };

  const loading = items === null && !failed && q.trim() !== '';
  let i = -1;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes the native dialog; the click is the backdrop
    <dialog
      ref={dialog}
      className="cmdk"
      aria-label="Search"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
    >
      <div className="cmdk-in">
        <SearchIcon />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          placeholder="Search sites, tasks, pages, queries…"
          aria-label="Search"
          role="combobox"
          aria-expanded="true"
          aria-controls="cmdk-list"
          aria-activedescendant={flat[active] ? `cmdk-${active}` : undefined}
        />
        <kbd>esc</kbd>
      </div>
      <div className="cmdk-list" id="cmdk-list" role="listbox" ref={list}>
        {found.map((g) => (
          <div key={g.group} className="cmdk-group">
            <div className="cmdk-gh">{g.group}</div>
            {g.items.map((it) => {
              i += 1;
              const n = i;
              return (
                <div
                  key={it.id}
                  id={`cmdk-${n}`}
                  data-i={n}
                  role="option"
                  aria-selected={n === active}
                  tabIndex={-1}
                  className={n === active ? 'cmdk-row on' : 'cmdk-row'}
                  onMouseMove={() => setActive(n)}
                  onClick={() => pick(it)}
                  onKeyDown={onKey}
                >
                  {it.icon}
                  <span className="cmdk-l">{it.label}</span>
                  {it.hint && <span className="cmdk-h">{it.hint}</span>}
                  {n === active && <CornerDownLeft className="cmdk-enter" />}
                </div>
              );
            })}
          </div>
        ))}
        {loading &&
          [0, 1, 2].map((k) => <div key={k} className="cmdk-row skel-row" aria-hidden="true" />)}
        {!loading && q.trim() !== '' && flat.length === 0 && (
          <div className="cmdk-empty">
            {failed ? 'Could not load your data. Pages still work.' : `Nothing matches “${q}”.`}
          </div>
        )}
      </div>
    </dialog>
  );
}
