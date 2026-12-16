const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');

const DEFAULT_REPO = 'cmgzone/agent-gitu';

function defaultServerInstallDir(env = process.env) {
  const override = env && typeof env.AGENT_GITU_SERVER_DIR === 'string' ? env.AGENT_GITU_SERVER_DIR.trim() : '';
  if (override) return path.resolve(override);
  if (process.platform === 'win32') {
    const localAppData = (env && env.LOCALAPPDATA) || path.join((env && env.USERPROFILE) || os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'AgentGitu', 'Server');
  }
  const xdgData = (env && env.XDG_DATA_HOME) || path.join((env && env.HOME) || os.homedir(), '.local', 'share');
  return path.join(xdgData, 'agent-gitu', 'server');
}

function serverEntryExists(serverRoot) {
  if (!serverRoot || typeof serverRoot !== 'string') return false;
  try {
    return fs.existsSync(path.join(serverRoot, 'dist', 'server', 'server.js'));
  } catch {
    return false;
  }
}

function readCurrentManifest(installDir) {
  const currentPath = path.join(installDir, 'current.json');
  try {
    if (!fs.existsSync(currentPath)) return null;
    const data = JSON.parse(fs.readFileSync(currentPath, 'utf8'));
    if (!data || typeof data !== 'object' || typeof data.appDir !== 'string') return null;
    if (!serverEntryExists(data.appDir)) return null;
    return data;
  } catch {
    return null;
  }
}

function resolveInstalledServer({ appRoot, env = process.env, appVersion = '' } = {}) {
  const forceDownload = env && env.AGENT_GITU_FORCE_DOWNLOAD_SERVER === '1';
  if (!forceDownload && appRoot && serverEntryExists(appRoot)) {
    return {
      installed: true,
      source: 'bundled',
      serverRoot: path.resolve(appRoot),
      version: appVersion || null,
    };
  }

  const installDir = defaultServerInstallDir(env);
  const current = readCurrentManifest(installDir);
  if (current) {
    return {
      installed: true,
      source: 'downloaded',
      serverRoot: path.resolve(current.appDir),
      rootDir: typeof current.rootDir === 'string' ? path.resolve(current.rootDir) : path.dirname(path.resolve(current.appDir)),
      version: typeof current.version === 'string' ? current.version : null,
      nodeExecutable: typeof current.nodeExecutable === 'string' && fs.existsSync(current.nodeExecutable)
        ? current.nodeExecutable
        : null,
      installDir,
    };
  }

  return {
    installed: false,
    source: null,
    serverRoot: null,
    installDir,
  };
}

function validateReleaseVersion(raw) {
  const clean = String(raw || '').trim().replace(/^v/i, '');
  if (!/^\d+\.\d+\.\d+(?:-[\w.]+)?$/.test(clean)) {
    throw new Error('Invalid Agent Gitu server release version.');
  }
  return clean;
}

function expectedArchiveName(version, platform = process.platform, arch = process.arch) {
  return `agent-gitu-${version}-${platform}-${arch}.tar.gz`;
}

function parseSha256Text(rawText) {
  const firstToken = String(rawText || '').trim().split(/\s+/)[0] || '';
  if (!/^[a-f0-9]{64}$/i.test(firstToken)) {
    throw new Error('Invalid server checksum file received from release.');
  }
  return firstToken.toLowerCase();
}

function runTarExtract(archivePath, destDir, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(new Error('Local server installation cancelled.'));
      return;
    }
    execFile(
      'tar',
      ['-xzf', archivePath, '-C', destDir],
      { windowsHide: true, timeout: 180_000, maxBuffer: 4 * 1024 * 1024, signal },
      (err, _stdout, stderr) => {
        if (err) {
          const detail = stderr ? String(stderr).trim() : err.message;
          reject(new Error(`Could not extract local server archive: ${detail}`));
          return;
        }
        resolve();
      },
    );
  });
}

