// note: a name check only, wildcard DNS such as nip.io and rebinding are not caught; the Worker runtime
// cannot reach private addresses anyway, so a self-host elsewhere should also resolve the host and refuse private IPs.
const PRIVATE_TLDS = new Set([
  'localhost',
  'internal',
  'local',
  'localdomain',
  'lan',
  'corp',
  'arpa',
  'test',
  'invalid',
  'home',
  'intranet',
  'example',
]);

/**
 * The address to fetch for a user-supplied URL, or null: https, a public-looking DNS name,
 * no credentials, no port. IP literals in any notation are refused: the URL parser turns decimal and
 * hex forms into dotted quads, and no real top-level domain is numeric.
 */
export function publicHttpsUrl(input: string): URL | null {
  const url = URL.canParse(input) ? new URL(input) : null;
  if (url?.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase().replace(/\.+$/, '');
  const labels = host.split('.');
  const tld = labels.at(-1) ?? '';
  const ok =
    labels.length >= 2 &&
    host.length <= 253 &&
    !host.includes(':') &&
    !/^\d+$/.test(tld) &&
    !/^0x[\da-f]*$/i.test(tld) &&
    !PRIVATE_TLDS.has(tld);
  if (!ok) return null;
  url.hostname = host;
  return url;
}

export const isPublicHttpsUrl = (input: string) => publicHttpsUrl(input) !== null;

/** Follows redirects by hand so every hop passes `publicHttpsUrl`; null when a hop is refused or the hops run out. */
export async function publicFetch(
  url: string,
  init: RequestInit,
  fetcher: typeof fetch,
  hops = 3,
): Promise<{ res: Response; url: string } | null> {
  let target = url;
  for (let hop = 0; hop <= hops; hop++) {
    if (!isPublicHttpsUrl(target)) return null;
    const res = await fetcher(target, { ...init, redirect: 'manual' });
    const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!location) return { res, url: target };
    await res.body?.cancel().catch(() => {});
    target = new URL(location, target).href;
  }
  return null;
}
