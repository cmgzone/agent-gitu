import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

/**
 * Resolve a Chromium executable for server-side browsing and rendering.
 *
 * Playwright's own browser wins: it is the version the driver was built
 * against. When it is not installed (a CLI install, a desktop package, or a
 * deployment image without the browser download), `system: true` falls back to
 * a system Chrome/Chromium/Edge so the feature still works instead of reporting
 * a missing dependency.
 */
export function browserExecutable(options: { system?: boolean; preferChrome?: boolean } = {}): string | undefined {
  if (options.system && options.preferChrome) {
    const chrome = googleChromeExecutable();
    if (chrome) return chrome;
  }
  const bundled = bundledExecutable();
  if (bundled) return bundled;
  if (!options.system) return undefined;
  return systemExecutable();
}

export function googleChromeExecutable(): string | undefined {
  const candidates: string[] = [];
  if (process.platform === 'win32') {
    for (const root of [process.env['PROGRAMFILES'], process.env['PROGRAMFILES(X86)'], process.env['LOCALAPPDATA']]) {
      if (!root) continue;
      candidates.push(path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  } else {
    candidates.push('/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/opt/google/chrome/chrome');
  }
  return candidates.find((file) => existsSync(file));
}

function bundledExecutable(): string | undefined {
  try {
    const file = chromium.executablePath();
    return file && existsSync(file) ? file : undefined;
  } catch {
    // Playwright is absent or its browser registry cannot resolve a path.
    return undefined;
  }
}

function systemExecutable(): string | undefined {
  const candidates: string[] = [];
  if (process.platform === 'win32') {
    for (const root of [process.env['PROGRAMFILES(X86)'], process.env['PROGRAMFILES'], process.env['LOCALAPPDATA']]) {
      if (!root) continue;
      candidates.push(
        path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      );
    }
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    );
  } else {
    candidates.push(
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/microsoft-edge',
      '/snap/bin/chromium',
    );
  }
  return candidates.find((file) => existsSync(file));
}
