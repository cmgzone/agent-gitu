import { existsSync, readFileSync, statSync } from 'node:fs';
import nodePath from 'node:path';

export type ProjectPreviewKind = 'screenshot' | 'html' | 'card';

export interface ProjectPreviewSessionLike {
  runId: string;
  projectPath?: string;
  updatedAt?: string;
  finishedAt?: string;
  startedAt?: string;
  events?: Array<{ text: string; t?: string }>;
  files?: Array<{
    id: string;
    runId: string;
    name: string;
    mime: string;
    kind: string;
    createdAt: string;
    path: string;
  }>;
}

export interface ProjectPreviewInfo {
  previewUrl: string;
  previewKind: ProjectPreviewKind;
  livePreviewUrl?: string;
  stackLabel?: string;
  appTitle?: string;
}

export interface ProjectThumbnailPayload {
  mime: string;
  body: Buffer;
}

const SCREENSHOT_MIME_RE = /^image\/(png|jpeg|jpg|webp|gif)$/i;
const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

const PROJECT_PREVIEW_IMAGE_CANDIDATES = [
  '.gitu/preview.png',
  '.agentgitu/preview.png',
  '.hermes/preview.png',
  'preview.png',
  'preview.webp',
  'preview.jpg',
  'screenshot.png',
  'public/og-image.png',
  'public/og.png',
  'public/preview.png',
  'og-image.png',
  'docs/preview.png',
  'docs/screenshot.png',
  'assets/preview.png',
];

const HTML_ENTRY_CANDIDATES = [
  'dist/index.html',
  'build/index.html',
  'out/index.html',
  'public/index.html',
  'index.html',
];

