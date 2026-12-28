import { execSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

function getGitToken() {
  const out = execSync('git credential fill', { input: 'protocol=https\nhost=github.com\n' }).toString();
  const line = out.split('\n').find((l) => l.startsWith('password='));
  const token = line ? line.slice(9).trim() : '';
  if (!token) throw new Error('Could not find GitHub token in git credential manager');
  return token;
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const version = pkg.version;
const owner = 'cmgzone';
const repo = 'agent-gitu';
const tag = `v${version}`;
const releaseName = `Pikpam v${version}`;

const releaseDir = '.release';

const assetCatalog = [
  // Windows native desktop installer
  { name: `Pikpam-Setup-${version}.exe`, contentType: 'application/vnd.microsoft.portable-executable', group: 'windows-app' },
  // Linux native desktop installers (.deb, .rpm, .AppImage)
  { name: `Pikpam-${version}-x86_64.AppImage`, contentType: 'application/octet-stream', group: 'linux-app' },
  { name: `Pikpam-${version}-amd64.deb`, contentType: 'application/vnd.debian.binary-package', group: 'linux-app' },
  { name: `Pikpam-${version}-x86_64.rpm`, contentType: 'application/x-rpm', group: 'linux-app' },
  // Standalone local server archives (for CLI & in-app server updates)
  { name: `agent-gitu-${version}-win32-x64.tar.gz`, contentType: 'application/gzip', group: 'server' },
  { name: `agent-gitu-${version}-linux-x64.tar.gz`, contentType: 'application/gzip', group: 'server' },
  // Android companion app (used by Pikpam mobile links and QR download)
  { name: 'Pikpam-Android.apk', contentType: 'application/vnd.android.package-archive', group: 'android-app' },
];

async function getOrCreateRelease(headers, body) {
  const tagRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(tag)}`, {
    method: 'GET',
    headers,
  });
  if (tagRes.ok) {
    const existing = await tagRes.json();
    console.log(`Updating existing release ${tag}: ${existing.html_url} (ID: ${existing.id})`);
    const patchRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases/${existing.id}`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: releaseName, body }),
    });
    if (patchRes.ok) return await patchRes.json();
    return existing;
  }
  if (tagRes.status !== 404) {
    const errText = await tagRes.text();
    throw new Error(`Failed to check existing release ${tag}: ${tagRes.status} ${errText}`);
  }

  console.log(`Creating release ${tag}...`);
  const createRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tag_name: tag,
      target_commitish: 'main',
      name: releaseName,
      body,
      draft: false,
      prerelease: false,
    }),
  });

  const release = await createRes.json();
  if (!createRes.ok) {
    throw new Error(`Failed to create release: ${createRes.status} ${JSON.stringify(release)}`);
  }
  console.log(`Release created: ${release.html_url} (ID: ${release.id})`);
  return release;
}

function uploadReleaseAsset({ token, releaseId, filename, file, contentType }) {
  return new Promise((resolve, reject) => {
    const uploadUrl = `https://uploads.github.com/repos/${owner}/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(filename)}`;
    const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
    const child = spawn(
      curlBin,
      [
        '--config',
        '-',
        '--silent',
        '--show-error',
        '--ipv4',
        '--http1.1',
        '--keepalive-time',
        '20',
        '--speed-limit',
        '1024',
        '--speed-time',
        '45',
        '--max-time',
        '1800',
        '-X',
        'POST',
        '--data-binary',
        `@${path.resolve(file)}`,
        '-w',
        '\n%{http_code}',
        uploadUrl,
      ],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    );

    const outChunks = [];
    const errChunks = [];
    child.stdout.on('data', (chunk) => outChunks.push(chunk));
    child.stderr.on('data', (chunk) => errChunks.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      const stdout = Buffer.concat(outChunks).toString('utf8').trim();
      const stderr = Buffer.concat(errChunks).toString('utf8').trim();
      if (code !== 0) {
        reject(new Error(`curl exited with code ${code} uploading ${filename}: ${stderr || stdout}`));
        return;
      }
      const splitAt = stdout.lastIndexOf('\n');
      const bodyText = splitAt >= 0 ? stdout.slice(0, splitAt).trim() : '';
      const statusText = splitAt >= 0 ? stdout.slice(splitAt + 1).trim() : stdout;
      const status = Number.parseInt(statusText, 10) || 0;
      if (status < 200 || status >= 300) {
        reject(new Error(`Failed to upload ${filename}: ${status} ${bodyText || stderr}`));
        return;
      }
      try {
        resolve(JSON.parse(bodyText));
      } catch (err) {
        reject(new Error(`Invalid JSON uploading ${filename}: ${err.message} (${bodyText})`));
      }
    });

    const esc = (v) => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    child.stdin.write(
      [
        `header = "Authorization: token ${esc(token)}"`,
        'header = "Accept: application/vnd.github.v3+json"',
        `header = "Content-Type: ${esc(contentType)}"`,
        'header = "User-Agent: agent-gitu-releaser"',
        'header = "Expect:"',
        '',
      ].join('\n'),
    );
    child.stdin.end();
  });
}

