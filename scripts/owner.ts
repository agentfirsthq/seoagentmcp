// pnpm set-owner --email you@example.com --password '...': creates the owner in the local D1 with a
// password sign-in, or resets the password. On a deploy the owner is created at /signin instead.
import { parseArgs } from 'node:util';
import { setOwnerPassword, tenant } from '@seoagentmcp/core/queries';
import { localDb } from '@seoagentmcp/db/local';
import { hashPassword } from 'better-auth/crypto';

const { values } = parseArgs({
  options: { email: { type: 'string' }, password: { type: 'string' } },
});
if (!values.email || !values.password || values.password.length < 8)
  throw new Error('usage: pnpm set-owner --email <address> --password <8+ characters>');
const { db, dispose } = await localDb();
await setOwnerPassword(tenant(db), values.email.toLowerCase(), await hashPassword(values.password));
console.log(`owner ${values.email}: password set`);
await dispose();
