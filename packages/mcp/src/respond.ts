import type { ErrorCode, ToolResponse } from '@seoagentmcp/contracts';

// note: tokens are estimated as chars / 4, real tokenizers differ by ~20%; swap in a tokenizer if
// the limit starts to bite.
const estimateTokens = (v: unknown) => Math.ceil(JSON.stringify(v).length / 4);

export const DEFAULT_MAX_TOKENS = 4000;

type Draft<T> = Pick<ToolResponse<T>, 'summary' | 'data'> &
  Partial<Omit<ToolResponse<T>, 'summary' | 'data' | 'tokens'>>;

export function respond<T>(draft: Draft<T>): ToolResponse<T> {
  const body: ToolResponse<T> = {
    evidence: [],
    next_actions: [],
    data_status: 'ok',
    ...draft,
    tokens: 0,
  };
  body.tokens = estimateTokens(body);
  return body;
}

export const fail = (code: ErrorCode, message: string, candidates?: string[]) =>
  respond({
    summary: message,
    data: null,
    data_status: 'no_data',
    error: { code, message, ...(candidates ? { candidates } : {}) },
  });

/** Takes rows from the cursor until `limit` rows or `maxTokens` is reached; the rest goes to the next cursor. */
export function page<T>(
  rows: T[],
  opts: { limit: number; cursor?: string | undefined; maxTokens: number },
) {
  const start = Number(opts.cursor ?? 0) || 0;
  const items: T[] = [];
  let tokens = 0;
  for (const row of rows.slice(start, start + opts.limit)) {
    tokens += estimateTokens(row);
    if (items.length > 0 && tokens > opts.maxTokens) break;
    items.push(row);
  }
  const next = start + items.length;
  return { items, cursor: next < rows.length ? String(next) : undefined };
}
