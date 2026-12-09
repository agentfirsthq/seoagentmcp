import { short } from '@seoagentmcp/ui/format';
import { createFileRoute, Link, Outlet, useRouterState } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import {
  Box,
  FileText,
  GitCommitHorizontal,
  Globe,
  LayoutDashboard,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sparkles,
  SquareKanban,
  Sun,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { BrandIcon, Wordmark } from '~/components/brand';
import { SearchButton } from '~/components/search';
import {
  currentTheme,
  isRail,
  onThemeChange,
  setRail,
  setTheme,
  type Theme,
} from '~/components/shell/theme';
import { pullAppearance, pushAppearance } from '~/lib/appearance';
import { type Scenario, scenarioOf } from '~/lib/data';
import { requireSetup } from '~/lib/session';

export const Route = createFileRoute('/_app')({
  beforeLoad: requireSetup,
  // Refetch the counters when the data scenario (?ds=) changes on a client-side navigation.
  loaderDeps: ({ search }) => ({ ds: scenarioOf(search) }),
  // The sidebar must not fail the whole app: counters are optional, so a data error leaves
  // them empty and the child route renders its own error state inside the shell.
  loader: ({ deps }) => counts({ data: deps }).catch(() => undefined),
  staleTime: 30_000,
  component: () => <Shell counts={Route.useLoaderData()} />,
});

// The sidebar needs lengths only, so the lists stay on the server instead of crossing the wire.
const counts = createServerFn({ method: 'GET' })
  .validator((d: { ds: Scenario }) => d)
  .handler(async ({ data }): Promise<Counts> => {
    const ds = await (await import('~/lib/data.server')).serverSource(data.ds);
    const [tasks, sites, pages, queries, changes, dashboards, rivals] = await Promise.all([
      ds.listTasks(),
      ds.listSites(),
      ds.listPages(),
      ds.listQueries(),
      ds.listChanges(),
      ds.listDashboards(),
      ds.listRivalPages(),
    ]);
    return {
      waiting: tasks.filter((t) => t.status === 'new').length,
      tasks: tasks.length,
      sites: sites.length,
      pages: pages.length,
      queries: queries.length,
      changes: changes.length,
      dashboards: dashboards.length,
      rivals: rivals.length,
    };
  });

type Counts = {
  waiting: number;
  tasks: number;
  sites: number;
  pages: number;
  queries: number;
  changes: number;
  dashboards: number;
  rivals: number;
};

function Nav({
  to,
  icon,
  label,
  n,
}: {
  to: string;
  icon: ReactNode;
  label: string;
  n?: ReactNode;
}) {
  return (
    <Link to={to} className="nav" activeProps={{ className: 'on' }} title={label}>
      {icon}
      <span className="lbl">{label}</span>
      {n}
    </Link>
  );
}

function Shell({ counts }: { counts?: Counts }) {
  const [open, setOpen] = useState(false);
  // The server cannot know the stored theme; start from the SSR default and sync after mount.
  const [theme, setT] = useState<Theme>('light');
  const [rail, setR] = useState(false);
  const path = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    setT(currentTheme());
    setR(isRail());
    void pullAppearance();
    return onThemeChange(() => setT(currentTheme()));
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: close the mobile menu on every navigation
  useEffect(() => setOpen(false), [path]);
  const n = (v: number | undefined) => (v ? <span className="n">{short(v)}</span> : null);
  return (
    <div className="app">
      <div className="mtop">
        <button
          type="button"
          className="btn ghost sm"
          aria-label="Menu"
          onClick={() => setOpen(true)}
        >
          <Menu />
        </button>
        <Wordmark className="mtop-logo" />
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: backdrop for the mobile menu; Escape is not needed for a nav list */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: same */}
      {open && <div className="side-backdrop" onClick={() => setOpen(false)} />}
      <aside className={open ? 'side open' : 'side'} aria-label="Navigation">
        <div className="ws">
          <BrandIcon className="logo" />
          <span className="lbl">seoagentmcp</span>
          <button
            type="button"
            className="btn ghost sm rail-toggle"
            aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'}
            title={rail ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => {
              setRail(!rail);
              setR(!rail);
            }}
          >
            {rail ? <PanelLeftOpen /> : <PanelLeftClose />}
          </button>
        </div>
        <SearchButton />
        <Nav
          to="/tasks"
          icon={<SquareKanban />}
          label="Tasks"
          n={
            counts?.waiting ? (
              <span
                className="n wait"
                title={`${counts.waiting} wait for you · ${counts.tasks} total`}
              >
                {counts.waiting}
              </span>
            ) : null
          }
        />
        <Nav
          to="/dashboards"
          icon={<LayoutDashboard />}
          label="Dashboards"
          n={n(counts?.dashboards)}
        />
        <div className="sect">
          <span className="lbl">Data</span>
        </div>
        <Nav to="/sites" icon={<Globe />} label="Sites" n={n(counts?.sites)} />
        <Nav to="/queries" icon={<Search />} label="Queries" n={n(counts?.queries)} />
        <Nav to="/pages" icon={<FileText />} label="Pages" n={n(counts?.pages)} />
        <Nav to="/changes" icon={<GitCommitHorizontal />} label="Changes" n={n(counts?.changes)} />
        <Nav to="/ai-answers" icon={<Sparkles />} label="AI answers" />
        <Nav to="/competitors" icon={<Box />} label="Competitor pages" n={n(counts?.rivals)} />
        <div className="grow" />
        <Nav to="/settings" icon={<Settings />} label="Settings" />
        <button
          type="button"
          className="nav"
          title="Theme"
          onClick={() => {
            setTheme(theme === 'dark' ? 'light' : 'dark');
            void pushAppearance();
          }}
        >
          {theme === 'dark' ? <Sun /> : <Moon />}
          <span className="lbl">Theme</span>
        </button>
      </aside>
      <main>
        <Progress />
        <Outlet />
      </main>
    </div>
  );
}

function Progress() {
  const busy = useRouterState({ select: (s) => s.status === 'pending' });
  return <div className={busy ? 'progress on' : 'progress'} aria-hidden="true" />;
}
