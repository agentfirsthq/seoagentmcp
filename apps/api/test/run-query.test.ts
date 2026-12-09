import { env } from 'cloudflare:workers';
import * as q from '@seoagentmcp/core/queries';
import { createDb } from '@seoagentmcp/db';
import { invoke, type ToolCtx } from '@seoagentmcp/mcp';
import { beforeAll, describe, expect, it } from 'vitest';
import migration from '../../../packages/db/migrations/0000_init.sql?raw';
import { sandboxFor } from '../src/sandbox.ts';

// Runs real Worker Loader isolates inside workerd against a D1 built from the migration and seeded here.
const A = 'a.example';
const B = 'b.example';
const FROM = '2026-09-01';
const TO = '2026-11-30';
const PATHS = ['/pricing', '/pricing/enterprise', '/blog/seo-tips', '/docs'];

const day = (i: number) =>
  new Date(Date.parse(`${FROM}T00:00:00Z`) + i * 864e5).toISOString().slice(0, 10);

async function seed() {
  for (const stmt of migration.split('--> statement-breakpoint'))
    if (stmt.trim()) await env.DB.prepare(stmt).run();
  const sql: D1PreparedStatement[] = [];
  const add = (text: string, ...args: unknown[]) => sql.push(env.DB.prepare(text).bind(...args));
  for (const [id, domain] of [
    ['site-a', A],
    ['site-b', B],
  ] as const) {
    add('insert into sites (id, domain, display_name) values (?, ?, ?)', id, domain, domain);
    add(
      "insert into sources (id, site_id, kind, status) values (?, ?, 'gsc', 'ok')",
      `src-${id}`,
      id,
    );
    for (let i = 0; i < 91; i++) {
      let clicks = 0;
      let impressions = 0;
      PATHS.forEach((path, p) => {
        const c = ((i * 7 + p * 3) % 11) + 1;
        const n = c * (10 + p) + i;
        clicks += c;
        impressions += n;
        add(
          'insert into gsc_page_daily (site_id, date, path, clicks, impressions, position) values (?, ?, ?, ?, ?, ?)',
          id,
          day(i),
          path,
          c,
          n,
          3 + p,
        );
      });
      add(
        'insert into gsc_site_daily (site_id, date, clicks, impressions, position) values (?, ?, ?, ?, ?)',
        id,
        day(i),
        clicks,
        impressions,
        4,
      );
    }
  }
  for (const [id, sites, scopes] of [
    ['key-all', null, ['read']],
    ['key-a', [A], ['read']],
    ['key-write', null, ['read', 'write']],
  ] as const)
    add(
      'insert into api_keys (id, name, key_hash, start, sites, scopes) values (?, ?, ?, ?, ?, ?)',
      id,
      id,
      `hash-${id}`,
      'sk_',
      sites ? JSON.stringify(sites) : null,
      JSON.stringify(scopes),
    );
  for (let i = 0; i < sql.length; i += 50) await env.DB.batch(sql.slice(i, i + 50));
}

const ctxFor = (id: string, sites: string[] | null = null): ToolCtx => ({
  t: q.tenant(createDb(env.DB)),
  key: { id, name: id, sites, scopes: ['read'] },
  version: 'test',
  sandbox: sandboxFor(env.LOADER),
});

const run = (code: string, key = ctxFor('key-all'), args: object = {}) =>
  invoke('run_query', { code, ...args }, key);

const counts = async () => {
  const { results: tables } = await env.DB.prepare(
    "select name from sqlite_master where type = 'table' and name not in ('tool_calls', 'd1_migrations', '_cf_KV') and name not like 'sqlite_%'",
  ).all<{ name: string }>();
  const out: Record<string, number> = {};
  for (const { name } of tables)
    out[name] =
      (await env.DB.prepare(`select count(*) n from "${name}"`).first<{ n: number }>())?.n ?? 0;
  return out;
};

beforeAll(seed, 60_000);

