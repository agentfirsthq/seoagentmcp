// One path key for every source: GSC sends full URLs, GoatCounter a path with a query, Umami a bare
// path. Strip scheme, host, query and fragment, decode, collapse slashes, lowercase, drop the
// trailing slash; the root is always `/`.
export function normalizePath(input: string): string {
  let s = input.trim();

  const scheme = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i.exec(s);
  if (scheme) s = s.slice(scheme[0].length);
  else if (s.startsWith('//')) s = s.replace(/^\/\/[^/?#]*/, '');

  const cut = s.search(/[?#]/);
  if (cut >= 0) s = s.slice(0, cut);

  try {
    s = decodeURIComponent(s);
  } catch {}

  s = s.replace(/\/{2,}/g, '/');
  if (!s.startsWith('/')) s = `/${s}`;
  s = s.toLowerCase();
  if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
  return s || '/';
}
