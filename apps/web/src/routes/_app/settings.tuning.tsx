import type { SiteTuning, Tuning } from '@seoagentmcp/contracts';
import { createFileRoute } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { Empty } from '~/components/states';
import { Num, useSave } from '~/components/tuning-fields';
import { Badge, Button, Tabs } from '~/components/ui/primitives';
import { getTuning, type TuningState } from '~/lib/tuning';

export const Route = createFileRoute('/_app/settings/tuning')({
  loader: () => getTuning(),
  head: () => ({ meta: [{ title: 'Tuning · Settings · seoagentmcp' }] }),
  component: TuningPage,
});

type Group = 'market' | 'alerts' | 'tasks';
type NumKey<G extends Group> = {
  [K in keyof Tuning[G]]: Tuning[G][K] extends number ? K : never;
}[keyof Tuning[G]];

// DataForSEO location codes are 2000 + the ISO 3166 numeric country code.
const MARKETS = [
  ['United States', 2840, 'en'],
  ['United Kingdom', 2826, 'en'],
  ['Canada', 2124, 'en'],
  ['Australia', 2036, 'en'],
  ['India', 2356, 'en'],
  ['Germany', 2276, 'de'],
  ['France', 2250, 'fr'],
  ['Spain', 2724, 'es'],
  ['Italy', 2380, 'it'],
  ['Netherlands', 2528, 'nl'],
  ['Sweden', 2752, 'sv'],
  ['Poland', 2616, 'pl'],
  ['Brazil', 2076, 'pt'],
] as const;

const SENSITIVITY = [
  { value: 'quiet', label: 'Quiet', z: -3, sub: 'Only sharp drops, a few a year' },
  { value: 'normal', label: 'Normal', z: -2, sub: 'Drops beyond the normal weekly swing' },
  { value: 'sensitive', label: 'Sensitive', z: -1.5, sub: 'Earlier, with more false alarms' },
] as const;

function TuningPage() {
  const state = Route.useLoaderData();
  if (!state) return <Empty>Needs DATA_SOURCE=db: the fixtures keep no settings.</Empty>;
  return <Editor state={state} />;
}

