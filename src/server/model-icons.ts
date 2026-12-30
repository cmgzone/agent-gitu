/** Fixed public asset origin; this is never a URL proxy and never sends credentials. */
const ORIGIN = 'https://models.dev/logos/';
const MAX_BYTES = 64 * 1024;
const MAX_PENDING = 128;
const MAX_CACHE = 256;
const cache = new Map<string, { bytes?: Buffer; expires: number }>();
const pending = new Map<string, Promise<Buffer | undefined>>();

/**
 * models.dev serves a 200 OK generic 3-sparkle placeholder SVG for missing
 * logos (especially under `labs/<id>.svg`) instead of HTTP 404. Detect that
 * placeholder so we fall back to root `<id>.svg` or our built-in brand SVG.
 */
const GENERIC_PLACEHOLDER_PATH = 'M9.8132 15.9038L9 18.75';

function isGenericPlaceholderSvg(svgText: string): boolean {
  return svgText.includes(GENERIC_PLACEHOLDER_PATH);
}

function ensureSvgDimensions(svgText: string): string {
  const openTagMatch = /<svg\b[^>]*>/i.exec(svgText);
  if (!openTagMatch) return svgText;
  const openTag = openTagMatch[0];
  if (/\bwidth\s*=/.test(openTag) && /\bheight\s*=/.test(openTag)) return svgText;
  let updated = openTag;
  if (!/\bwidth\s*=/.test(updated)) updated = updated.replace(/^<svg\b/i, '<svg width="24"');
  if (!/\bheight\s*=/.test(updated)) updated = updated.replace(/^<svg\b/i, '<svg height="24"');
  return svgText.slice(0, openTagMatch.index) + updated + svgText.slice(openTagMatch.index + openTag.length);
}

/**
 * Crisp built-in SVGs for Pikpam/PikRouter (which isn't hosted on models.dev)
 * plus reliable offline fallbacks for top AI labs/providers when models.dev
 * is unreachable or does not host a logo for that ID.
 */
