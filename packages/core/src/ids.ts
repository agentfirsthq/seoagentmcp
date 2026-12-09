import { createHash } from 'node:crypto';

/** Deterministic v5-shaped uuid, so re-running an import upserts the same rows. */
export const stableUuid = (...parts: (string | number)[]) => {
  const h = createHash('sha1').update(parts.join('|')).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