function normPathKey(raw?: string): string {
  if (!raw) return '';
  return nodePath.resolve(raw).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function escapeXml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripTags(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function safeReadUtf8(filePath: string, maxBytes = 64_000): string {
  try {
    const st = statSync(filePath);
    if (!st.isFile() || st.size === 0) return '';
    const buf = readFileSync(filePath);
    return buf.subarray(0, maxBytes).toString('utf8');
  } catch {
    return '';
  }
}

function findProjectPreviewImageOnDisk(projectPath: string): { absPath: string; mime: string; mtimeMs: number } | null {
  for (const rel of PROJECT_PREVIEW_IMAGE_CANDIDATES) {
    const abs = nodePath.join(projectPath, rel);
    try {
      if (!existsSync(abs)) continue;
      const st = statSync(abs);
      if (!st.isFile() || st.size <= 0 || st.size > 10 * 1024 * 1024) continue;
      const ext = nodePath.extname(abs).toLowerCase();
      const mime = IMAGE_MIME_BY_EXT[ext] ?? 'image/png';
      return { absPath: abs, mime, mtimeMs: Math.floor(st.mtimeMs) };
    } catch {
      continue;
    }
  }
  return null;
}

function findLatestSessionScreenshot(
  projectPath: string,
  sessions: ProjectPreviewSessionLike[],
): { runId: string; fileId: string; absPath: string; mime: string; createdAt: string } | null {
  const targetKey = normPathKey(projectPath);
  if (!targetKey) return null;
  const matching = sessions
    .filter((s) => normPathKey(s.projectPath) === targetKey && Array.isArray(s.files) && s.files.length > 0)
    .sort((a, b) =>
      String(b.updatedAt || b.finishedAt || b.startedAt || '').localeCompare(
        String(a.updatedAt || a.finishedAt || a.startedAt || ''),
      ),
    );

  // Prefer agent-captured output screenshots first, then any image file.
  for (const preferAgent of [true, false]) {
    for (const sess of matching) {
      const files = [...(sess.files ?? [])].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      for (const file of files) {
        if (preferAgent && file.kind !== 'assistant' && file.kind !== 'output') continue;
        if (!SCREENSHOT_MIME_RE.test(file.mime || '')) continue;
        try {
          if (!file.path || !existsSync(file.path)) continue;
          const st = statSync(file.path);
          if (!st.isFile() || st.size <= 0) continue;
          return {
            runId: file.runId || sess.runId,
            fileId: file.id,
            absPath: file.path,
            mime: file.mime,
            createdAt: file.createdAt,
          };
        } catch {
          continue;
        }
      }
    }
  }
  return null;
}

function findLatestSessionBrowseshot(
  projectPath: string,
  sessions: ProjectPreviewSessionLike[],
): { mime: string; body: Buffer; stamp: string } | null {
  const targetKey = normPathKey(projectPath);
  if (!targetKey) return null;
  const matching = sessions
    .filter((s) => normPathKey(s.projectPath) === targetKey && Array.isArray(s.events) && s.events.length > 0)
    .sort((a, b) =>
      String(b.updatedAt || b.finishedAt || b.startedAt || '').localeCompare(
        String(a.updatedAt || a.finishedAt || a.startedAt || ''),
      ),
    );
  for (const sess of matching) {
    const events = sess.events ?? [];
    for (let i = events.length - 1; i >= 0; i--) {
      const text = events[i]?.text ?? '';
      if (!text.startsWith('browseshot ')) continue;
      const dataUrl = text.slice(11).trim();
      const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/i);
      if (!match?.[1] || !match[2]) continue;
      try {
        const body = Buffer.from(match[2], 'base64');
        if (body.length > 0) {
          return { mime: match[1].toLowerCase(), body, stamp: events[i]?.t || sess.updatedAt || sess.startedAt || '' };
        }
      } catch {
        continue;
      }
    }
  }
  return null;
}

export function findProjectHtmlEntry(projectPath: string): { absPath: string; rootDir: string; mtimeMs: number } | null {
  for (const rel of HTML_ENTRY_CANDIDATES) {
    const abs = nodePath.join(projectPath, rel);
    try {
      if (!existsSync(abs)) continue;
      const st = statSync(abs);
      if (!st.isFile() || st.size <= 0) continue;
      return { absPath: abs, rootDir: nodePath.dirname(abs), mtimeMs: Math.floor(st.mtimeMs) };
    } catch {
      continue;
    }
  }
  return null;
}

interface DetectedProjectMeta {
  stackLabel: string;
  appTitle: string;
  subtitle: string;
  deviceFrame: 'browser' | 'phone';
  accent: string;
  bg: string;
  surface: string;
  text: string;
  muted: string;
  navItems: string[];
  routeHint: string;
  isHtml: boolean;
  canIframeHtml: boolean;
  htmlEntry?: { absPath: string; rootDir: string; mtimeMs: number };
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const FALLBACK_PALETTES = [
  { bg: '#0f172a', surface: '#1e293b', accent: '#38bdf8', text: '#f8fafc', muted: '#94a3b8' },
  { bg: '#111827', surface: '#1f2937', accent: '#34d399', text: '#f9fafb', muted: '#9ca3af' },
  { bg: '#18181b', surface: '#27272a', accent: '#a78bfa', text: '#fafafa', muted: '#a1a1aa' },
  { bg: '#0c1220', surface: '#172033', accent: '#fb923c', text: '#f8fafc', muted: '#94a3b8' },
  { bg: '#141418', surface: '#22222a', accent: '#f472b6', text: '#f8fafc', muted: '#a1a1aa' },
];

function extractColorHex(raw: string, pattern: RegExp): string | undefined {
  const m = raw.match(pattern);
  const val = m?.[1]?.trim();
  if (!val) return undefined;
  if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(val)) return val;
  return undefined;
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (full.length !== 6) return false;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62;
}

function detectProjectMeta(projectPath: string, fallbackName?: string): DetectedProjectMeta {
  const folderName = fallbackName?.trim() || nodePath.basename(projectPath) || 'Project';
  const palette = FALLBACK_PALETTES[hashSeed(projectPath) % FALLBACK_PALETTES.length]!;
  let stackLabel = 'Project';
  let appTitle = folderName;
  let subtitle = '';
  let deviceFrame: 'browser' | 'phone' = 'browser';
  let accent = palette.accent;
  let bg = palette.bg;
  let surface = palette.surface;
  let text = palette.text;
  let muted = palette.muted;
  let navItems: string[] = ['Home', 'Features', 'About'];
  let routeHint = `${folderName.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}.app`;

  // 1. Package / manifest detection
  const pkgPath = nodePath.join(projectPath, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(safeReadUtf8(pkgPath, 32_000) || '{}') as Record<string, unknown>;
      const deps = {
        ...((pkg['dependencies'] as Record<string, unknown>) ?? {}),
        ...((pkg['devDependencies'] as Record<string, unknown>) ?? {}),
      };
      if (typeof pkg['description'] === 'string' && pkg['description'].trim()) {
        subtitle = pkg['description'].trim().slice(0, 96);
      }
      if ('next' in deps) stackLabel = 'Next.js';
      else if ('expo' in deps || 'react-native' in deps) {
        stackLabel = 'Expo / React Native';
        deviceFrame = 'phone';
      } else if ('vite' in deps && 'react' in deps) stackLabel = 'React · Vite';
      else if ('react' in deps) stackLabel = 'React';
      else if ('vue' in deps || 'nuxt' in deps) stackLabel = 'nuxt' in deps ? 'Nuxt' : 'Vue';
      else if ('svelte' in deps) stackLabel = 'Svelte';
      else if ('astro' in deps) stackLabel = 'Astro';
      else if ('express' in deps || 'fastify' in deps || 'hono' in deps) stackLabel = 'Node API';
      else stackLabel = 'Node.js';
    } catch {
      stackLabel = 'Node.js';
    }
  } else if (existsSync(nodePath.join(projectPath, 'pubspec.yaml'))) {
    stackLabel = 'Flutter';
    deviceFrame = 'phone';
  } else if (
    existsSync(nodePath.join(projectPath, 'build.gradle.kts')) ||
    existsSync(nodePath.join(projectPath, 'app/build.gradle.kts')) ||
    existsSync(nodePath.join(projectPath, 'AndroidManifest.xml'))
  ) {
    stackLabel = 'Android';
    deviceFrame = 'phone';
  } else if (existsSync(nodePath.join(projectPath, 'pyproject.toml')) || existsSync(nodePath.join(projectPath, 'requirements.txt'))) {
    stackLabel = 'Python';
  } else if (existsSync(nodePath.join(projectPath, 'Cargo.toml'))) {
    stackLabel = 'Rust';
  } else if (existsSync(nodePath.join(projectPath, 'go.mod'))) {
    stackLabel = 'Go';
  }

  // 2. HTML metadata & CSS theme extraction (when HTML exists)
  const htmlEntry = findProjectHtmlEntry(projectPath);
  let canIframeHtml = false;
  if (htmlEntry) {
    if (stackLabel === 'Project') stackLabel = 'Web Site';
    const html = safeReadUtf8(htmlEntry.absPath, 48_000);
    const hasInlineStyle = /<style\b[^>]*>[\s\S]*?\{[\s\S]*?\}[\s\S]*?<\/style>/i.test(html);
    const hasExternalCdnCss = /<link[^>]+rel=["']stylesheet["'][^>]+href=["']https?:\/\//i.test(html) || /cdn\.tailwindcss\.com/i.test(html);
    const looksLikeJsSpaShell =
      /<script[^>]+type=["']module["'][^>]+src=["'][^"']*\/src\//i.test(html) ||
      /<div\s+id=["'](?:root|app|__next)["']\s*>\s*<\/div>/i.test(html);
    let hasLocalCssFile = false;
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch?.[1]) {
      const t = stripTags(titleMatch[1]).slice(0, 56);
      if (t) appTitle = t;
    }
    const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const h1Text = h1Match?.[1] ? stripTags(h1Match[1]).slice(0, 60) : '';
    if (h1Text) {
      if (appTitle === folderName) appTitle = h1Text;
      else if (!subtitle) subtitle = h1Text;
    }
    if (!subtitle) {
      const descMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
      const pMatch = html.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      const candidate = descMatch?.[1] ? stripTags(descMatch[1]) : pMatch?.[1] ? stripTags(pMatch[1]) : '';
      if (candidate) subtitle = candidate.slice(0, 96);
    }
    const navMatch = html.match(/<nav[^>]*>([\s\S]*?)<\/nav>/i);
    if (navMatch?.[1]) {
      const links = [...navMatch[1].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)]
        .map((m) => stripTags(m[1] || ''))
        .filter((s) => s.length >= 2 && s.length <= 18)
        .slice(0, 4);
      if (links.length >= 2) navItems = links;
    }

    // Try extracting theme colors from inline <style>, meta theme-color, or first stylesheet
    let styleBlob = html;
    const cssHref = html.match(/<link[^>]+rel=["']stylesheet["'][^>]+href=["']([^"']+)["']/i)?.[1];
    if (cssHref && !/^https?:\/\//i.test(cssHref)) {
      const cleanHref = cssHref.replace(/^\//, '').split('?')[0] || '';
      const cssAbs = nodePath.resolve(htmlEntry.rootDir, cleanHref);
      if (cssAbs.startsWith(htmlEntry.rootDir) && existsSync(cssAbs)) {
        hasLocalCssFile = true;
        styleBlob += '\n' + safeReadUtf8(cssAbs, 24_000);
      }
    }
    canIframeHtml = (hasInlineStyle || hasLocalCssFile) && !hasExternalCdnCss && !looksLikeJsSpaShell;
    const foundAccent =
      extractColorHex(styleBlob, /<meta[^>]+name=["']theme-color["'][^>]+content=["'](#[0-9a-f]{3,6})["']/i) ??
      extractColorHex(styleBlob, /--(?:accent|primary|brand)[^:]*:\s*(#[0-9a-f]{3,6})/i);
    const foundBg =
      extractColorHex(styleBlob, /--(?:bg|background)[^:]*:\s*(#[0-9a-f]{3,6})/i) ??
      extractColorHex(styleBlob, /body\s*\{[^}]*background(?:-color)?\s*:\s*(#[0-9a-f]{3,6})/i);
    if (foundAccent) accent = foundAccent;
    if (foundBg) {
      bg = foundBg;
      if (isLightHex(foundBg)) {
        surface = '#ffffff';
        text = '#0f172a';
        muted = '#64748b';
      }
    }
  }

  if (!subtitle) {
    subtitle =
      deviceFrame === 'phone'
        ? `${stackLabel} mobile app workspace`
        : `${stackLabel} workspace · ${folderName}`;
  }

  return {
    stackLabel,
    appTitle,
    subtitle,
    deviceFrame,
    accent,
    bg,
    surface,
    text,
    muted,
    navItems,
    routeHint,
    isHtml: Boolean(htmlEntry),
    canIframeHtml,
    htmlEntry: htmlEntry ?? undefined,
  };
}

export function renderProjectCardSvg(meta: DetectedProjectMeta): string {
  const title = escapeXml(meta.appTitle.slice(0, 42));
  const subtitle = escapeXml(meta.subtitle.slice(0, 74));
  const stack = escapeXml(meta.stackLabel);
  const route = escapeXml(meta.routeHint.slice(0, 34));
  const light = isLightHex(meta.bg);
  const border = light ? 'rgba(15,23,42,0.10)' : 'rgba(255,255,255,0.10)';
  const chromeBg = light ? '#f1f5f9' : 'rgba(255,255,255,0.04)';
  const chipBg = light ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.08)';

  if (meta.deviceFrame === 'phone') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" width="640" height="400">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${escapeXml(meta.bg)}"/>
      <stop offset="100%" stop-color="${escapeXml(meta.surface)}"/>
    </linearGradient>
    <radialGradient id="glow" cx="78%" cy="22%" r="60%">
      <stop offset="0%" stop-color="${escapeXml(meta.accent)}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="${escapeXml(meta.accent)}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="640" height="400" fill="url(#bg)"/>
  <rect width="640" height="400" fill="url(#glow)"/>
  <g transform="translate(46, 78)">
    <rect x="0" y="0" width="112" height="26" rx="13" fill="${escapeXml(meta.accent)}" fill-opacity="0.18"/>
    <text x="14" y="17" fill="${escapeXml(meta.accent)}" font-family="system-ui,-apple-system,sans-serif" font-size="12" font-weight="700">${stack}</text>
    <text x="0" y="64" fill="${escapeXml(meta.text)}" font-family="system-ui,-apple-system,sans-serif" font-size="28" font-weight="700">${title}</text>
    <text x="0" y="94" fill="${escapeXml(meta.muted)}" font-family="system-ui,-apple-system,sans-serif" font-size="14">${subtitle.slice(0, 44)}</text>
    <rect x="0" y="122" width="144" height="34" rx="10" fill="${escapeXml(meta.accent)}"/>
    <text x="20" y="143" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-size="13" font-weight="600">Open Workspace</text>
  </g>
  <g transform="translate(414, 34)">
    <rect x="0" y="0" width="176" height="332" rx="28" fill="${escapeXml(meta.surface)}" stroke="${border}" stroke-width="2"/>
    <rect x="58" y="12" width="60" height="6" rx="3" fill="${chipBg}"/>
    <rect x="16" y="34" width="144" height="74" rx="14" fill="${escapeXml(meta.accent)}" fill-opacity="0.18"/>
    <rect x="28" y="48" width="76" height="10" rx="5" fill="${escapeXml(meta.accent)}"/>
    <rect x="28" y="66" width="112" height="8" rx="4" fill="${escapeXml(meta.text)}" fill-opacity="0.45"/>
    <rect x="28" y="82" width="84" height="8" rx="4" fill="${escapeXml(meta.text)}" fill-opacity="0.25"/>
    <rect x="16" y="122" width="144" height="58" rx="12" fill="${chipBg}"/>
    <rect x="28" y="136" width="94" height="8" rx="4" fill="${escapeXml(meta.text)}" fill-opacity="0.5"/>
    <rect x="28" y="152" width="64" height="7" rx="3.5" fill="${escapeXml(meta.muted)}" fill-opacity="0.5"/>
    <rect x="16" y="192" width="68" height="68" rx="12" fill="${chipBg}"/>
    <rect x="92" y="192" width="68" height="68" rx="12" fill="${chipBg}"/>
    <rect x="16" y="274" width="144" height="36" rx="18" fill="${chipBg}"/>
    <circle cx="48" cy="292" r="6" fill="${escapeXml(meta.accent)}"/>
    <circle cx="88" cy="292" r="5" fill="${escapeXml(meta.muted)}" fill-opacity="0.5"/>
    <circle cx="128" cy="292" r="5" fill="${escapeXml(meta.muted)}" fill-opacity="0.5"/>
  </g>
</svg>`;
  }

  const navSvg = meta.navItems
    .slice(0, 3)
    .map((item, idx) => {
      const x = 398 + idx * 66;
      return `<text x="${x}" y="86" fill="${escapeXml(meta.muted)}" font-family="system-ui,-apple-system,sans-serif" font-size="11" font-weight="500">${escapeXml(item.slice(0, 10))}</text>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" width="640" height="400">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${escapeXml(meta.bg)}"/>
      <stop offset="100%" stop-color="${escapeXml(meta.surface)}"/>
    </linearGradient>
    <radialGradient id="glow" cx="80%" cy="18%" r="58%">
      <stop offset="0%" stop-color="${escapeXml(meta.accent)}" stop-opacity="0.26"/>
      <stop offset="100%" stop-color="${escapeXml(meta.accent)}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="640" height="400" fill="url(#bg)"/>
  <rect width="640" height="400" fill="url(#glow)"/>
  <rect x="24" y="22" width="592" height="356" rx="14" fill="${escapeXml(meta.surface)}" stroke="${border}" stroke-width="1.5"/>
  <rect x="24" y="22" width="592" height="34" rx="14" fill="${chromeBg}"/>
  <circle cx="44" cy="39" r="4.5" fill="#f87171"/>
  <circle cx="59" cy="39" r="4.5" fill="#fbbf24"/>
  <circle cx="74" cy="39" r="4.5" fill="#34d399"/>
  <rect x="190" y="30" width="260" height="18" rx="9" fill="${chipBg}"/>
  <text x="320" y="42.5" text-anchor="middle" fill="${escapeXml(meta.muted)}" font-family="ui-monospace,SFMono-Regular,monospace" font-size="10">${route}</text>
  <circle cx="54" cy="82" r="7" fill="${escapeXml(meta.accent)}"/>
  <text x="69" y="86" fill="${escapeXml(meta.text)}" font-family="system-ui,-apple-system,sans-serif" font-size="12" font-weight="700">${title.slice(0, 22)}</text>
  ${navSvg}
  <rect x="46" y="114" width="96" height="22" rx="11" fill="${escapeXml(meta.accent)}" fill-opacity="0.16"/>
  <text x="58" y="129" fill="${escapeXml(meta.accent)}" font-family="system-ui,-apple-system,sans-serif" font-size="11" font-weight="700">${stack}</text>
  <text x="46" y="170" fill="${escapeXml(meta.text)}" font-family="system-ui,-apple-system,sans-serif" font-size="26" font-weight="700">${title}</text>
  <text x="46" y="198" fill="${escapeXml(meta.muted)}" font-family="system-ui,-apple-system,sans-serif" font-size="13">${subtitle}</text>
  <rect x="46" y="220" width="114" height="30" rx="8" fill="${escapeXml(meta.accent)}"/>
  <rect x="172" y="220" width="92" height="30" rx="8" fill="${chipBg}"/>
  <rect x="46" y="272" width="172" height="82" rx="10" fill="${chipBg}" stroke="${border}"/>
  <rect x="60" y="288" width="64" height="8" rx="4" fill="${escapeXml(meta.accent)}" fill-opacity="0.75"/>
  <rect x="60" y="306" width="128" height="7" rx="3.5" fill="${escapeXml(meta.text)}" fill-opacity="0.35"/>
  <rect x="60" y="320" width="96" height="7" rx="3.5" fill="${escapeXml(meta.muted)}" fill-opacity="0.35"/>
  <rect x="234" y="272" width="172" height="82" rx="10" fill="${chipBg}" stroke="${border}"/>
  <rect x="248" y="288" width="76" height="8" rx="4" fill="${escapeXml(meta.text)}" fill-opacity="0.6"/>
  <rect x="248" y="306" width="120" height="7" rx="3.5" fill="${escapeXml(meta.text)}" fill-opacity="0.3"/>
  <rect x="248" y="320" width="88" height="7" rx="3.5" fill="${escapeXml(meta.muted)}" fill-opacity="0.35"/>
  <rect x="422" y="272" width="172" height="82" rx="10" fill="${chipBg}" stroke="${border}"/>
  <rect x="436" y="288" width="58" height="8" rx="4" fill="${escapeXml(meta.text)}" fill-opacity="0.6"/>
  <rect x="436" y="306" width="116" height="7" rx="3.5" fill="${escapeXml(meta.text)}" fill-opacity="0.3"/>
  <rect x="436" y="320" width="92" height="7" rx="3.5" fill="${escapeXml(meta.muted)}" fill-opacity="0.35"/>
</svg>`;
}

export function inspectProjectPreview(
  projectPath: string,
  sessions: ProjectPreviewSessionLike[],
  fallbackName?: string,
): ProjectPreviewInfo {
  const encodedPath = encodeURIComponent(projectPath);
  const meta = detectProjectMeta(projectPath, fallbackName);

  const sessionShot = findLatestSessionScreenshot(projectPath, sessions);
  if (sessionShot) {
    return {
      previewUrl: `/api/runs/${encodeURIComponent(sessionShot.runId)}/files/${encodeURIComponent(sessionShot.fileId)}?inline=1`,
      previewKind: 'screenshot',
      ...(meta.htmlEntry ? { livePreviewUrl: `/api/projects/preview?path=${encodedPath}&v=${meta.htmlEntry.mtimeMs}` } : {}),
      stackLabel: meta.stackLabel,
      appTitle: meta.appTitle,
    };
  }

  const browseShot = findLatestSessionBrowseshot(projectPath, sessions);
  if (browseShot) {
    const v = encodeURIComponent(browseShot.stamp || String(browseShot.body.length));
    return {
      previewUrl: `/api/projects/thumbnail?path=${encodedPath}&v=${v}`,
      previewKind: 'screenshot',
      ...(meta.htmlEntry ? { livePreviewUrl: `/api/projects/preview?path=${encodedPath}&v=${meta.htmlEntry.mtimeMs}` } : {}),
      stackLabel: meta.stackLabel,
      appTitle: meta.appTitle,
    };
  }

  const diskShot = findProjectPreviewImageOnDisk(projectPath);
  if (diskShot) {
    return {
      previewUrl: `/api/projects/thumbnail?path=${encodedPath}&v=${diskShot.mtimeMs}`,
      previewKind: 'screenshot',
      ...(meta.htmlEntry ? { livePreviewUrl: `/api/projects/preview?path=${encodedPath}&v=${meta.htmlEntry.mtimeMs}` } : {}),
      stackLabel: meta.stackLabel,
      appTitle: meta.appTitle,
    };
  }

  if (meta.htmlEntry && meta.canIframeHtml) {
    return {
      previewUrl: `/api/projects/thumbnail?path=${encodedPath}&v=${meta.htmlEntry.mtimeMs}`,
      previewKind: 'html',
      livePreviewUrl: `/api/projects/preview?path=${encodedPath}&v=${meta.htmlEntry.mtimeMs}`,
      stackLabel: meta.stackLabel,
      appTitle: meta.appTitle,
    };
  }

  return {
    previewUrl: `/api/projects/thumbnail?path=${encodedPath}`,
    previewKind: 'card',
    stackLabel: meta.stackLabel,
    appTitle: meta.appTitle,
  };
}

export function buildProjectThumbnail(
  projectPath: string,
  sessions: ProjectPreviewSessionLike[],
  fallbackName?: string,
): ProjectThumbnailPayload {
  const sessionShot = findLatestSessionScreenshot(projectPath, sessions);
  if (sessionShot) {
    try {
      return { mime: sessionShot.mime, body: readFileSync(sessionShot.absPath) };
    } catch {
      /* fall through to browseshot/disk/svg */
    }
  }

  const browseShot = findLatestSessionBrowseshot(projectPath, sessions);
  if (browseShot) {
    return { mime: browseShot.mime, body: browseShot.body };
  }

  const diskShot = findProjectPreviewImageOnDisk(projectPath);
  if (diskShot) {
    try {
      return { mime: diskShot.mime, body: readFileSync(diskShot.absPath) };
    } catch {
      /* fall through to svg */
    }
  }

  const meta = detectProjectMeta(projectPath, fallbackName);
  return {
    mime: 'image/svg+xml; charset=utf-8',
    body: Buffer.from(renderProjectCardSvg(meta), 'utf8'),
  };
}

/**
 * Safely read a project's static HTML entry (with relative asset links rewritten
 * to `/api/projects/preview?path=...&asset=...`) or a static CSS/image/font
 * asset inside the same HTML root directory for sandboxed Web UI thumbnails.
 */
export function readProjectPreviewAsset(
  projectPath: string,
  assetRel?: string,
): { mime: string; body: Buffer; isHtml: boolean } | null {
  const entry = findProjectHtmlEntry(projectPath);
  if (!entry) return null;

  if (!assetRel) {
    const raw = safeReadUtf8(entry.absPath, 256_000);
    if (!raw) return null;
    const encodedPath = encodeURIComponent(projectPath);
    const rewriteUrl = (orig: string): string => {
      const trimmed = orig.trim();
      if (!trimmed || /^(?:https?:|data:|blob:|mailto:|tel:|#|\/\/)/i.test(trimmed)) return orig;
      const clean = trimmed.replace(/^\.?\//, '').split('?')[0]?.split('#')[0] || '';
      if (!clean || clean.includes('..')) return orig;
      return `/api/projects/preview?path=${encodedPath}&asset=${encodeURIComponent(clean)}`;
    };
    const rewritten = raw
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/\b(href|src)=["']([^"']+)["']/gi, (_full, attr: string, val: string) => `${attr}="${rewriteUrl(val)}"`);
    return {
      mime: 'text/html; charset=utf-8',
      body: Buffer.from(rewritten, 'utf8'),
      isHtml: true,
    };
  }

  const cleanRel = assetRel.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleanRel || cleanRel.includes('..') || cleanRel.includes('\0')) return null;
  if (/(^|\/)\.(env|git|hermes|gitu)(\/|$)/i.test(cleanRel)) return null;
  const resolvedRoot = nodePath.resolve(entry.rootDir);
  const abs = nodePath.resolve(resolvedRoot, cleanRel);
  const relCheck = nodePath.relative(resolvedRoot, abs);
  if (relCheck.startsWith('..') || nodePath.isAbsolute(relCheck)) return null;
  const ext = nodePath.extname(abs).toLowerCase();
  const mime = IMAGE_MIME_BY_EXT[ext];
  if (!mime) return null;
  try {
    const st = statSync(abs);
    if (!st.isFile() || st.size <= 0 || st.size > 5 * 1024 * 1024) return null;
    return { mime, body: readFileSync(abs), isHtml: false };
  } catch {
    return null;
  }
}
