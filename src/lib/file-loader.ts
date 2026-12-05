/**
 * Downloads a document's bytes from /api/documents/[id]/file in parallel
 * Range parts, reporting progress. Parts map 1:1 to the server's mirror
 * chunks, so each part is a single cache lookup on the server.
 */
export async function loadFileBytes(
  url: string,
  size: number,
  chunkSize: number,
  onProgress?: (loaded: number, total: number) => void,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  if (!size || size <= chunkSize) {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(await errorText(res));
    const buf = await res.arrayBuffer();
    onProgress?.(buf.byteLength, buf.byteLength);
    return buf;
  }

  const out = new Uint8Array(size);
  const count = Math.ceil(size / chunkSize);
  let next = 0;
  let loaded = 0;
  const worker = async () => {
    while (next < count) {
      const i = next++;
      const start = i * chunkSize;
      const end = Math.min(size, start + chunkSize) - 1;
      let attempt = 0;
      for (;;) {
        try {
          const res = await fetch(url, { headers: { Range: `bytes=${start}-${end}` }, signal });
          if (!res.ok) throw new Error(await errorText(res));
          const part = new Uint8Array(await res.arrayBuffer());
          out.set(part.subarray(0, end - start + 1), start);
          loaded += end - start + 1;
          onProgress?.(loaded, size);
          break;
        } catch (err) {
          if (signal?.aborted || ++attempt >= 3) throw err;
          await new Promise((r) => setTimeout(r, 400 * attempt));
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, count) }, worker));
  return out.buffer;
}

async function errorText(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return body?.error || `Request failed (${res.status})`;
}
