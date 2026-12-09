// Finds `<name …>…</name>` blocks with indexOf and sticky matches, so unclosed tags in hostile
// markup cost linear time; a lazy regex per tag start is quadratic on `<url <url <url …`.
export type Block = { start: number; end: number; innerStart: number; innerEnd: number };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const findAt = (src: string, token: string, re: RegExp, from: number) => {
  for (let i = src.indexOf(token, from); i >= 0; i = src.indexOf(token, i + token.length)) {
    re.lastIndex = i;
    const m = re.exec(src);
    if (m) return { at: i, length: m[0].length };
  }
  return null;
};

export function scanBlocks(
  src: string,
  name: string,
  limit = Number.POSITIVE_INFINITY,
  prefixed = true,
): Block[] {
  const ns = prefixed ? '(?:[\\w-]+:)?' : '';
  const open = new RegExp(`<${ns}${escapeRe(name)}(?![\\w:-])`, 'iy');
  const close = new RegExp(`</${ns}${escapeRe(name)}\\s*>`, 'iy');
  const out: Block[] = [];
  let at = 0;
  while (out.length < limit) {
    const start = findAt(src, '<', open, at)?.at;
    if (start === undefined) break;
    const gt = src.indexOf('>', start);
    if (gt < 0) break;
    const end = findAt(src, '</', close, gt + 1);
    if (!end) break;
    out.push({ start, end: end.at + end.length, innerStart: gt + 1, innerEnd: end.at });
    at = end.at + end.length;
  }
  return out;
}

const MAX_TAG = 8000;

// A tag ends at the first `>` and scanning resumes after it, so `<meta <meta <meta …>` is one tag, not n².
export function scanTags(src: string, name: string, limit = Number.POSITIVE_INFINITY): string[] {
  const open = new RegExp(`<${escapeRe(name)}(?![\\w:-])`, 'iy');
  const out: string[] = [];
  let at = 0;
  while (out.length < limit) {
    const start = findAt(src, '<', open, at)?.at;
    if (start === undefined) break;
    const gt = src.indexOf('>', start);
    if (gt < 0) break;
    if (gt - start <= MAX_TAG) out.push(src.slice(start, gt + 1));
    at = gt + 1;
  }
  return out;
}

export function withoutTags(html: string, fill = ' ') {
  let out = '';
  let at = 0;
  for (let lt = html.indexOf('<'); lt >= 0; lt = html.indexOf('<', at)) {
    const gt = html.indexOf('>', lt);
    if (gt < 0) break;
    out += html.slice(at, lt) + fill;
    at = gt + 1;
  }
  return out + html.slice(at);
}
