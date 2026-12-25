import { execSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

function getGitToken() {
  const out = execSync('git credential fill', { input: 'protocol=https\nhost=github.com\n' }).toString();
  const line = out.split('\n').find((l) => l.startsWith('password='));
  const token = line ? line.slice(9).trim() : '';
  if (!token) throw new Error('Could not find GitHub token in git credential manager');
  return token;
}

async function sha256File(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest('hex');
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const version = pkg.version;
const owner = 'cmgzone';
const repo = 'agent-gitu';
const tag = `v${version}`;
const releaseName = `Agent Gitu v${version}`;

const setupName = `Agent-Gitu-Setup-${version}.exe`;
const portableName = `Agent-Gitu-Portable-${version}.exe`;
const blockmapName = `${setupName}.blockmap`;
const appImageName = `Agent-Gitu-${version}-x86_64.AppImage`;
const debName = `Agent-Gitu-${version}-amd64.deb`;
const installScriptName = 'install-desktop.sh';

const winServerArchiveName = `agent-gitu-${version}-win32-x64.tar.gz`;
const winServerShaName = `${winServerArchiveName}.sha256`;
const linuxServerArchiveName = `agent-gitu-${version}-linux-x64.tar.gz`;
const linuxServerShaName = `${linuxServerArchiveName}.sha256`;

const setupPath = path.join('release', setupName);
const portablePath = path.join('release', portableName);
const blockmapPath = path.join('release', blockmapName);
const appImagePath = path.join('release', appImageName);
const debPath = path.join('release', debName);
const installScriptPath = path.join('scripts', installScriptName);
const sumsPath = path.join('release', 'SHA256SUMS.txt');

const winServerArchivePath = path.join('.release', winServerArchiveName);
const winServerShaPath = path.join('.release', winServerShaName);
const linuxServerArchivePath = path.join('.release', linuxServerArchiveName);
const linuxServerShaPath = path.join('.release', linuxServerShaName);

async function getOrCreateRelease(headers, body) {
  const tagRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(tag)}`, {
    method: 'GET',
    headers,
  });
  if (tagRes.ok) {
    const existing = await tagRes.json();
    console.log(`Reusing existing release ${tag}: ${existing.html_url} (ID: ${existing.id})`);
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

const serverOnly = process.argv.includes('--server-only');

async function main() {
  if (!serverOnly) {
    for (const required of [setupPath, portablePath, blockmapPath]) {
      if (!existsSync(required)) throw new Error(`Missing release artifact: ${required}. Run npm run dist first.`);
    }
  } else {
    for (const required of [winServerArchivePath, winServerShaPath]) {
      if (!existsSync(required)) throw new Error(`Missing server release artifact: ${required}. Run npm run package:cli first.`);
    }
  }

  const desktopInstallers = serverOnly
    ? []
    : [
        { name: setupName, file: setupPath, contentType: 'application/octet-stream' },
        { name: portableName, file: portablePath, contentType: 'application/octet-stream' },
        ...(existsSync(appImagePath) ? [{ name: appImageName, file: appImagePath, contentType: 'application/octet-stream' }] : []),
        ...(existsSync(debPath) ? [{ name: debName, file: debPath, contentType: 'application/octet-stream' }] : []),
      ];

  const checksumLines = [];
  const generatedShaFiles = [];
  const shaByName = new Map();

  for (const item of desktopInstallers) {
    const sha = await sha256File(item.file);
    shaByName.set(item.name, sha);
    const line = `${sha}  ${item.name}`;
    checksumLines.push(line);
    const shaPath = `${item.file}.sha256`;
    writeFileSync(shaPath, `${line}\n`, 'utf8');
    generatedShaFiles.push({ name: `${item.name}.sha256`, file: shaPath, contentType: 'text/plain; charset=utf-8' });
  }

  if (serverOnly) {
    if (existsSync(winServerShaPath)) checksumLines.push(readFileSync(winServerShaPath, 'utf8').trim());
    if (existsSync(linuxServerShaPath)) checksumLines.push(readFileSync(linuxServerShaPath, 'utf8').trim());
  } else {
    writeFileSync(sumsPath, `${checksumLines.join('\n')}\n`, 'utf8');
  }

  const linuxSection =
    !serverOnly && (existsSync(appImagePath) || existsSync(debPath))
      ? `
### Linux x64 Downloads

${existsSync(appImagePath) ? `- **AppImage:** \`${appImageName}\`\n` : ''}${existsSync(debPath) ? `- **Debian/Ubuntu (.deb):** \`${debName}\`\n` : ''}${existsSync(installScriptPath) ? `- **Installer Script:** \`curl -fsSL https://github.com/${owner}/${repo}/releases/latest/download/${installScriptName} | sh\`\n` : ''}`
      : '';

  const serverSection =
    existsSync(winServerArchivePath) || existsSync(linuxServerArchivePath)
      ? `
### Standalone Local Server Archives

${existsSync(winServerArchivePath) ? `- **Windows x64:** \`${winServerArchiveName}\` (+ \`.sha256\`)\n` : ''}${existsSync(linuxServerArchivePath) ? `- **Linux x64:** \`${linuxServerArchiveName}\` (+ \`.sha256\`)\n` : ''}`
      : '';

  const desktopSection = serverOnly
    ? ''
    : `
### Windows x64 Downloads

- **Setup Installer:** \`${setupName}\`
- **Portable Executable:** \`${portableName}\`
`;

  const body = `## What's Changed in Agent Gitu v${version}

- **Existing Folder & Local PC Projects:** \`POST /api/projects\` now registers existing local folders via \`registerProjectFolder\` and linked Local PC (laptop) folders via Local Link instead of only creating new blank project folders.
- **Coding Reliability & Live Streaming:** Upfront Git worktree isolation for simultaneous same-project sessions, session recovery across worktree moves, live SSE streaming across web/mobile/desktop, inline coding screenshots, and project preview thumbnails.
- **Server Release:** Includes the standalone Windows x64 local server archive (\`${winServerArchiveName}\`) and SHA-256 checksum. (Linux and desktop installer packages were not built in this release.)
${desktopSection}${linuxSection}${serverSection}
### Verification Checksums (SHA-256)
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

  const files = [
    ...desktopInstallers,
    ...(!serverOnly ? [{ name: blockmapName, file: blockmapPath, contentType: 'application/octet-stream' }] : []),
    ...generatedShaFiles,
    ...(!serverOnly ? [{ name: 'SHA256SUMS.txt', file: sumsPath, contentType: 'text/plain; charset=utf-8' }] : []),
    ...(!serverOnly && existsSync(installScriptPath)
      ? [{ name: installScriptName, file: installScriptPath, contentType: 'text/x-shellscript; charset=utf-8' }]
      : []),
    ...(existsSync(winServerArchivePath) && existsSync(winServerShaPath)
      ? [
          { name: winServerArchiveName, file: winServerArchivePath, contentType: 'application/gzip' },
          { name: winServerShaName, file: winServerShaPath, contentType: 'text/plain; charset=utf-8' },
        ]
      : []),
    ...(existsSync(linuxServerArchivePath) && existsSync(linuxServerShaPath)
      ? [
          { name: linuxServerArchiveName, file: linuxServerArchivePath, contentType: 'application/gzip' },
          { name: linuxServerShaName, file: linuxServerShaPath, contentType: 'text/plain; charset=utf-8' },
        ]
      : []),
  ];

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
        console.log(`Deleting incomplete/mismatched asset ${filename} (id=${existing.id}, state=${existing.state}, oldSize=${existing.size}, newSize=${stats.size})...`);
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
