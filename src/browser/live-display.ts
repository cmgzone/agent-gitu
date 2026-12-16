import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const activeDisplays = new Set<number>();

function findBinary(name: string): string | undefined {
  const dirs = new Set<string>([
    ...(process.env['PATH'] ?? '').split(path.delimiter).filter(Boolean),
    '/usr/bin',
    '/usr/local/bin',
  ]);
  for (const dir of dirs) {
    const candidate = path.join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

async function allocateFreePort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => {
        if (err) reject(err);
        else if (!port) reject(new Error('Could not allocate a loopback VNC port.'));
        else resolve(port);
      });
    });
  });
}

function allocateDisplayNumber(): number {
  for (let n = 70; n <= 98; n++) {
    if (activeDisplays.has(n)) continue;
    if (existsSync(`/tmp/.X${n}-lock`) || existsSync(`/tmp/.X11-unix/X${n}`)) continue;
    activeDisplays.add(n);
    return n;
  }
  throw new Error('No free X display slot (:70-:98) is available.');
}

function captureStderr(proc: ChildProcess): () => string {
  const chunks: string[] = [];
  proc.stderr?.setEncoding('utf8');
  proc.stderr?.on('data', (chunk: string) => {
    chunks.push(chunk);
    if (chunks.length > 20) chunks.shift();
  });
  return () => chunks.join('').trim();
}

async function waitFor(check: () => Promise<boolean> | boolean, proc: ChildProcess, label: string, stderr: () => string, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null || proc.signalCode !== null) {
      const detail = stderr();
      throw new Error(`${label} exited early (${proc.exitCode ?? proc.signalCode})${detail ? `: ${detail}` : ''}`);
    }
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  const detail = stderr();
  throw new Error(`${label} timed out after ${timeoutMs}ms${detail ? `: ${detail}` : ''}`);
}

function probePort(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.setTimeout(250);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function stopChild(proc: ChildProcess | undefined): Promise<void> {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(killTimer);
      clearTimeout(giveUpTimer);
      resolve();
    };
    proc.once('exit', finish);
    try {
      proc.kill('SIGTERM');
    } catch {
      finish();
      return;
    }
    const killTimer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        finish();
      }
    }, 1500);
    const giveUpTimer = setTimeout(finish, 2500);
    killTimer.unref?.();
    giveUpTimer.unref?.();
  });
}

const KEY_MAP: Record<string, string> = {
  Enter: 'Return',
  Backspace: 'BackSpace',
  Delete: 'Delete',
  Tab: 'Tab',
  Escape: 'Escape',
  'ctrl+l': 'ctrl+l',
  'alt+Left': 'alt+Left',
};

/**
 * On-demand borderless X11 + VNC virtual display for streaming a real Chrome
 * window into the browser side panel.
 */
export class LiveChromeDisplay {
  private displayNum?: number;
  private vncPort?: number;
  private xvfb?: ChildProcess;
  private openbox?: ChildProcess;
  private x11vnc?: ChildProcess;
  private openboxRcPath?: string;
  private starting?: Promise<void>;

  constructor(private readonly profileDir: string) {}

  static supported(): boolean {
    if (process.platform !== 'linux') return false;
    if (process.env['AGENT_GITU_BROWSER_HEADLESS'] === '1') return false;
    return Boolean(findBinary('Xvfb') && findBinary('x11vnc'));
  }

  get display(): string {
    if (this.displayNum === undefined) throw new Error('LiveChromeDisplay is not started.');
    return `:${this.displayNum}`;
  }

  get running(): boolean {
    return Boolean(
      this.displayNum !== undefined &&
      this.vncPort !== undefined &&
      this.xvfb &&
      this.xvfb.exitCode === null &&
      this.x11vnc &&
      this.x11vnc.exitCode === null,
    );
  }

