import { type AnyD1Database, drizzle } from 'drizzle-orm/d1';
import * as schema from './schema.ts';

export const createDb = (d1: AnyD1Database) => drizzle(d1, { schema });
export type Db = ReturnType<typeof createDb>;
export * as schema from './schema.ts';
export { now } from './schema.ts';
