// Reads a response body under a byte cap: the cap is checked while the stream is read, so a
// huge body or a gzip bomb is abandoned as soon as it passes the limit.
const GZIP_SLICE = 4096;

async function drain(stream: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) {
        await reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Small input slices keep one decompressed chunk small, so the cap bites before memory grows. */
const slices = (bytes: Uint8Array) => {
  let at = 0;
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      if (at >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(at, at + GZIP_SLICE));
      at += GZIP_SLICE;
    },
  });
};

/**
 * Body text, or null when the status is not 2xx (unless `anyStatus`), the body is over `max`
 * bytes, or, with `gzip`, it inflates to more than `max`.
 */
export async function readText(
  res: Response,
  max: number,
  opts: { gzip?: boolean; anyStatus?: boolean } = {},
): Promise<string | null> {
  if (!(res.ok || opts.anyStatus) || Number(res.headers.get('content-length')) > max) return null;
  const raw = res.body ? await drain(res.body, max) : new Uint8Array();
  if (!raw) return null;
  const packed = opts.gzip && raw[0] === 0x1f && raw[1] === 0x8b;
  const bytes = packed
    ? await drain(slices(raw).pipeThrough(new DecompressionStream('gzip')), max)
    : raw;
  return bytes && new TextDecoder().decode(bytes);
}