  async start(): Promise<void> {
    if (this.running) return;
    if (this.starting) return this.starting;
    this.starting = this.startInternal().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  private async startInternal(): Promise<void> {
    await this.close();
    const xvfbBin = findBinary('Xvfb');
    const x11vncBin = findBinary('x11vnc');
    if (!xvfbBin || !x11vncBin) throw new Error('Xvfb or x11vnc is not installed.');

    mkdirSync(this.profileDir, { recursive: true, mode: 0o700 });
    const displayNum = allocateDisplayNumber();
    this.displayNum = displayNum;

    try {
      const port = await allocateFreePort();
      this.vncPort = port;
      const displayStr = `:${displayNum}`;
      const socketPath = `/tmp/.X11-unix/X${displayNum}`;

      this.xvfb = spawn(xvfbBin, [displayStr, '-screen', '0', '1280x800x24', '-nolisten', 'tcp', '-noreset'], {
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      this.xvfb.unref();
      const xvfbErr = captureStderr(this.xvfb);
      await waitFor(() => existsSync(socketPath), this.xvfb, 'Xvfb', xvfbErr);

      const openboxBin = findBinary('openbox');
      if (openboxBin) {
        this.openboxRcPath = path.join(this.profileDir, '.openbox-rc.xml');
        const rcXml = `<?xml version="1.0" encoding="UTF-8"?>
<openbox_config xmlns="http://openbox.org/3.4/rc">
  <applications>
    <application class="*">
      <decor>no</decor>
      <maximized>true</maximized>
      <position force="yes"><x>0</x><y>0</y></position>
    </application>
  </applications>
</openbox_config>
`;
        writeFileSync(this.openboxRcPath, rcXml, { mode: 0o600 });
        this.openbox = spawn(openboxBin, ['--config-file', this.openboxRcPath], {
          env: { ...process.env, DISPLAY: displayStr },
          stdio: ['ignore', 'ignore', 'ignore'],
        });
        this.openbox.unref();
      }

      this.x11vnc = spawn(
        x11vncBin,
        [
          '-display',
          displayStr,
          '-localhost',
          '-rfbport',
          String(port),
          '-forever',
          '-shared',
          '-nopw',
          '-repeat',
          '-noxdamage',
          '-input_skip',
          '1',
          '-input_eagerly',
          '-wait',
          '10',
          '-defer',
          '0',
          '-setdefer',
          '-2',
          '-nonap',
          '-sb',
          '0',
          '-nowait_bog',
        ],
        {
          env: { ...process.env, DISPLAY: displayStr },
          stdio: ['ignore', 'ignore', 'pipe'],
        },
      );
      this.x11vnc.unref();
      const vncErr = captureStderr(this.x11vnc);
      await waitFor(() => probePort(port), this.x11vnc, 'x11vnc', vncErr);
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  connectStream(): net.Socket {
    if (!this.running || this.vncPort === undefined) {
      throw new Error('Live Chrome display is not running.');
    }
    return net.connect(this.vncPort, '127.0.0.1');
  }

  async sendInput(input: { action: 'type'; text: string } | { action: 'key'; key: string }): Promise<void> {
    if (!this.running) throw new Error('Live Chrome display is not running.');
    const xdotoolBin = findBinary('xdotool');
    if (!xdotoolBin) throw new Error('xdotool is not installed for display keyboard input.');
    const args =
      input.action === 'type'
        ? ['type', '--clearmodifiers', '--delay', '0', '--', input.text]
        : ['key', '--clearmodifiers', KEY_MAP[input.key] ?? input.key];
    await new Promise<void>((resolve, reject) => {
      const child = spawn(xdotoolBin, args, {
        env: { ...process.env, DISPLAY: this.display },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      const stderr = captureStderr(child);
      child.once('error', reject);
      child.once('exit', (code) => {
        if (code === 0) resolve();
        else reject(new Error(stderr() || `xdotool exited with code ${code}`));
      });
    });
  }

  async close(): Promise<void> {
    const x11vnc = this.x11vnc;
    const openbox = this.openbox;
    const xvfb = this.xvfb;
    const num = this.displayNum;
    const rc = this.openboxRcPath;
    this.x11vnc = undefined;
    this.openbox = undefined;
    this.xvfb = undefined;
    this.vncPort = undefined;
    this.displayNum = undefined;
    this.openboxRcPath = undefined;
    await Promise.all([stopChild(x11vnc), stopChild(openbox), stopChild(xvfb)]);
    if (rc) rmSync(rc, { force: true });
    if (num !== undefined) activeDisplays.delete(num);
  }
}