const BUILTIN_SVGS: Record<string, string> = {
  // Real Pikpam / Agent Gitu code-path mark (from assets/agent-gitu-mark.svg, without SVG blur filter for crisp 16px-36px rasterization).
  pikrouter:
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 256 256"><defs><linearGradient id="pk-bg" x1="24" y1="20" x2="232" y2="236" gradientUnits="userSpaceOnUse"><stop stop-color="#142B62"/><stop offset="1" stop-color="#071127"/></linearGradient><linearGradient id="pk-g" x1="68" y1="72" x2="194" y2="190" gradientUnits="userSpaceOnUse"><stop stop-color="#19D8F4"/><stop offset="0.48" stop-color="#159AF5"/><stop offset="1" stop-color="#315CFF"/></linearGradient></defs><rect width="256" height="256" rx="56" fill="url(#pk-bg)"/><rect x="14" y="14" width="228" height="228" rx="44" fill="none" stroke="#3A78FF" stroke-opacity="0.32" stroke-width="4"/><path d="M190 68H105L68 105v46l37 37h85v-35h-61" fill="none" stroke="url(#pk-g)" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/><path d="M101 111l27 18-27 18" fill="none" stroke="#F4FCFF" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/><circle cx="191" cy="153" r="14" fill="#46E68A"/><circle cx="191" cy="153" r="6" fill="#E9FFF3"/></svg>',
  subq:
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 48 48" fill="currentColor"><rect width="16" height="16"/><rect x="16" y="16" width="16" height="16"/><rect x="32" width="16" height="16"/><rect y="32" width="16" height="16"/><rect x="32" y="32" width="16" height="16"/></svg>',
  anthropic:
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 40 40"><path d="M26.9568 9.88184H22.1265L30.7753 31.7848H35.4917L26.9568 9.88184ZM13.028 9.88184L4.4917 31.7848H9.32203L11.2305 27.1793H20.2166L22.0126 31.6724H26.8444L18.0832 9.88184H13.028ZM12.5783 23.1361L15.4987 15.3853L18.5315 23.1361H12.5783Z" fill="currentColor"/></svg>',
  google:
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 40 40"><path d="M37 20.034C27.8809 20.5837 20.5808 27.8809 20.0326 37H19.966C19.4163 27.8809 12.1177 20.5837 3 20.034V19.9674C12.1191 19.4163 19.4163 12.1191 19.966 3H20.0326C20.5822 12.1191 27.8809 19.4163 37 19.9674V20.034Z" fill="currentColor"/></svg>',
  openai:
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 40 40"><path d="M32.8377 17.282C33.2127 16.25 33.3072 15.218 33.2127 14.1875C33.1197 13.1571 32.7447 12.1251 32.2752 11.1876C31.4322 9.78209 30.2127 8.6571 28.8072 8.0001C27.3072 7.34461 25.7127 7.15711 24.1197 7.53211C23.3698 6.78212 22.5253 6.12512 21.5878 5.65713C20.6503 5.18913 19.5253 5.00013 18.4948 5.00013C16.8851 4.99074 15.3125 5.48246 13.9948 6.40712C12.6824 7.34311 11.7449 8.6571 11.2754 10.1571C10.1504 10.4376 9.21289 10.9071 8.27539 11.4696C7.4324 12.1251 6.77541 12.9696 6.21291 13.8126C5.36992 15.2195 5.08792 16.8125 5.27542 18.407C5.46399 19.9968 6.11605 21.496 7.1504 22.718C6.79608 23.7086 6.66795 24.7659 6.77541 25.8124C6.86991 26.8444 7.2449 27.8749 7.7129 28.8124C8.55739 30.2194 9.77538 31.3444 11.1824 31.9999C12.6824 32.6569 14.2753 32.8444 15.8698 32.4694C16.6198 33.2194 17.4628 33.8749 18.4003 34.3444C19.3378 34.8139 20.4628 34.9999 21.4948 34.9999C23.1043 35.0097 24.6769 34.5185 25.9947 33.5944C27.3072 32.6569 28.2447 31.3444 28.7127 29.8444C29.7719 29.6432 30.7682 29.1934 31.6197 28.5319C32.4627 27.8749 33.2127 27.1249 33.6822 26.1874C34.5251 24.7819 34.8071 23.1875 34.6196 21.5945C34.4322 20 33.8697 18.5015 32.8377 17.282ZM21.5878 33.0304C20.0878 33.0304 18.9628 32.5609 17.9323 31.7179C17.9323 31.7179 18.0253 31.6234 18.1198 31.6234L24.1197 28.1554C24.2862 28.0803 24.4196 27.9469 24.4947 27.7804C24.5698 27.636 24.6021 27.4731 24.5877 27.3109V18.875L27.1197 20.375V27.3124C27.1455 28.0547 27.0215 28.7945 26.755 29.4878C26.4885 30.181 26.085 30.8134 25.5687 31.3473C25.0523 31.8811 24.4337 32.3054 23.7497 32.5949C23.0658 32.8843 22.3305 33.0314 21.5878 33.0304ZM9.49488 27.8749C8.83789 26.7499 8.55739 25.4374 8.83789 24.125C8.83789 24.125 8.93239 24.2195 9.02539 24.2195L15.0253 27.6874C15.1693 27.7638 15.3325 27.7966 15.4948 27.7819C15.6823 27.7819 15.8698 27.7819 15.9628 27.6874L23.2753 23.4695V26.3749L17.1823 29.9374C16.5506 30.3042 15.8527 30.5427 15.1287 30.6393C14.4046 30.7358 13.6686 30.6884 12.9629 30.4999C11.4629 30.1249 10.2449 29.1874 9.49488 27.8749ZM7.9004 14.8445C8.56239 13.7234 9.58826 12.8627 10.8074 12.4056V19.532C10.8074 19.718 10.8074 19.907 10.9004 20C10.9755 20.1665 11.1089 20.2998 11.2754 20.375L18.5878 24.5944L16.0573 26.0944L10.0574 22.625C9.41842 22.2639 8.85742 21.7797 8.40684 21.2004C7.95627 20.6211 7.62506 19.9582 7.4324 19.25C7.05741 17.8445 7.1504 16.157 7.9004 14.8445ZM28.6197 19.625L21.3073 15.407L23.8377 13.9071L29.8377 17.375C30.7752 17.9375 31.5252 18.6875 31.9947 19.625C32.4642 20.5625 32.7447 21.5945 32.6502 22.7195C32.5603 23.7755 32.1699 24.7837 31.5252 25.6249C30.8697 26.4694 30.0252 27.1249 28.9947 27.4999V20.375C28.9947 20.1875 28.9947 20 28.9002 19.907C28.9002 19.907 28.8072 19.718 28.6197 19.625ZM31.1502 15.875C31.1502 15.875 31.0572 15.782 30.9627 15.782L24.9627 12.3126C24.7752 12.2196 24.6822 12.2196 24.4947 12.2196C24.3072 12.2196 24.1197 12.2196 24.0252 12.3126L16.7128 16.532V13.6251L22.8073 10.0626C23.7448 9.50009 24.7752 9.31259 25.9002 9.31259C26.9322 9.31259 27.9627 9.68759 28.9002 10.3446C29.7447 11.0001 30.4947 11.8446 30.8697 12.7821C31.2447 13.7196 31.3377 14.8445 31.1502 15.875ZM15.4003 21.125L12.8699 19.625V12.5946C12.8699 11.5626 13.1503 10.4376 13.7128 9.59459C14.2753 8.6571 15.1198 8.0001 16.0573 7.53211C17.0127 7.05249 18.0956 6.88812 19.1503 7.06261C20.1823 7.15711 21.2128 7.62511 22.0573 8.2821C22.0573 8.2821 21.9628 8.3751 21.8698 8.3751L15.8698 11.8446C15.7033 11.9197 15.57 12.0531 15.4948 12.2196C15.4003 12.4071 15.4003 12.5001 15.4003 12.6876V21.125ZM16.7128 18.125L19.9948 16.25L23.2753 18.125V21.875L19.9948 23.75L16.7128 21.875V18.125Z" fill="currentColor"/></svg>',
  deepseek:
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M19.8 6.4c-.3-.2-.5.1-.7.3-.4.4-.9.7-1.6.7-.9-.1-1.7.2-2.4.9-.2-.9-.7-1.4-1.5-1.8-.6-.3-1-.6-1.3-1.1-.2-.3-.3-.6-.4-.9-.1-.2-.2-.4-.4-.4-.2 0-.3.2-.4.3-.4.7-.5 1.4-.5 2.1 0 1.6.7 2.9 2.1 3.8.2.1.2.2.1.4-.1.3-.2.6-.3.9-.1.2-.2.2-.4.1-.7-.3-1.4-.8-1.9-1.3-1-.9-1.8-2-2.9-2.8-.3-.2-.5-.4-.8-.5-1.1-1.1.2-1.9.5-2 .3-.1.1-.5-.9-.5s-1.9.3-3 .8c-.2.1-.4.1-.5.2-1.1-.2-2.2-.2-3.3-.1-2.1.2-3.8 1.2-5 2.9-1.5 2-1.8 4.4-1.4 6.8.5 2.5 1.8 4.7 3.8 6.3 2.1 1.7 4.5 2.5 7.2 2.4 1.7-.1 3.5-.3 5.6-2.1.5.3 1.1.4 2 .4.7.1 1.4 0 1.9-.1.8-.2.8-.9.5-1.1-2.4-1.1-1.9-.7-2.4-1 1.2-1.4 3.1-3 3.8-7.9.1-.4 0-.6 0-.9 0-.2 0-.3.3-.3.6-.1 1.2-.2 1.7-.5 1.6-.9 2.2-2.3 2.3-3.9 0-.3 0-.5-.3-.7z" fill="currentColor"/></svg>',
  opencode:
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M15.6 17.4H8.4V10.2H15.6V17.4Z" fill="currentColor" fill-opacity="0.4"/><path d="M15.6 6.6H8.4V17.4H15.6V6.6ZM19.2 21H4.8V3H19.2V21Z" fill="currentColor"/></svg>',
  alibaba:
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 40 40"><path d="M37.9998 23.021C33.7998 25.2889 29.5698 27.3649 24.8614 28.3069C23.8114 28.5154 22.6474 28.5154 21.5809 28.3714C20.5639 28.2439 20.0554 27.3484 20.4169 26.4064C20.7619 25.5289 21.2209 24.635 21.8119 23.9C23.0899 22.3025 24.5329 20.849 25.8289 19.268C26.6203 18.2991 27.3335 17.2689 27.9618 16.187C28.4208 15.4205 28.2078 14.4935 27.4038 14.111C26.0584 13.4556 24.6154 12.9936 23.1889 12.4986C23.0239 12.4341 22.7779 12.6096 22.4509 12.7221C22.8604 13.0881 23.1559 13.3596 23.5654 13.727C19.3339 14.447 15.3305 15.467 11.4455 16.874C11.4275 16.9535 11.396 17.0165 11.411 17.0495C11.9855 17.927 11.723 18.5975 10.886 19.1405C10.5611 19.3531 10.2732 19.6176 10.034 19.9235C12.593 20.6735 14.873 20.243 17.0539 18.821C16.9234 18.6305 16.7914 18.455 16.6609 18.263C17.4799 18.407 17.9719 18.854 18.0379 19.556C18.0544 19.7165 17.9569 19.8755 17.9074 20.036C17.7919 19.907 17.6449 19.781 17.5474 19.6355C17.4799 19.5395 17.4634 19.4285 17.4154 19.268C14.8235 20.993 12.035 21.425 8.96751 20.531C8.96751 21.137 8.93451 21.6485 8.98401 22.1435C9.01701 22.574 8.83701 22.766 8.44401 22.9895C7.55752 23.5325 6.63803 24.092 5.90003 24.8105C5.01504 25.6879 5.34354 26.7589 6.54053 27.2059C7.90102 27.7159 9.329 27.7309 10.7555 27.5569C12.4445 27.3484 14.1005 27.0769 15.9394 26.8219C13.79 27.8269 11.6735 28.5319 9.4445 28.8169C7.88452 29.0269 6.32753 29.1379 4.78554 28.6909C2.57156 28.0684 1.58607 26.4394 2.16057 24.251C2.70206 22.2065 4.01455 20.5775 5.42454 19.076C10.133 14.078 16.0864 11.5401 22.9744 11.0286C24.5824 10.9176 26.2069 11.1246 27.7143 11.7951C29.8308 12.7536 30.7173 14.78 29.6838 16.826C29.0118 18.1835 28.0758 19.4285 27.1413 20.6585C26.2234 21.872 25.1899 22.9895 24.2224 24.155C23.9434 24.506 23.6809 24.875 23.4679 25.2724C23.0569 26.0224 23.3359 26.5174 24.2059 26.4394C26.0254 26.2624 27.8808 26.1199 29.6358 25.6729C32.2098 25.0174 34.7193 24.092 37.2618 23.2775C37.5243 23.213 37.7703 23.117 37.9998 23.0225V23.021Z" fill="currentColor"/></svg>',
  zai:
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 40 40"><path d="M20.1312 7.50002L17.4088 11.1913H5.81625L8.5375 7.50002H20.1325H20.1312ZM34.0675 28.81L31.3475 32.5H19.795L22.5125 28.81H34.0675ZM35 7.50002L16.58 32.5H5L23.42 7.50002H35Z" fill="currentColor"/></svg>',
  openrouter:
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M728.039 234C819.325 234 893.323 308.62 893.323 400.668C893.323 492.716 819.325 567.336 728.039 567.336L891.984 732.656C912.81 753.655 898.061 789.56 868.613 789.56H397.472C245.333 789.56 122 665.193 122 511.78C122 358.367 245.333 234 397.472 234H728.039ZM397.472 345.112C306.189 345.112 232.189 419.732 232.189 511.78C232.189 603.828 306.189 678.448 397.472 678.448C488.756 678.448 562.756 603.828 562.756 511.78C562.756 419.732 488.756 345.112 397.472 345.112Z" fill="currentColor" transform="scale(0.0234375)"/></svg>',
};

