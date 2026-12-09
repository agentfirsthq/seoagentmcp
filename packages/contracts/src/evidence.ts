// Stable evidence ids: ev_<kind>_<base32(fnv1a64(site|kind|params))>.
// FNV-1a 64 is not cryptographic; it only needs to be stable and short across runtimes.
const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK = 0xffffffffffffffffn;
const B32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** Recursively sorts object keys so equal params serialize equally at any depth. */
const canonical = (v: unknown): unknown => {
  if (v && typeof (v as { toJSON?: unknown }).toJSON === 'function')
    return canonical((v as { toJSON: () => unknown }).toJSON());
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, canonical((v as Record<string, unknown>)[k])]),
    );
  return v;
};

export function evidenceId(
  site: string,
  kind: 'series' | 'rows' | 'event' | 'change' | 'update',
  params: Record<string, unknown> = {},
): string {
  const input = `${site}|${kind}|${JSON.stringify(canonical(params))}`;
  let h = FNV_OFFSET;
  for (const byte of new TextEncoder().encode(input)) h = ((h ^ BigInt(byte)) * FNV_PRIME) & MASK;
  let out = '';
  for (let i = 0; i < 13; i++, h >>= 5n) out += B32[Number(h & 31n)];
  return `ev_${kind}_${out}`;
}
