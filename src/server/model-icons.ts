/** Fixed public asset origin; this is never a URL proxy and never sends credentials. */
const ORIGIN = 'https://models.dev/logos/';
const MAX_BYTES = 64 * 1024;
const cache = new Map<string, { bytes?: Buffer; expires: number }>();
const pending = new Map<string, Promise<Buffer | undefined>>();

/**
 * Crisp built-in SVGs for Pikpam/PikRouter (which isn't hosted on models.dev)
 * plus reliable offline fallbacks for top AI labs/providers if remote fetch fails.
 */
const BUILTIN_SVGS: Record<string, string> = {
  pikrouter:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><linearGradient id="pk" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#3B82F6"/><stop offset="100%" stop-color="#6366F1"/></linearGradient></defs><rect width="32" height="32" rx="8" fill="url(#pk)"/><path d="M10 23V9h7.2c3.2 0 5.3 1.9 5.3 4.8s-2.1 4.9-5.3 4.9h-3.4V23H10zm3.8-7.4h3.1c1.2 0 2-.7 2-1.8s-.8-1.8-2-1.8h-3.1v3.6z" fill="#FFFFFF"/></svg>',
  anthropic:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><g stroke="#D97757" stroke-width="2" stroke-linecap="round"><line x1="12" y1="3" x2="12" y2="21"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="5.6" y1="5.6" x2="18.4" y2="18.4"/><line x1="18.4" y1="5.6" x2="5.6" y2="18.4"/></g></svg>',
  google:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="gm" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#4285F4"/><stop offset="50%" stop-color="#9B72CB"/><stop offset="100%" stop-color="#D96570"/></linearGradient></defs><path d="M12 2C12.8 7.5 16.5 11.2 22 12C16.5 12.8 12.8 16.5 12 22C11.2 16.5 7.5 12.8 2 12C7.5 11.2 11.2 7.5 12 2Z" fill="url(#gm)"/></svg>',
  openai:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#111318" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 4v16M5.1 8l13.8 8M18.9 8L5.1 16"/></svg>',
  deepseek:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="#4D6BFE"/><path d="M7 13.5c1.8-3.8 6.8-5.2 10-2.5-1.4 3.4-5.4 5.5-10 2.5z" fill="#FFFFFF"/></svg>',
  opencode:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><rect x="3" y="3" width="18" height="18" rx="4" stroke="#111318" stroke-width="2.2"/><rect x="8.5" y="8.5" width="7" height="7" rx="1.2" fill="#111318"/></svg>',
  alibaba:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="#615CED"/><path d="M12 6.5l4.8 2.8v5.4L12 17.5l-4.8-2.8V9.3L12 6.5z" fill="none" stroke="#FFFFFF" stroke-width="1.8"/></svg>',
};

async function fetchSvgFromOrigin(urlPath: string): Promise<{ bytes?: Buffer; notFound?: boolean }> {
  try {
    const response = await fetch(ORIGIN + urlPath, { signal: AbortSignal.timeout(4000), redirect: 'error' });
    if (response.status === 404) {
      await response.body?.cancel();
      return { notFound: true };
    }
    if (
      !response.ok ||
      !response.headers.get('content-type')?.startsWith('image/svg+xml') ||
      Number(response.headers.get('content-length')) > MAX_BYTES
    ) {
      await response.body?.cancel();
      return {};
    }
    if (!response.body) return {};
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return {};
      }
      chunks.push(value);
    }
    const image = Buffer.concat(chunks);
    return /<svg\b/i.test(image.toString('utf8')) ? { bytes: image } : {};
  } catch {
    return {};
  }
}

export async function modelIcon(kind: string, id: string): Promise<Buffer | undefined> {
  if (!['lab', 'provider'].includes(kind) || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) return undefined;
  if (id === 'pikrouter') return Buffer.from(BUILTIN_SVGS['pikrouter']!, 'utf8');
  const key = kind + '/' + id;
  const saved = cache.get(key);
  if (saved && saved.expires > Date.now()) return saved.bytes;
  if (pending.has(key)) return pending.get(key);
  if (pending.size >= 32) return undefined;
  const request = (async () => {
    let bytes: Buffer | undefined;
    try {
      // Try exact models.dev path first; only cross-fallback to root <id>.svg on an explicit HTTP 404,
      // then fall back to crisp built-in brand SVG if offline.
      const primary = await fetchSvgFromOrigin((kind === 'lab' ? 'labs/' : '') + id + '.svg');
      bytes = primary.bytes;
      if (!bytes && primary.notFound && kind === 'lab') {
        bytes = (await fetchSvgFromOrigin(id + '.svg')).bytes;
      }
      if (!bytes && BUILTIN_SVGS[id]) {
        bytes = Buffer.from(BUILTIN_SVGS[id]!, 'utf8');
      }
      return bytes;
    } finally {
      if (cache.size >= 128 && !cache.has(key)) cache.delete(cache.keys().next().value!);
      cache.set(key, { bytes, expires: Date.now() + (bytes ? 24 * 60 * 60 * 1000 : 60000) });
      pending.delete(key);
    }
  })();
  pending.set(key, request);
  return request;
}
