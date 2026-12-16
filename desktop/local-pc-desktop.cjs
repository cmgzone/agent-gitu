const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { execFile, spawn } = require('node:child_process');

const SENSITIVE_PROCESS_RE = /^(consent|credentialuibroker|logonui|lockapp|1password|bitwarden|keepass|keepassxc|dashlane|lastpass|nordpass|enpass|roboform)$/i;
const SENSITIVE_TITLE_RE = /(windows security|user account control|credential manager|enter network credentials|unlock vault|master password|security key)/i;

function resolveWinWorkerPath(resourcesPath = process.resourcesPath) {
  const source = path.join(__dirname, '..', 'assets', 'host-desktop', 'win-worker.ps1');
  const bundled = resourcesPath ? path.join(resourcesPath, 'host-desktop', 'win-worker.ps1') : '';
  return bundled && fs.existsSync(bundled) ? bundled : source;
}

function assertWinWorkerPath(workerPath) {
  if (/\.asar([\\/]|$)/i.test(workerPath)) {
    throw new Error(`Windows desktop helper script is inside an asar archive and cannot be executed by PowerShell: ${workerPath}`);
  }
  if (!fs.existsSync(workerPath)) {
    throw new Error(`Windows desktop helper script missing: ${workerPath}`);
  }
  return workerPath;
}

function isSensitiveWindow(win) {
  if (!win) return false;
  const proc = String(win.processName || '').trim();
  const title = String(win.title || '').trim();
  if (proc && SENSITIVE_PROCESS_RE.test(proc)) return true;
  if (title && SENSITIVE_TITLE_RE.test(title)) return true;
  return false;
}

class WindowsLocalDesktopWorker {
  constructor(options = {}) {
    this.supported = process.platform === 'win32';
    this.platform = process.platform;
    this.workerPath = options.workerPath || resolveWinWorkerPath(options.resourcesPath);
    this.child = null;
    this.rl = null;
    this.pending = new Map();
    this.seq = 0;
    this.stderrTail = '';
    this.disposed = false;
  }

