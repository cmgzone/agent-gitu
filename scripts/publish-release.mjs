import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import https from 'node:https';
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

function uploadReleaseAsset({ token, releaseId, filename, file, size, contentType }) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: 'uploads.github.com',
        path: `/repos/${owner}/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(filename)}`,
        method: 'POST',
        headers: {
          Authorization: `token ${token}`,
          Accept: 'application/vnd.github.v3+json',
          'Content-Type': contentType,
          'Content-Length': String(size),
          'User-Agent': 'agent-gitu-releaser',
        },
        timeout: 30 * 60 * 1000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const status = res.statusCode || 0;
          if (status < 200 || status >= 300) {
            reject(new Error(`Failed to upload ${filename}: ${status} ${text}`));
            return;
          }
          try {
            resolve(JSON.parse(text));
          } catch (err) {
            reject(new Error(`Invalid JSON uploading ${filename}: ${err.message} (${text})`));
          }
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error(`Upload timed out for ${filename}`));
    });
    req.on('error', reject);
    const stream = createReadStream(file);
    stream.on('error', (err) => {
      req.destroy(err);
    });
    stream.pipe(req);
  });
}

async function main() {
  for (const required of [setupPath, portablePath, blockmapPath]) {
    if (!existsSync(required)) throw new Error(`Missing release artifact: ${required}. Run npm run dist first.`);
  }

  const desktopInstallers = [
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

  writeFileSync(sumsPath, `${checksumLines.join('\n')}\n`, 'utf8');

  const linuxSection =
    existsSync(appImagePath) || existsSync(debPath)
      ? `
### Linux x64 Downloads

${existsSync(appImagePath) ? `- **AppImage:** \`${appImageName}\`\n` : ''}${existsSync(debPath) ? `- **Debian/Ubuntu (.deb):** \`${debName}\`\n` : ''}${existsSync(installScriptPath) ? `- **Installer Script:** \`curl -fsSL https://github.com/${owner}/${repo}/releases/latest/download/${installScriptName} | sh\`\n` : ''}`
      : '';

  const body = `## What's Changed in Agent Gitu v${version}

- **Sidebar Local / Cloud Switcher:** Moved the Local / Cloud switcher into compact buttons at the bottom of the left sidebar across Workspace and Cowork.
- **Subscription Providers:** Added built-in subscription sign-in and routing for ChatGPT, Claude Code (Claude Pro/Max), and Google Antigravity (\`agy\` CLI) alongside PikRouter and API-key providers.
- **Cloud Real Chrome Browser:** Streamed a real Google Chrome window in the cloud browser panel via Xvfb + Openbox + noVNC and fixed container browser startup.
- **Linux Packaging Metadata:** Added \`author\` and \`linux.maintainer\` metadata so \`.deb\` packages build cleanly alongside \`.AppImage\`.

### Windows x64 Downloads

- **Setup Installer:** \`${setupName}\`
- **Portable Executable:** \`${portableName}\`
${linuxSection}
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
    { name: blockmapName, file: blockmapPath, contentType: 'application/octet-stream' },
    ...generatedShaFiles,
    { name: 'SHA256SUMS.txt', file: sumsPath, contentType: 'text/plain; charset=utf-8' },
    ...(existsSync(installScriptPath)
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
    const existing = existingAssets.get(filename);
    if (existing) {
      if (existing.state === 'uploaded' && existing.size === stats.size) {
        console.log(`Skipping ${filename} (already uploaded with matching ${stats.size} bytes).`);
        continue;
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

    console.log(`Uploading ${filename} (${stats.size} bytes)...`);
    const asset = await uploadReleaseAsset({
      token,
      releaseId: release.id,
      filename,
      file,
      size: stats.size,
      contentType,
    });
    console.log(`Uploaded ${filename} -> ${asset.browser_download_url}`);
  }

  console.log('\nAll assets uploaded and release published successfully!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