async function fetchSvgFromOrigin(urlPath: string): Promise<{ bytes?: Buffer; notFound?: boolean }> {
  try {
    const response = await fetch(ORIGIN + urlPath, { signal: AbortSignal.timeout(8000), redirect: 'error' });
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
    const text = Buffer.concat(chunks).toString('utf8');
    if (!/<svg\b/i.test(text)) return {};
    if (isGenericPlaceholderSvg(text)) return { notFound: true };
    return { bytes: Buffer.from(ensureSvgDimensions(text), 'utf8') };
  } catch {
    return {};
  }
}

export function clearModelIconCache(): void {
  cache.clear();
  pending.clear();
}

export async function modelIcon(kind: string, id: string): Promise<Buffer | undefined> {
  if (!['lab', 'provider'].includes(kind) || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) return undefined;
  if (id === 'pikrouter') return Buffer.from(BUILTIN_SVGS['pikrouter']!, 'utf8');
  const key = kind + '/' + id;
  const saved = cache.get(key);
  if (saved && saved.expires > Date.now()) return saved.bytes;
  if (pending.has(key)) return pending.get(key);
  if (pending.size >= MAX_PENDING) {
    return BUILTIN_SVGS[id] ? Buffer.from(BUILTIN_SVGS[id]!, 'utf8') : undefined;
  }
  const request = (async () => {
    let bytes: Buffer | undefined;
    try {
      // Try exact models.dev path first. Because models.dev returns HTTP 200
      // with a generic sparkle placeholder for missing `labs/<id>.svg` entries,
      // treat both HTTP 404 and the sparkle placeholder as `notFound` so we
      // cleanly fall back to root `<id>.svg`, then to BUILTIN_SVGS offline.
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
      if (cache.size >= MAX_CACHE && !cache.has(key)) cache.delete(cache.keys().next().value!);
      cache.set(key, { bytes, expires: Date.now() + (bytes ? 24 * 60 * 60 * 1000 : 15_000) });
      pending.delete(key);
    }
  })();
  pending.set(key, request);
  return request;
}