  ensureWorker() {
    if (this.disposed) throw new Error('Local PC desktop worker has been stopped.');
    if (!this.supported) throw new Error('Windows desktop worker requires win32.');
    if (this.child && !this.child.killed && this.child.exitCode === null) return this.child;
    assertWinWorkerPath(this.workerPath);

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', this.workerPath],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    this.child = child;
    this.stderrTail = '';

    const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    this.rl = rl;
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let msg;
      try { msg = JSON.parse(trimmed); } catch { return; }
      const entry = msg && msg.id ? this.pending.get(msg.id) : undefined;
      if (!entry) return;
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.ok) entry.resolve(msg.data);
      else entry.reject(new Error(msg.error || 'Windows desktop operation failed.'));
    });

    child.stderr.on('data', (chunk) => {
      this.stderrTail = (this.stderrTail + chunk.toString('utf8')).slice(-2000);
    });
    child.stdin.on('error', () => {});

    const failAll = (reason) => {
      if (this.child === child) this.child = null;
      if (this.rl === rl) {
        try { rl.close(); } catch {}
        this.rl = null;
      }
      for (const [id, entry] of this.pending) {
        this.pending.delete(id);
        clearTimeout(entry.timer);
        entry.reject(new Error(reason));
      }
    };

    child.on('error', (err) => failAll(err.message || 'Windows desktop worker failed.'));
    child.on('close', (code) => {
      const suffix = this.stderrTail.trim() ? `: ${this.stderrTail.trim().slice(-240)}` : '';
      failAll(`Windows desktop worker exited (${code ?? 'terminated'})${suffix}`);
    });

    return child;
  }

  call(cmd, params = {}, timeoutMs = 15_000) {
    const child = this.ensureWorker();
    const id = String(++this.seq);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Windows desktop ${cmd} timed out.`));
      }, timeoutMs);
      if (timer.unref) timer.unref();
      this.pending.set(id, { resolve, reject, timer });
      try {
        child.stdin.write(JSON.stringify({ id, cmd, params }) + '\n', 'utf8');
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error('Failed to write to Windows desktop worker.'));
      }
    });
  }

  ping() {
    return this.call('ping', {}, 25_000);
  }

  capture(options = {}) {
    return this.call('capture', options || {}, 15_000);
  }

  listWindows() {
    return this.call('windows', {}, 10_000);
  }

  focusWindow(options = {}) {
    return this.call('focus_window', options || {}, 10_000);
  }

  uiTree(options = {}) {
    return this.call('ui_tree', options || {}, 12_000);
  }

  clickElement(options = {}) {
    return this.call('click_element', options || {}, 12_000);
  }

  input(options = {}) {
    return this.call('input', options || {}, 12_000);
  }

  cursor() {
    return this.call('cursor', {}, 4_000);
  }

  async dispose() {
    this.disposed = true;
    const child = this.child;
    if (!child) return;
    try {
      child.stdin.write(JSON.stringify({ id: String(++this.seq), cmd: 'shutdown', params: {} }) + '\n', 'utf8');
      await new Promise((r) => setTimeout(r, 120));
    } catch {}
    if (!child.killed && child.exitCode === null) {
      try { child.kill(); } catch {}
    }
    this.child = null;
    try { this.rl?.close(); } catch {}
    this.rl = null;
  }
}

function execText(cmd, args, timeout = 8_000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error((stderr && String(stderr).trim()) || err.message || `${cmd} failed`));
        return;
      }
      resolve(String(stdout || ''));
    });
  });
}

function mapLinuxKey(rawKey) {
  const key = String(rawKey || '').trim();
  if (!key) return '';
  const parts = key.split('+').map((p) => p.trim()).filter(Boolean);
  const table = {
    ctrl: 'ctrl',
    control: 'ctrl',
    alt: 'alt',
    shift: 'shift',
    super: 'super',
    win: 'super',
    meta: 'super',
    enter: 'Return',
    return: 'Return',
    esc: 'Escape',
    escape: 'Escape',
    tab: 'Tab',
    backspace: 'BackSpace',
    delete: 'Delete',
    del: 'Delete',
    space: 'space',
    up: 'Up',
    down: 'Down',
    left: 'Left',
    right: 'Right',
    home: 'Home',
    end: 'End',
    pageup: 'Prior',
    pagedown: 'Next',
  };
  return parts
    .map((part) => table[part.toLowerCase()] || (part.length === 1 ? part : part))
    .join('+');
}

class LinuxLocalDesktopWorker {
  constructor(options = {}) {
    this.supported = process.platform === 'linux';
    this.platform = process.platform;
    this.getElectron = typeof options.getElectron === 'function'
      ? options.getElectron
      : () => {
        try { return require('electron'); } catch { return null; }
      };
  }

  getMonitors() {
    const el = this.getElectron();
    if (el && el.screen && typeof el.screen.getAllDisplays === 'function') {
      const primary = el.screen.getPrimaryDisplay?.();
      const displays = el.screen.getAllDisplays();
      return displays.map((d, index) => ({
        index,
        primary: Boolean(primary && d.id === primary.id) || index === 0,
        deviceName: d.label || `Display ${index + 1}`,
        x: d.bounds.x,
        y: d.bounds.y,
        width: d.bounds.width,
        height: d.bounds.height,
      }));
    }
    return [{ index: 0, primary: true, deviceName: 'Display 1', x: 0, y: 0, width: 1920, height: 1080 }];
  }

  async cursor() {
    const el = this.getElectron();
    let x = 0;
    let y = 0;
    if (el && el.screen && typeof el.screen.getCursorScreenPoint === 'function') {
      try {
        const pt = el.screen.getCursorScreenPoint();
        x = Math.round(pt.x);
        y = Math.round(pt.y);
      } catch {}
    } else {
      try {
        const out = await execText('xdotool', ['getmouselocation', '--shell'], 2000);
        const mx = /X=(\d+)/.exec(out);
        const my = /Y=(\d+)/.exec(out);
        if (mx) x = Number(mx[1]);
        if (my) y = Number(my[1]);
      } catch {}
    }

    let activeWindow = null;
    try {
      const winId = (await execText('xdotool', ['getactivewindow'], 2000)).trim();
      if (winId) {
        const title = (await execText('xdotool', ['getwindowname', winId], 2000)).trim();
        activeWindow = {
          hwnd: Number(winId) || 0,
          title,
          className: '',
          pid: 0,
          processName: '',
          minimized: false,
          active: true,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
        };
      }
    } catch {}

    return {
      cursor: { x, y, escDown: false },
      activeWindow,
    };
  }

  async ping() {
    const cur = await this.cursor();
    return {
      ready: true,
      monitors: this.getMonitors(),
      cursor: cur.cursor,
    };
  }

  async listWindows() {
    const monitors = this.getMonitors();
    try {
      const out = await execText('wmctrl', ['-lpG'], 4000);
      let activeHwnd = 0;
      try {
        activeHwnd = Number((await execText('xdotool', ['getactivewindow'], 2000)).trim()) || 0;
      } catch {}
      const windows = [];
      for (const line of out.split(/\r?\n/)) {
        const m = /^(0x[0-9a-f]+)\s+(-?\d+)\s+(\d+)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s+\S+\s+(.*)$/i.exec(line.trim());
        if (!m) continue;
        const hwnd = Number.parseInt(m[1], 16);
        const pid = Number(m[3]) || 0;
        const x = Number(m[4]) || 0;
        const y = Number(m[5]) || 0;
        const width = Number(m[6]) || 0;
        const height = Number(m[7]) || 0;
        const title = (m[8] || '').trim();
        if (!title) continue;
        windows.push({
          hwnd,
          title,
          className: '',
          pid,
          processName: '',
          minimized: false,
          active: activeHwnd ? hwnd === activeHwnd : false,
          bounds: { x, y, width, height },
        });
      }
      return { windows, monitors };
    } catch {
      return { windows: [], monitors };
    }
  }

  async focusWindow(options = {}) {
    const { windows } = await this.listWindows();
    let target = null;
    if (typeof options.hwnd === 'number') {
      target = windows.find((w) => w.hwnd === options.hwnd) || null;
    } else if (typeof options.title === 'string' && options.title.trim()) {
      const needle = options.title.trim().toLowerCase();
      target = windows.find((w) => w.title.toLowerCase().includes(needle)) || null;
    } else if (typeof options.app === 'string' && options.app.trim()) {
      const needle = options.app.trim().toLowerCase();
      target = windows.find((w) => w.title.toLowerCase().includes(needle)) || null;
    }
    if (!target) {
      throw new Error('Could not find that window on Linux.');
    }
    try {
      await execText('wmctrl', ['-ia', `0x${target.hwnd.toString(16)}`], 4000);
    } catch {
      await execText('xdotool', ['windowactivate', String(target.hwnd)], 4000);
    }
    const cur = await this.cursor();
    return { window: target, cursor: cur.cursor };
  }

  async capture(options = {}) {
    const monitors = this.getMonitors();
    const monitorIndex = typeof options.monitorIndex === 'number' && options.monitorIndex >= 0
      ? Math.min(options.monitorIndex, Math.max(0, monitors.length - 1))
      : 0;
    const mon = monitors[monitorIndex] || monitors[0] || { index: 0, primary: true, deviceName: 'Display 1', x: 0, y: 0, width: 1920, height: 1080 };
    const maxWidth = typeof options.maxWidth === 'number' && options.maxWidth > 0 ? options.maxWidth : 1280;
    const quality = typeof options.quality === 'number' && options.quality > 0 ? Math.min(100, options.quality) : 78;
    const format = options.format === 'png' ? 'png' : 'jpeg';

    const cur = await this.cursor();
    const el = this.getElectron();
    if (el && el.desktopCapturer && typeof el.desktopCapturer.getSources === 'function') {
      const scale = mon.width > maxWidth ? maxWidth / mon.width : 1;
      const thumbW = Math.max(320, Math.round(mon.width * scale));
      const thumbH = Math.max(180, Math.round(mon.height * scale));
      const sources = await el.desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: thumbW, height: thumbH },
      });
      const source = sources[monitorIndex] || sources[0];
      if (source && source.thumbnail && !source.thumbnail.isEmpty()) {
        const size = source.thumbnail.getSize();
        const buf = format === 'png' ? source.thumbnail.toPNG() : source.thumbnail.toJPEG(quality);
        return {
          originX: mon.x,
          originY: mon.y,
          captureWidth: mon.width,
          captureHeight: mon.height,
          width: size.width,
          height: size.height,
          scaleX: size.width > 0 ? mon.width / size.width : 1,
          scaleY: size.height > 0 ? mon.height / size.height : 1,
          mode: 'screen',
          base64: buf.toString('base64'),
          mimeType: format === 'png' ? 'image/png' : 'image/jpeg',
          activeWindow: cur.activeWindow,
          cursor: cur.cursor,
          monitors,
        };
      }
    }

    const tmpImg = path.join(os.tmpdir(), `gitu-linux-cap-${process.pid}-${Date.now()}.${format === 'png' ? 'png' : 'jpg'}`);
    try {
      try {
        await execText('scrot', ['-z', tmpImg], 8000);
      } catch {
        await execText('import', ['-window', 'root', tmpImg], 8000);
      }
      const buf = fs.readFileSync(tmpImg);
      return {
        originX: mon.x,
        originY: mon.y,
        captureWidth: mon.width,
        captureHeight: mon.height,
        width: mon.width,
        height: mon.height,
        scaleX: 1,
        scaleY: 1,
        mode: 'screen',
        base64: buf.toString('base64'),
        mimeType: format === 'png' ? 'image/png' : 'image/jpeg',
        activeWindow: cur.activeWindow,
        cursor: cur.cursor,
        monitors,
      };
    } catch {
      throw new Error('Linux screen capture failed. Ensure desktop capture permission is granted or install scrot.');
    } finally {
      try { if (fs.existsSync(tmpImg)) fs.unlinkSync(tmpImg); } catch {}
    }
  }

  async uiTree() {
    return { window: null, count: 0, truncated: false, elements: [] };
  }

  async clickElement() {
    throw new Error('Semantic UI tree clicking is Windows-only; click using screen coordinates instead.');
  }

  async input(options = {}) {
    const curCheck = await this.cursor();
    if (isSensitiveWindow(curCheck.activeWindow)) {
      throw new Error('Blocked input on a sensitive security or password window.');
    }

    const action = String(options.action || '').trim();
    const x = typeof options.x === 'number' ? Math.round(options.x) : null;
    const y = typeof options.y === 'number' ? Math.round(options.y) : null;

    if (action === 'launch') {
      const appCmd = String(options.app || '').trim();
      if (!appCmd) throw new Error('Specify an application command to launch.');
      const child = spawn(appCmd, { shell: true, detached: true, stdio: 'ignore' });
      child.unref();
      const cur = await this.cursor();
      return { cursor: cur.cursor, launched: { launched: appCmd, pid: child.pid || 0 } };
    }

    const runXdotool = async (args) => {
      try {
        await execText('xdotool', args, 6000);
      } catch (err) {
        const msg = err && err.message ? err.message : '';
        if (/ENOENT|not found/i.test(msg)) {
          throw new Error('Linux mouse/keyboard control requires xdotool (install with: sudo apt install xdotool).');
        }
        throw err;
      }
    };

    if (action === 'move' && x !== null && y !== null) {
      await runXdotool(['mousemove', String(x), String(y)]);
    } else if (action === 'click') {
      if (x !== null && y !== null) await runXdotool(['mousemove', '--sync', String(x), String(y)]);
      const button = options.button === 3 ? '3' : options.button === 2 ? '2' : '1';
      await runXdotool(['click', button]);
    } else if (action === 'double_click') {
      if (x !== null && y !== null) await runXdotool(['mousemove', '--sync', String(x), String(y)]);
      await runXdotool(['click', '--repeat', '2', '--delay', '60', '1']);
    } else if (action === 'right_click') {
      if (x !== null && y !== null) await runXdotool(['mousemove', '--sync', String(x), String(y)]);
      await runXdotool(['click', '3']);
    } else if (action === 'drag') {
      const sx = typeof options.startX === 'number' ? Math.round(options.startX) : x;
      const sy = typeof options.startY === 'number' ? Math.round(options.startY) : y;
      const ex = typeof options.endX === 'number' ? Math.round(options.endX) : x;
      const ey = typeof options.endY === 'number' ? Math.round(options.endY) : y;
      if (sx === null || sy === null || ex === null || ey === null) {
        throw new Error('drag requires start and end coordinates.');
      }
      await runXdotool(['mousemove', '--sync', String(sx), String(sy), 'mousedown', '1', 'mousemove', '--sync', String(ex), String(ey), 'mouseup', '1']);
    } else if (action === 'scroll') {
      if (x !== null && y !== null) await runXdotool(['mousemove', '--sync', String(x), String(y)]);
      const delta = typeof options.delta === 'number' ? options.delta : 4;
      const button = delta >= 0 ? '5' : '4';
      const count = Math.max(1, Math.min(24, Math.abs(Math.round(delta))));
      await runXdotool(['click', '--repeat', String(count), button]);
    } else if (action === 'type') {
      const text = String(options.text || '');
      if (text) await runXdotool(['type', '--delay', '12', '--', text]);
    } else if (action === 'key') {
      const mapped = mapLinuxKey(options.key);
      if (!mapped) throw new Error('Specify a key to press.');
      await runXdotool(['key', mapped]);
    } else {
      throw new Error(`Unsupported Linux desktop input action: ${action}`);
    }

    const cur = await this.cursor();
    return { cursor: cur.cursor };
  }

  async dispose() {}
}

class UnsupportedLocalDesktopWorker {
  constructor() {
    this.supported = false;
    this.platform = process.platform;
  }
  async ping() { throw new Error(`Desktop screen control is unavailable on ${this.platform}.`); }
  async capture() { throw new Error(`Desktop screen control is unavailable on ${this.platform}.`); }
  async listWindows() { return { windows: [], monitors: [] }; }
  async focusWindow() { throw new Error(`Desktop screen control is unavailable on ${this.platform}.`); }
  async uiTree() { return { window: null, count: 0, truncated: false, elements: [] }; }
  async clickElement() { throw new Error(`Desktop screen control is unavailable on ${this.platform}.`); }
  async input() { throw new Error(`Desktop screen control is unavailable on ${this.platform}.`); }
  async cursor() { throw new Error(`Desktop screen control is unavailable on ${this.platform}.`); }
  async dispose() {}
}

function createLocalDesktopWorker(options = {}) {
  if (process.platform === 'win32') return new WindowsLocalDesktopWorker(options);
  if (process.platform === 'linux') return new LinuxLocalDesktopWorker(options);
  return new UnsupportedLocalDesktopWorker();
}

module.exports = {
  resolveWinWorkerPath,
  assertWinWorkerPath,
  WindowsLocalDesktopWorker,
  LinuxLocalDesktopWorker,
  UnsupportedLocalDesktopWorker,
  createLocalDesktopWorker,
};
