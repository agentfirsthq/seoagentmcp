import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import * as q from '@seoagentmcp/core/queries';
import { createDb } from '@seoagentmcp/db';

const RECHECKS = 5;

/**
 * Sleeps until each verdict window is due, then judges the change on final Search Console days.
 * A back-dated change is judged at once. Late data is rechecked daily; a window still incomplete after RECHECKS days is written inconclusive.
 */
export class Verdict extends WorkflowEntrypoint<Env, { changeId: string }> {
  async run(event: WorkflowEvent<{ changeId: string }>, step: WorkflowStep) {
    const { changeId } = event.payload;
    const t = q.tenant(createDb(this.env.DB));
    const date = await step.do(
      'change',
      async () => (await q.getVerdict(t, changeId))?.change.date ?? null,
    );
    if (!date) return;
    for (const w of q.VERDICT_WINDOWS) {
      const due = new Date(`${q.verdictDue(date, w)}T06:30:00Z`);
      if (due.getTime() > Date.now()) await step.sleepUntil(`wait ${w}d`, due);
      for (let i = 0; i <= RECHECKS; i++) {
        const final = i === RECHECKS;
        const outcome = await step.do(`verdict ${w}d #${i}`, async () => {
          const v = await q.checkVerdict(t, changeId, w);
          return v && (v.ready || final) ? q.saveVerdict(t, v, { final }) : null;
        });
        if (outcome) break;
        if (!final) await step.sleep(`recheck ${w}d #${i}`, '1 day');
      }
    }
  }
}

/** Starts the verdict run of a change; a second start for the same change is a no-op. */
export async function scheduleVerdict(env: Env, changeId: string) {
  const id = `verdict-${changeId}`;
  try {
    return (await env.VERDICT.create({ id, params: { changeId } })).id;
  } catch (err) {
    if (String(err).includes('already exists')) return id;
    throw err;
  }
}