function atomicWriteJson(targetPath, data) {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, targetPath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

async function resolveDownloadSource({ appVersion, repo, env, fetchFn, platform, arch, signal }) {
  const directArchiveUrl = env && typeof env.AGENT_GITU_SERVER_ARCHIVE_URL === 'string'
    ? env.AGENT_GITU_SERVER_ARCHIVE_URL.trim()
    : '';
  const directShaUrl = env && typeof env.AGENT_GITU_SERVER_SHA256_URL === 'string'
    ? env.AGENT_GITU_SERVER_SHA256_URL.trim()
    : '';

  if (directArchiveUrl) {
    const ver = validateReleaseVersion(appVersion || '0.0.0');
    const archiveName = expectedArchiveName(ver, platform, arch);
    return {
      version: ver,
      label: `agent-gitu-${ver}-${platform}-${arch}`,
      archiveName,
      archiveUrl: directArchiveUrl,
      shaUrl: directShaUrl || `${directArchiveUrl}.sha256`,
    };
  }

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Agent-Gitu-Desktop',
  };

  const candidates = [];
  if (appVersion) {
    const clean = validateReleaseVersion(appVersion);
    candidates.push(`https://api.github.com/repos/${repo}/releases/tags/v${encodeURIComponent(clean)}`);
  }
  candidates.push(`https://api.github.com/repos/${repo}/releases/latest`);

  let lastError = null;
  for (const url of candidates) {
    try {
      const res = await fetchFn(url, { headers, redirect: 'follow', signal });
      if (!res.ok) {
        lastError = new Error(`GitHub Releases responded with HTTP ${res.status}`);
        continue;
      }
      const release = await res.json();
      const ver = validateReleaseVersion(release && release.tag_name ? release.tag_name : appVersion);
      const archiveName = expectedArchiveName(ver, platform, arch);
      const shaName = `${archiveName}.sha256`;
      const assets = Array.isArray(release && release.assets) ? release.assets : [];
      const archiveAsset = assets.find((a) => a && a.name === archiveName);
      const shaAsset = assets.find((a) => a && a.name === shaName);
      if (archiveAsset && archiveAsset.browser_download_url) {
        return {
          version: ver,
          label: `agent-gitu-${ver}-${platform}-${arch}`,
          archiveName,
          archiveUrl: archiveAsset.browser_download_url,
          shaUrl: (shaAsset && shaAsset.browser_download_url) || `${archiveAsset.browser_download_url}.sha256`,
        };
      }
      lastError = new Error(`Release v${ver} does not contain ${archiveName}.`);
    } catch (err) {
      if (signal && signal.aborted) throw new Error('Local server installation cancelled.');
      lastError = err;
    }
  }

  throw lastError || new Error('Could not find a downloadable local server release for this platform.');
}

async function downloadAndHashArchive({ archiveUrl, totalHint, destFile, fetchFn, signal, onProgress }) {
  const res = await fetchFn(archiveUrl, {
    headers: { 'User-Agent': 'Agent-Gitu-Desktop' },
    redirect: 'follow',
    signal,
  });
  if (!res.ok) {
    throw new Error(`Server download failed (HTTP ${res.status}).`);
  }

  const headerLen = Number(res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-length') : 0);
  const totalBytes = Number.isFinite(headerLen) && headerLen > 0 ? headerLen : (totalHint || 0);
  const hash = createHash('sha256');
  const out = fs.createWriteStream(destFile, { mode: 0o600 });
  let receivedBytes = 0;

  try {
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      for (;;) {
        if (signal && signal.aborted) {
          throw new Error('Local server installation cancelled.');
        }
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        hash.update(buf);
        receivedBytes += buf.length;
        if (!out.write(buf)) {
          await new Promise((resolve) => out.once('drain', resolve));
        }
        const percent = totalBytes > 0 ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100)) : null;
        onProgress({
          stage: 'downloading',
          percent,
          receivedBytes,
          totalBytes,
          message: percent !== null
            ? `Downloading local server… ${percent}%`
            : `Downloading local server… ${(receivedBytes / (1024 * 1024)).toFixed(1)} MB`,
        });
      }
    } else {
      const buf = Buffer.from(await res.arrayBuffer());
      hash.update(buf);
      receivedBytes = buf.length;
      out.write(buf);
      onProgress({
        stage: 'downloading',
        percent: 100,
        receivedBytes,
        totalBytes: receivedBytes,
        message: 'Downloading local server… 100%',
      });
    }
    await new Promise((resolve, reject) => {
      out.end(resolve);
      out.on('error', reject);
    });
  } catch (err) {
    try { out.destroy(); } catch {}
    throw err;
  }

  return { sha256: hash.digest('hex').toLowerCase(), receivedBytes };
}

