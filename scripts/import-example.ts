// pnpm db:import-example: loads the example site-import bundle and the demo dashboards into the
// local D1, the way a user's agent would after onboarding, so the fixtures carry them.

import { readFileSync } from 'node:fs';
import { Dashboard, SiteImport, siteImportExample } from '@seoagentmcp/contracts';
import { importSiteData, saveDashboard, tenant } from '@seoagentmcp/core/queries';
import { localDb } from '@seoagentmcp/db/local';

const { db, dispose } = await localDb();
const report = await importSiteData(tenant(db), SiteImport.parse(siteImportExample), {
  dryRun: false,
  agent: 'claude',
});
console.log(JSON.stringify(report));
const dashboards = Dashboard.array().parse(
  JSON.parse(readFileSync('packages/contracts/fixtures/dashboards.json', 'utf8')),
);
for (const d of dashboards) await saveDashboard(tenant(db), d);
console.log(`dashboards: ${dashboards.length}`);
await dispose();
