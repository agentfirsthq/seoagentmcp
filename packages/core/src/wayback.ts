// Internet Archive: the capture list from the CDX API and the raw HTML of one capture.
import { readText } from './http-body.ts';
import { CRAWLER_UA } from './sitemap.ts';

export type Capture = { timestamp: string; digest: string };

const CAPTURE_BYTES = 1_500_000;
const LIST_BYTES = 200_000;
const timeout = () => AbortSignal.timeout(15_000);
const headers = { 'user-agent': CRAWLER_UA };

/** Distinct 200 captures of a URL, oldest first: collapsing on the digest drops repeats of one version. */
export async function captures(url: string, fetcher: typeof fetch = fetch): Promise<Capture[]> {
  const q = new URLSearchParams({
    url,
    output: 'json',
    fl: 'timestamp,digest',
    filter: 'statuscode:200',
    collapse: 'digest',
    limit: '-8',
  });
  try {
    const res = await fetcher(`https://web.archive.org/cdx/search/cdx?${q}`, {
      headers,
      signal: timeout(),
    });
    const body = await readText(res, LIST_BYTES);
    if (body === null) return [];
    const [, ...list] = JSON.parse(body) as string[][];
    return list.flatMap(([timestamp, digest]) =>
      timestamp && digest ? [{ timestamp, digest }] : [],
    );
  } catch {
    return [];
  }
}

export const captureDay = (timestamp: string) =>
  `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)}`;

export async function captureHtml(
  url: string,
  timestamp: string,
  fetcher: typeof fetch = fetch,
): Promise<string | null> {
  try {
    const res = await fetcher(`https://web.archive.org/web/${timestamp}id_/${url}`, {
      headers,
      redirect: 'follow',
      signal: timeout(),
    });
    return await readText(res, CAPTURE_BYTES);
  } catch {
    return null;
  }
}