async function installLocalServer(options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  if (!['win32', 'linux', 'darwin'].includes(platform) || !['x64', 'arm64'].includes(arch) || (platform === 'win32' && arch !== 'x64')) {
    throw new Error(`Local server download is unsupported on ${platform}/${arch}.`);
  }

  const repo = options.repo || (env && env.AGENT_GITU_RELEASE_REPO) || DEFAULT_REPO;
  const fetchFn = options.fetchImpl || globalThis.fetch;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const signal = options.signal;
  if (signal && signal.aborted) {
    throw new Error('Local server installation cancelled.');
  }
  const installDir = options.installDir ? path.resolve(options.installDir) : defaultServerInstallDir(env);

  onProgress({ stage: 'resolving', percent: null, receivedBytes: 0, totalBytes: 0, message: 'Checking latest local server release…' });
  try {
    const source = await resolveDownloadSource({
      appVersion: options.appVersion,
      repo,
      env,
      fetchFn,
      platform,
      arch,
      signal,
    });

    onProgress({ stage: 'checksum', percent: null, receivedBytes: 0, totalBytes: 0, message: `Fetching checksum for v${source.version}…` });
    const shaRes = await fetchFn(source.shaUrl, {
      headers: { 'User-Agent': 'Agent-Gitu-Desktop' },
      redirect: 'follow',
      signal,
    });
    if (!shaRes.ok) {
      throw new Error(`Could not fetch server checksum (HTTP ${shaRes.status}).`);
    }
    const expectedSha = parseSha256Text(await shaRes.text());

    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), `gitu-server-dl-${randomUUID().slice(0, 8)}-`));
    const archiveFile = path.join(tempRoot, source.archiveName);
    const extractDir = path.join(tempRoot, 'extract');
    fs.mkdirSync(extractDir, { recursive: true });

    try {
      const { sha256 } = await downloadAndHashArchive({
        archiveUrl: source.archiveUrl,
        totalHint: 0,
        destFile: archiveFile,
        fetchFn,
        signal,
        onProgress,
      });

      onProgress({ stage: 'verifying', percent: 100, receivedBytes: 0, totalBytes: 0, message: 'Verifying download checksum…' });
      if (sha256 !== expectedSha) {
        throw new Error('Local server checksum mismatch. Download aborted for your safety.');
      }

      onProgress({ stage: 'extracting', percent: 100, receivedBytes: 0, totalBytes: 0, message: 'Installing local server…' });
      await runTarExtract(archiveFile, extractDir, signal);

      const extractedRoot = path.join(extractDir, source.label);
      const extractedAppDir = path.join(extractedRoot, 'app');
      if (!serverEntryExists(extractedAppDir)) {
        throw new Error('Downloaded local server archive is missing dist/server/server.js.');
      }

      fs.mkdirSync(installDir, { recursive: true });
      const finalRoot = path.join(installDir, source.label);
      const stagingDest = path.join(installDir, `.staging-${source.label}-${process.pid}`);
      fs.rmSync(stagingDest, { recursive: true, force: true });
      fs.cpSync(extractedRoot, stagingDest, { recursive: true });
      fs.rmSync(finalRoot, { recursive: true, force: true });
      fs.renameSync(stagingDest, finalRoot);

      const finalAppDir = path.join(finalRoot, 'app');
      const nodeExec = platform === 'win32'
        ? path.join(finalRoot, 'runtime', 'node.exe')
        : path.join(finalRoot, 'runtime', 'bin', 'node');

      const manifest = {
        version: source.version,
        platform,
        arch,
        label: source.label,
        rootDir: finalRoot,
        appDir: finalAppDir,
        nodeExecutable: fs.existsSync(nodeExec) ? nodeExec : null,
        sha256: expectedSha,
        installedAt: new Date().toISOString(),
      };
      atomicWriteJson(path.join(installDir, 'current.json'), manifest);

      onProgress({ stage: 'ready', percent: 100, receivedBytes: 0, totalBytes: 0, message: 'Local server installed.' });
      return {
        installed: true,
        source: 'downloaded',
        serverRoot: finalAppDir,
        rootDir: finalRoot,
        version: source.version,
        nodeExecutable: manifest.nodeExecutable,
        installDir,
      };
    } finally {
      try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch {}
    }
  } catch (err) {
    if (signal && signal.aborted) {
      throw new Error('Local server installation cancelled.');
    }
    throw err;
  }
}

module.exports = {
  DEFAULT_REPO,
  defaultServerInstallDir,
  serverEntryExists,
  resolveInstalledServer,
  expectedArchiveName,
  parseSha256Text,
  installLocalServer,
};
