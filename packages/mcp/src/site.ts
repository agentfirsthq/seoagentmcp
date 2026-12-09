import type { ErrorCode } from '@seoagentmcp/contracts';

export type SiteChoice =
  | { site: string }
  | { error: { code: ErrorCode; message: string; candidates: string[] } };

const bare = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/^[a-z-]+:(\/\/)?/, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');

/** Picks the site a tool works on: the requested one if the key may read it, or the only one it may. */
export function resolveSite(
  requested: string | undefined,
  allowed: string[],
  all: string[],
): SiteChoice {
  const candidates = allowed;
  if (requested === undefined || requested.trim() === '') {
    if (allowed.length === 1) return { site: allowed[0] as string };
    return allowed.length === 0
      ? {
          error: {
            code: 'site_not_found',
            message: 'This key reads no sites.',
            candidates: allowed,
          },
        }
      : {
          error: {
            code: 'site_ambiguous',
            message: `This key reads ${allowed.length} sites; pass "site".`,
            candidates,
          },
        };
  }
  const want = bare(requested);
  const site = allowed.find((d) => bare(d) === want);
  if (site) return { site };
  return all.some((d) => bare(d) === want)
    ? {
        error: {
          code: 'forbidden_site',
          message: `This key may not read ${requested}.`,
          candidates,
        },
      }
    : { error: { code: 'site_not_found', message: `No site ${requested}.`, candidates } };
}