function Editor({ state }: { state: TuningState }) {
  const [draft, setDraft] = useState(state.tuning);
  const [scope, setScope] = useState('*');
  const { busy, done, error, save } = useSave();
  const site = scope === '*' ? null : scope;
  const own: SiteTuning = site ? (draft.sites[site] ?? {}) : {};

  const value = <G extends Group>(g: G, k: NumKey<G>) =>
    (site ? own[g]?.[k as never] : draft[g][k]) as number | undefined;
  const fallback = <G extends Group>(g: G, k: NumKey<G>) =>
    (site ? draft[g][k] : state.defaults[g][k as never]) as number;
  const set = <G extends Group>(
    g: G,
    k: keyof Tuning[G],
    v: Tuning[G][keyof Tuning[G]] | undefined,
  ) =>
    setDraft((d) => {
      if (!site) return { ...d, [g]: { ...d[g], [k]: v ?? state.defaults[g][k as never] } };
      const mine = { ...d.sites[site], [g]: { ...d.sites[site]?.[g], [k]: v } };
      return { ...d, sites: { ...d.sites, [site]: mine } };
    });
  const resetSite = () =>
    setDraft((d) => {
      const { [scope]: _, ...rest } = d.sites;
      return { ...d, sites: rest };
    });

  const num = <G extends Group>(g: G, k: NumKey<G>) => (
    <Num
      key={`${scope}:${g}.${String(k)}`}
      id={`${g}-${String(k)}`}
      value={value(g, k)}
      fallback={fallback(g, k)}
      onChange={(v) => set(g, k, v as never)}
    />
  );

  const z = value('alerts', 'drop_z') ?? fallback('alerts', 'drop_z');
  const level = SENSITIVITY.find((s) => s.z === z)?.value ?? 'custom';
  const lang = (site ? own.market?.language_code : draft.market.language_code) ?? '';
  const loc = value('market', 'location_code') ?? fallback('market', 'location_code');
  const overridden = site ? Object.values(own).some((g) => g && Object.keys(g).length) : false;

  return (
    <>
      <div className="sblock">
        <h2>Applies to</h2>
        <div className="muted">
          Values for all sites; a site can override any of them. Empty boxes take the value shown in
          gray.
        </div>
        <div className="card">
          <div className="row">
            <div className="grow">
              <b>Scope</b>
              <div className="sub">
                {site
                  ? overridden
                    ? `${site} has its own values`
                    : `${site} follows all sites`
                  : `${state.sites.length} site(s) follow these unless overridden`}
              </div>
            </div>
            {site && overridden && (
              <Button size="sm" variant="ghost" onClick={resetSite}>
                Reset site
              </Button>
            )}
            <select
              className="field"
              aria-label="Scope"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              <option value="*">All sites</option>
              {state.sites.map((d) => (
                <option key={d} value={d}>
                  {d}
                  {draft.sites[d] ? ' · own values' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="sblock">
        <h2>Market</h2>
        <div className="muted">
          Where paid keyword volumes and live results come from, unless the agent asks for another.
        </div>
        <div className="card">
          <Row title="Country" sub="Preset for the two boxes below">
            <select
              className="field"
              aria-label="Country"
              value={
                MARKETS.find(([, l, g]) => l === loc && g === (lang || fallbackLang()))?.[1] ?? ''
              }
              onChange={(e) => {
                const m = MARKETS.find(([, l]) => String(l) === e.target.value);
                if (!m) return;
                set('market', 'location_code', m[1]);
                set('market', 'language_code', m[2]);
              }}
            >
              <option value="">Custom</option>
              {MARKETS.map(([name, code]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </Row>
          <Row title="Location code" sub="DataForSEO location, e.g. 2840">
            {num('market', 'location_code')}
          </Row>
          <Row title="Language" sub="ISO code, e.g. en, de, pt-br">
            <input
              key={`${scope}:lang`}
              className="field w-28 text-right mono"
              aria-label="Language"
              placeholder={fallbackLang()}
              value={lang}
              onChange={(e) => set('market', 'language_code', e.target.value.trim() || undefined)}
            />
          </Row>
        </div>
      </div>

      <div className="sblock">
        <h2>Drop alerts</h2>
        <div className="muted">
          The last 7 days against the 4 weeks before, for the site and its biggest pages.
        </div>
        <div className="card">
          <Row
            title="Sensitivity"
            sub={SENSITIVITY.find((s) => s.value === level)?.sub ?? `Custom: z ≤ ${z}`}
          >
            <Tabs
              value={level}
              items={SENSITIVITY.map((s) => ({ value: s.value, label: s.label }))}
              onChange={(v) => set('alerts', 'drop_z', SENSITIVITY.find((s) => s.value === v)?.z)}
            />
          </Row>
          <Row title="Threshold, z" sub="How far below normal a week must fall; −2 is normal">
            {num('alerts', 'drop_z')}
          </Row>
          <Row title="Minimum clicks a day" sub="Quieter series are too noisy to judge">
            {num('alerts', 'min_daily_clicks')}
          </Row>
          <Row
            title="Pages watched"
            sub="The biggest pages by clicks over 5 weeks; 0 watches only the site"
          >
            {num('alerts', 'pages_watched')}
          </Row>
          <Row title="Page minimum, clicks in 5 weeks" sub="A page below this is not watched">
            {num('alerts', 'page_min_clicks')}
          </Row>
        </div>
      </div>

      <div className="sblock">
        <h2>Tasks</h2>
        <div className="muted">
          How many tasks a site gets on the board. Urgent ones always show.
        </div>
        <div className="card">
          <Row title="Page tasks per site" sub="Rewrites, CTR fixes, drops">
            {num('tasks', 'per_site')}
          </Row>
          <Row title="Missing pages" sub="New pages for demand the site has no page for">
            {num('tasks', 'missing_pages')}
          </Row>
          <Row title="Cannibal pairs" sub="Two pages that split one query">
            {num('tasks', 'cannibals')}
          </Row>
          <Row title="Title mismatches" sub="Pages whose title misses their main queries">
            {num('tasks', 'title_mismatches')}
          </Row>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <Button size="sm" disabled={busy} onClick={() => void save(prune(draft))}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
        {done && <Badge tone="ok">Saved</Badge>}
        {error && (
          <span role="alert" className="small text-[var(--danger)]">
            {error}
          </span>
        )}
      </div>
    </>
  );

  function fallbackLang() {
    return site ? draft.market.language_code : state.defaults.market.language_code;
  }
}

function Row({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <div className="row">
      <div className="grow">
        <b>{title}</b>
        <div className="sub">{sub}</div>
      </div>
      {children}
    </div>
  );
}

/** Drops cleared overrides so a site with nothing of its own follows all sites again. */
function prune(t: Tuning): Tuning {
  const sites = Object.fromEntries(
    Object.entries(t.sites).flatMap(([domain, own]) => {
      const groups = Object.entries(own).flatMap(([g, values]) => {
        const kept = Object.entries(values ?? {}).filter(([, v]) => v !== undefined);
        return kept.length ? [[g, Object.fromEntries(kept)]] : [];
      });
      return groups.length ? [[domain, Object.fromEntries(groups)]] : [];
    }),
  );
  return { ...t, sites };
}