async function fetchReleaseAssetsMap(headers, releaseId, fallbackMap) {
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases/${releaseId}`, {
      method: 'GET',
      headers,
    });
    if (!res.ok) return fallbackMap;
    const data = await res.json();
    return new Map((data.assets || []).map((asset) => [asset.name, asset]));
  } catch {
    return fallbackMap;
  }
}

async function main() {
  const files = [];
  const checksumLines = [];
  const present = new Set();

  for (const entry of assetCatalog) {
    const file = path.join(releaseDir, entry.name);
    const shaFile = `${file}.sha256`;
    if (!existsSync(file)) continue;
    present.add(entry.name);
    files.push({ name: entry.name, file, contentType: entry.contentType });
    if (existsSync(shaFile)) {
      files.push({ name: `${entry.name}.sha256`, file: shaFile, contentType: 'text/plain; charset=utf-8' });
      checksumLines.push(readFileSync(shaFile, 'utf8').trim());
    }
  }

  if (files.length === 0) {
    throw new Error(`No release artifacts found in ${releaseDir} for v${version}.`);
  }

  const linesFor = (group) =>
    assetCatalog
      .filter((e) => e.group === group && present.has(e.name))
      .map((e) => `- \`${e.name}\` (+ \`.sha256\`)`)
      .join('\n');

  const winLines = linesFor('windows-app');
  const linLines = linesFor('linux-app');
  const srvLines = linesFor('server');
  const androidLines = linesFor('android-app');

  const body = `## What's Changed in Pikpam v${version}

- **Native Desktop App (Windows & Linux):** Built-in bundled local server for instant Local / Cloud switching with zero wait.
- **Automatic In-App Updates:** Automatically checks GitHub Releases, downloads & verifies new releases in the background, asks before installing, and automatically installs & restarts on both Windows and Linux.
- **Fast Local Server Startup:** Bundled single-file CLI with \`NODE_COMPILE_CACHE\` and parallel fast port probing.
- **Web UI Parity:** Obsidian curved-canvas workspace matching the native desktop UI across Cowork, Coding, Library, Usage Analytics, Tag Picker, and Settings.

${winLines ? `### Windows Desktop Installers\n${winLines}\n\n` : ''}${linLines ? `### Linux Desktop Installers\n${linLines}\n\n` : ''}${srvLines ? `### Standalone Local Server Archives\n${srvLines}\n\n` : ''}${androidLines ? `### Android Companion App\n${androidLines}\n\n` : ''}### Verification Checksums (SHA-256)
\`\`\`
${checksumLines.join('\n')}
\`\`\`
`;

  const token = getGitToken();
  const headers = {
    Authorization: `token ${token}`,
    Accept: 'application/vnd.github.v3+json',
    'User-Agent': 'agent-gitu-releaser',
  };

  const release = await getOrCreateRelease(headers, body);
  const existingAssets = new Map((release.assets || []).map((asset) => [asset.name, asset]));

  for (const { name: filename, file, contentType } of files) {
    const stats = statSync(file);
    let uploaded = false;
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const assetsMap = attempt === 1
        ? existingAssets
        : await fetchReleaseAssetsMap(headers, release.id, existingAssets);
      const existing = assetsMap.get(filename);
      if (existing) {
        if (existing.state === 'uploaded' && existing.size === stats.size) {
          console.log(`Skipping ${filename} (already uploaded with matching ${stats.size} bytes).`);
          uploaded = true;
          break;
        }
        console.log(`Deleting mismatched asset ${filename} (id=${existing.id}, oldSize=${existing.size}, newSize=${stats.size})...`);
        const delRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases/assets/${existing.id}`, {
          method: 'DELETE',
          headers,
        });
        if (!delRes.ok) {
          const delText = await delRes.text();
          throw new Error(`Failed to delete existing asset ${filename}: ${delRes.status} ${delText}`);
        }
      }

      try {
        console.log(`Uploading ${filename} (${stats.size} bytes, attempt ${attempt}/4)...`);
        const asset = await uploadReleaseAsset({
          token,
          releaseId: release.id,
          filename,
          file,
          contentType,
        });
        console.log(`Uploaded ${filename} -> ${asset.browser_download_url}`);
        uploaded = true;
        break;
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        if (attempt >= 4) throw err;
        console.warn(`Attempt ${attempt}/4 failed for ${filename}: ${msg}. Retrying in ${5 * attempt}s...`);
        await new Promise((r) => setTimeout(r, 5000 * attempt));
      }
    }
    if (!uploaded) {
      throw new Error(`Failed to upload ${filename} after 4 attempts.`);
    }
  }

  console.log('\nAll assets uploaded and release published successfully!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
