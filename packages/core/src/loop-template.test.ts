import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { loopWorkflow, SITE_NAME } from './loop-template.ts';

type Step = { run?: string };
type Job = { permissions?: Record<string, string>; steps: Step[] };
type Workflow = { permissions?: unknown; jobs: Record<string, Job> };

const variants = (['claude', 'codex'] as const).flatMap((agent) =>
  [false, true].map((automerge) => ({ agent, automerge })),
);

describe('loopWorkflow', () => {
  it.each(variants)('is valid YAML with job-level permissions and safe scripts: %o', (v) => {
    const wf = parse(
      loopWorkflow({
        site: 'a.example',
        origin: 'https://seo.example',
        ci: 'CI',
        author: 'app/github-actions',
        ...v,
      }),
    ) as Workflow;

    expect(wf.permissions).toBeUndefined();
    expect(Object.keys(wf.jobs)).toEqual(
      v.automerge ? ['run', 'closed', 'merge'] : ['run', 'closed'],
    );
    expect(wf.jobs.closed?.permissions).toEqual({});
    expect(wf.jobs.run?.permissions).toEqual({ contents: 'write', 'pull-requests': 'write' });
    if (v.automerge) expect(wf.jobs.merge?.permissions?.['pull-requests']).toBe('write');

    for (const job of Object.values(wf.jobs))
      for (const step of job.steps) expect(step.run ?? '').not.toContain('${{');
  });

  it('the merge job reports the merge itself, since a token merge triggers no workflow', () => {
    const wf = parse(
      loopWorkflow({
        site: 'a.example',
        origin: 'https://seo.example',
        ci: 'CI',
        author: 'app/github-actions',
        agent: 'claude',
        automerge: true,
      }),
    ) as Workflow;
    const script = wf.jobs.merge?.steps.map((s) => s.run).join('\n') ?? '';
    expect(script.indexOf('gh pr merge')).toBeGreaterThan(-1);
    expect(script.indexOf('/v1/pr-closed')).toBeGreaterThan(script.indexOf('gh pr merge'));
  });

  it('keeps hostile values as plain scalars and refuses a site that is not a domain', () => {
    const base = {
      origin: 'https://seo.example',
      ci: 'CI',
      agent: 'claude',
      automerge: true,
    } as const;
    const wf = parse(
      loopWorkflow({ ...base, site: 'a.example', author: "x'\nevil: 1", ci: 'a]\nevil: 1' }),
    ) as Workflow & { env: Record<string, string>; on: { workflow_run: { workflows: string[] } } };
    expect(Object.keys(wf.env)).toEqual(['SITE', 'ORIGIN', 'AGENT_AUTHOR']);
    expect(wf.env.AGENT_AUTHOR).toBe("x'\nevil: 1");
    expect(wf.on.workflow_run.workflows).toEqual(['a]\nevil: 1']);

    for (const site of ['a.example\nevil: 1', 'a.example: x', '$' + '{{ secrets.X }}', "a'b", ''])
      expect(() => loopWorkflow({ ...base, site, author: 'a' })).toThrow();
    expect(SITE_NAME.test('www.my-site.example')).toBe(true);
  });

  it('lets the agent push only its own branches', () => {
    const text = loopWorkflow({
      site: 'a.example',
      origin: 'https://seo.example',
      ci: 'CI',
      author: 'a',
      agent: 'claude',
      automerge: false,
    });
    expect(text).toContain('Bash(git push origin seoagentmcp/*)');
    expect(text).not.toMatch(/Bash\((git|npm|pnpm|gh pr):\*\)/);
  });

  it('lists the old name of a renamed file too', () => {
    const text = loopWorkflow({
      site: 'a.example',
      origin: 'https://seo.example',
      ci: 'CI',
      author: 'a',
      agent: 'claude',
      automerge: true,
    });
    expect(text).toContain('.filename, (.previous_filename // empty)');
  });
});
