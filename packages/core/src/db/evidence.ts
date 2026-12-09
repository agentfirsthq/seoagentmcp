import { schema } from '@seoagentmcp/db';
import { eq, sql } from 'drizzle-orm';
import { chunks } from './import.ts';
import type { Tenant } from './tenant.ts';

const EVIDENCE_KEPT = 2000;

export type EvidenceRecord = {
  id: string;
  site: string;
  kind: string;
  params: Record<string, unknown>;
};

export async function saveEvidence(t: Tenant, refs: EvidenceRecord[]): Promise<void> {
  if (!refs.length) return;
  for (const part of chunks(schema.evidence, refs))
    await t.db
      .insert(schema.evidence)
      .values(part)
      .onConflictDoUpdate({
        target: schema.evidence.id,
        set: { createdAt: sql`excluded.created_at` },
      });
  await t.db.run(sql`delete from evidence where id not in
    (select id from evidence order by created_at desc limit ${EVIDENCE_KEPT})`);
}

export async function getEvidence(t: Tenant, id: string): Promise<EvidenceRecord | null> {
  const [row] = await t.db
    .select({
      id: schema.evidence.id,
      site: schema.evidence.site,
      kind: schema.evidence.kind,
      params: schema.evidence.params,
    })
    .from(schema.evidence)
    .where(eq(schema.evidence.id, id));
  return row ?? null;
}