describe('run_query', () => {
  it('matches get_pages for pages containing "pricing" over the same window', async () => {
    const ctx = ctxFor('key-all');
    const w = await q.dataWindow(ctx.t);
    const tool = await invoke('get_pages', { site: A, filter: 'pricing', limit: 40 }, ctx);
    const rows = tool?.data as { clicks: number; impressions: number; ctr: number }[];
    const clicks = rows.reduce((n, r) => n + r.clicks, 0);
    const impressions = rows.reduce((n, r) => n + r.impressions, 0);

    const res = await run(
      `const days = await seo.pageDaily({ from: '${w.cur.from}', to: '${w.cur.to}', contains: 'pricing' });
       const sum = (k) => days.reduce((n, r) => n + r[k], 0);
       return { clicks: sum('clicks'), impressions: sum('impressions'), ctr: sum('clicks') / sum('impressions') };`,
      ctx,
      { site: A },
    );

    expect(res?.error).toBeUndefined();
    expect(res?.data).toEqual({ clicks, impressions, ctr: clicks / impressions });
    expect(res?.summary).toMatch(/^1 rows, 1 calls, \d+ ms$/);
    expect(res?.evidence).toEqual([]);
  });

  it('groups pages by month in code', async () => {
    const res = await run(
      `const days = await seo.pageDaily({ site: '${A}', from: '${FROM}', to: '${TO}', contains: 'pricing' });
       const by = {};
       for (const r of days) { const m = r.date.slice(0, 7); by[m] = (by[m] ?? 0) + r.clicks; }
       return Object.keys(by).sort();`,
    );
    expect(res?.data).toEqual(['2026-09', '2026-10', '2026-11']);
  });

  it('gives agent code no network and no bindings', async () => {
    const net = await run("return await fetch('https://example.com');");
    expect(net?.error?.code).toBe('query_error');
    const seen = await run(
      'return [typeof DB, typeof env, Object.keys(globalThis.process?.env ?? {}).length, typeof LOADER];',
      ctxFor('key-all'),
      {
        site: A,
      },
    );
    expect(seen?.data).toEqual(['undefined', 'undefined', 0, 'undefined']);
  });

  it('keeps a key limited to site A out of site B', async () => {
    const key = ctxFor('key-a', [A]);
    const own = await run(
      `return (await seo.siteDaily({ from: '${FROM}', to: '${FROM}' })).length;`,
      key,
    );
    expect(own?.data).toBe(1);

    const other = await run(
      `return await seo.siteDaily({ site: '${B}', from: '${FROM}', to: '${TO}' });`,
      key,
    );
    expect(other?.error?.code).toBe('forbidden_site');
    expect(other?.data).toBeNull();

    const swallowed = await run(
      `try { await seo.pages({ site: '${B}', from: '${FROM}', to: '${TO}' }); } catch {} return 'done';`,
      key,
    );
    expect(swallowed?.error).toBeUndefined();
    expect((await run('return (await seo.sites()).map((s) => s.site);', key))?.data).toEqual([A]);
  });

  it('writes only the tool_calls row for a read-only key, with the code', async () => {
    const before = await counts();
    const callsBefore = (
      await env.DB.prepare('select count(*) n from tool_calls').first<{ n: number }>()
    )?.n;
    const code = `return (await seo.sites()).length;`;
    const res = await run(code);
    expect(res?.data).toBe(2);
    expect(await counts()).toEqual(before);
    const log = await env.DB.prepare(
      'select code, tool from tool_calls order by at desc, rowid desc limit 1',
    ).first<{
      code: string;
      tool: string;
    }>();
    expect(log).toEqual({ code, tool: 'run_query' });
    expect(
      (await env.DB.prepare('select count(*) n from tool_calls').first<{ n: number }>())?.n,
    ).toBe((callsBefore ?? 0) + 1);
  });

  it('answers query_error for a result that is not JSON and still logs the call', async () => {
    const callsBefore = (
      await env.DB.prepare('select count(*) n from tool_calls').first<{ n: number }>()
    )?.n;
    const codes = [
      'return () => 1;',
      'return Symbol("x");',
      'return 10n;',
      'const o = {}; o.o = o; return o;',
    ];
    for (const code of codes) {
      const res = await run(code);
      expect(res?.error?.code).toBe('query_error');
      expect(res?.error?.message).toMatch(/not JSON/);
      expect(res?.error?.message).not.toMatch(/line/);
    }
    expect(
      (await env.DB.prepare('select count(*) n from tool_calls').first<{ n: number }>())?.n,
    ).toBe((callsBefore ?? 0) + codes.length);
  });

  it('survives a hostile thrown value', async () => {
    const res = await run('throw new Proxy({}, { get() { throw 1; } });');
    expect(res?.error?.code).toBe('query_error');
    expect(res?.error?.message).toMatch(/non-Error thrown/);
  });

  describe('limits', () => {
    it('stops after 200 seo calls with query_limit', async () => {
      const res = await run('for (let i = 0; i < 201; i++) await seo.sites(); return 1;');
      expect(res?.error?.code).toBe('query_limit');
      expect(res?.data).toBeNull();
    });

    it('does not let code swallow the call limit', async () => {
      const res = await run(
        'for (let i = 0; i < 300; i++) { try { await seo.sites(); } catch {} } return 1;',
      );
      expect(res?.error?.code).toBe('query_limit');
    });

    it('fails a large result instead of cutting it', async () => {
      const res = await run(
        `return await seo.pageDaily({ site: '${A}', from: '${FROM}', to: '${TO}' });`,
      );
      expect(res?.error?.code).toBe('query_limit');
      expect(res?.data).toBeNull();
    });

    it('answers query_timeout when the code outlasts the wall time', async () => {
      const res = await run('await new Promise((done) => setTimeout(done, 30_000));');
      expect(res?.error?.code).toBe('query_timeout');
      expect(res?.error?.message).toMatch(/5 s/);
    }, 15_000);

    // cpuMs is enforced by production workerd only; locally the loop blocks the whole runtime.
    it.skip('answers query_timeout for a synchronous infinite loop (needs production workerd)', async () => {
      const res = await run('while (true) {}');
      expect(res?.error?.code).toBe('query_timeout');
    }, 15_000);

    it('answers query_timeout when the code never finishes', async () => {
      const res = await run('await new Promise(() => {});');
      expect(res?.error?.code).toBe('query_timeout');
    }, 15_000);
  });

  describe('errors', () => {
    it('names the line of an exception and its text', async () => {
      const res = await run('const a = {};\nconst b = 1;\nreturn a.x.y;');
      expect(res?.error?.code).toBe('query_error');
      expect(res?.error?.message).toMatch(/line 3/);
      expect(res?.error?.message).toMatch(/undefined/);
    });

    it('names the line of a syntax error', async () => {
      const res = await run('const a = 1;\nreturn (;');
      expect(res?.error?.code).toBe('query_error');
      expect(res?.error?.message).toMatch(/Syntax error at line 2/);
    });

    it('names the bad argument of a seo call', async () => {
      const res = await run(
        "return await seo.pages({ from: 'soon', to: '2026-11-30' });",
        ctxFor('key-all'),
        {
          site: A,
        },
      );
      expect(res?.error?.message).toMatch(/invalid_input: seo\.pages: from/);
    });
  });
});
