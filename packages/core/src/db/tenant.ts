import { type Db, schema } from '@seoagentmcp/db';
import { eq, type SQL, sql } from 'drizzle-orm';

// The only way apps reach tables: every query takes a Tenant and filters through ownedSites()
// (Biome forbids importing the schema elsewhere). One installation has one owner, so the tenant is
// the whole database; a cloud version would give each workspace its own D1 behind the same type.
export type Tenant = { readonly db: Db };

export const tenant = (db: Db): Tenant => ({ db });

export const owned = (_t: Tenant, domain?: string): SQL =>
  domain === undefined ? sql`1` : eq(schema.sites.domain, domain);

export const ownedSites = (t: Tenant, domain?: string): SQL =>
  sql`(select ${schema.sites.id} from ${schema.sites} where ${owned(t, domain)})`;
