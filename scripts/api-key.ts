// pnpm api-key --name ci [--site example.com ...]: issues an API key for the local D1 and prints it
// once. Without --site the key reads every site.
import { parseArgs } from 'node:util';
import { createApiKey, tenant } from '@seoagentmcp/core/queries';
import { localDb } from '@seoagentmcp/db/local';

const { values } = parseArgs({
  options: { name: { type: 'string', default: 'agent' }, site: { type: 'string', multiple: true } },
});
const { db, dispose } = await localDb();
const { id, key } = await createApiKey(tenant(db), {
  name: values.name,
  sites: values.site ?? null,
  scopes: ['read'],
});
console.log(`id   ${id}\nkey  ${key}\nsites ${values.site?.join(', ') ?? 'all'}`);
await dispose();
