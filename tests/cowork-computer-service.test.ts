import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { EventEmitter } from 'node:events';
import { afterAll, describe, expect, it, vi } from 'vitest';

const root = fs.mkdtempSync(path.join(tmpdir(), 'computer-service-'));
const source = fs.readFileSync(new URL('../assets/cowork-computer/server.cjs', import.meta.url), 'utf8');
const nodeRequire = createRequire(import.meta.url);
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** Run the actual container service against temporary files and a browser
 * double. Docker integration is tested separately when Docker is available. */
function service(name: string, processMock?: { spawn: (...args: any[]) => any; kill: (...args: any[]) => any }, desktop = false, googleChrome=true) {
  const workspace = path.join(root, name);
  fs.mkdirSync(workspace);
  const home = path.join(root, name + '-home');
  fs.mkdirSync(home);
  const translate = (p: string) => p.startsWith('/workspace') ? path.join(workspace, p.slice('/workspace'.length)) : p.startsWith('/home/agent') ? path.join(home, p.slice('/home/agent'.length)) : path.join(root, name + (p.startsWith('/tmp/gitu-desktop.') ? '-desktop' + path.extname(p) : '-key'));
  const files = {
    ...fs,
    existsSync: (p: string) => p==='/usr/bin/google-chrome-stable'?googleChrome:fs.existsSync(translate(p)),
    readFileSync: (p: string, ...args: any[]) => (fs.readFileSync as any)(translate(p), ...args),
    writeFileSync: (p: string, ...args: any[]) => (fs.writeFileSync as any)(translate(p), ...args),
    statSync: (p: string) => fs.statSync(translate(p)),
    mkdirSync: (p: string, options: any) => fs.mkdirSync(translate(p), options),
    readdirSync: (p: string, options: any) => fs.readdirSync(translate(p), options),
    openSync: (p: string, ...args: any[]) => (fs.openSync as any)(translate(p), ...args),
    closeSync: fs.closeSync,
    readSync: fs.readSync,
    writeSync: fs.writeSync,
    createReadStream: (p: string, ...args: any[]) => (fs.createReadStream as any)(translate(p), ...args),
    realpathSync: (p: string) => {
      const real = fs.realpathSync(translate(p));
      const relative = path.relative(workspace, real);
      if (!relative.startsWith('..') && !path.isAbsolute(relative)) return '/workspace' + (relative ? '/' + relative.replaceAll('\\', '/') : '');
      const homeRelative = path.relative(home, real);
      return !homeRelative.startsWith('..') && !path.isAbsolute(homeRelative) ? '/home/agent' + (homeRelative ? '/' + homeRelative.replaceAll('\\', '/') : '') : real;
    },
  };
  let url = 'about:blank';
  const page = {
    setDefaultTimeout: vi.fn(),
    goto: vi.fn(async (next: string) => {
      url = next;
    }),
    url: () => url,
    title: async () => 'Private page',
    screenshot: vi.fn(async () => Buffer.from('screenshot-bytes')),
    locator: () => ({ innerText: async () => 'Visible page content' }),
  };
  let closed: () => void = () => {};
  const launch = vi.fn(async () => ({ pages: () => [page], close: async () => { closed(); }, on: (_event: string, callback: () => void) => { closed = callback; } }));
  let handler: any;
  const capture = vi.fn((_command: string, _args: string[], _options: unknown, callback: (error: Error | null, output: string) => void) => {
    if (_command === 'scrot') files.writeFileSync(_args.at(-1)!, Buffer.from('desktop-' + name));
    callback(null, '');
  });
  const context: any = {
    require: (name: string) =>
      name === './browser-auth.cjs' ? nodeRequire('../assets/cowork-computer/browser-auth.cjs') : name === 'node:fs'
        ? files
        : name === 'node:path'
          ? path.posix
          : name === 'node:child_process'
            ? { ...nodeRequire('node:child_process'), ...(processMock ? { spawn: processMock.spawn } : {}), execFile: capture }
          : name === 'playwright'
            ? { chromium: { launchPersistentContext: launch } }
            : name === 'node:http'
              ? {
                  createServer: (callback: any) => {
                    handler = callback;
                    return { listen: () => {} };
                  },
                }
              : nodeRequire(name),
    Buffer,
    URL,
    setTimeout,
    clearTimeout,
    process: { kill: processMock?.kill ?? process.kill, env: { DISPLAY: desktop ? ':99' : undefined } },
  };
  runInNewContext(source + '\nglobalThis.executeTool = execute; globalThis.cancelTool = id => cancelled.add(id);', context);
  return {
    workspace,
    home,
    launch,
    page,
    handler,
    capture,
    closeBrowser: () => closed(),
    cancel: (id: string) => context.cancelTool(id),
    execute: (tool: string, params: Record<string, unknown>, id = 'test-id') => context.executeTool({ id, tool, params }) as Promise<{ ok: boolean; output: string; image?: string }>,
  };
}

describe('virtual computer service', () => {
  it('does not replay a cancelled agent click after an earlier screen capture finishes', async () => {
    const a = service('cancelled-desktop-queue', undefined, true);
    const capture = a.capture.getMockImplementation()!;
    let finish!: () => void;
    a.capture.mockImplementationOnce((command, args, options, callback) => { finish = () => capture(command, args, options, callback); });
    const frame = a.execute('desktop_screenshot', {}, 'frame');
    await vi.waitFor(() => expect(finish).toBeDefined());
    const queued = a.execute('desktop_input', { action: 'click', x: 100, y: 100 }, 'old-agent-input');
    a.cancel('old-agent-input');
    const rejected = expect(queued).rejects.toThrow('cancelled');
    finish();
    await frame; await rejected;
    expect(a.capture).toHaveBeenCalledOnce();
    expect(a.capture.mock.calls[0]![0]).toBe('scrot');
  });
  it('exports downloaded media above the text limit and imports it into another workspace', async () => {
    const a = service('download-media');
    const b = service('receive-media');
    const downloads = path.join(a.home, 'Downloads');
    fs.mkdirSync(downloads);
    const media = Buffer.alloc(3_000_001, 73);
    fs.writeFileSync(path.join(downloads, 'clip.mp4'), media);
    expect((await a.execute('list_files', { path: '/home/agent/Downloads' })).output).toBe('clip.mp4');
    const exported = await a.execute('export_file', { path: '/home/agent/Downloads/clip.mp4' });
    expect(Buffer.from(exported.output, 'base64').equals(media)).toBe(true);
    await b.execute('import_file', { path: 'clip.mp4', data: exported.output });
    expect(fs.readFileSync(path.join(b.workspace, 'clip.mp4')).equals(media)).toBe(true);
    fs.writeFileSync(path.join(downloads, 'too-large.mp4'), Buffer.alloc(20_000_001));
    await expect(a.execute('export_file', { path: '/home/agent/Downloads/too-large.mp4' })).rejects.toThrow('20 MB');
    await expect(a.execute('export_file', { path: '/home/agent/Downloads' })).rejects.toThrow('regular files');
  });

  it('reads desktop files for chat sharing while keeping writes inside the workspace', async () => {
    const a = service('transfer-desktop');
    const downloads = path.join(a.home, 'Downloads');
    fs.mkdirSync(downloads);
    const media = Buffer.alloc(3_000_001, 73);
    fs.writeFileSync(path.join(downloads, 'clip.mp4'), media);
    const info = await a.execute('file_transfer_info', { path: '/home/agent/Downloads/clip.mp4' });
    expect(JSON.parse(info.output).size).toBe(media.length);
    const checksum = await a.execute('file_transfer_checksum', { path: '/home/agent/Downloads/clip.mp4' });
    expect(checksum.output).toBe(createHash('sha256').update(media).digest('hex'));
    const chunk = await a.execute('file_transfer_read', { path: '/home/agent/Downloads/clip.mp4', offset: 0, length: media.length });
    expect(Buffer.from(chunk.output, 'base64').equals(media)).toBe(true);
    await expect(a.execute('file_transfer_info', { path: '/home/agent/manual-browser/Cookies' })).rejects.toThrow(/workspace/);
    await expect(a.execute('file_transfer_write', { path: '/home/agent/Downloads/clip.mp4', offset: 0, data: 'AA==' })).rejects.toThrow(/workspace/);
  });
  it('does not export browser profiles or symlinks from downloads to private files', async () => {
    const a = service('download-guard');
    const downloads = path.join(a.home, 'Downloads');
    const profile = path.join(a.home, 'manual-browser');
    fs.mkdirSync(downloads); fs.mkdirSync(profile);
    fs.writeFileSync(path.join(profile, 'Cookies'), 'private');
    fs.symlinkSync(profile, path.join(downloads, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
    for (const tool of ['export_file', 'list_files']) {
      for (const target of ['/home/agent/manual-browser/Cookies', '/home/agent/Downloads/../manual-browser/Cookies', '/home/agent/Downloads/escape/Cookies']) {
        await expect(a.execute(tool, { path: target })).rejects.toThrow(/workspace/);
      }
    }
    await expect(a.execute('write_file', { path: '/home/agent/Downloads/clip.mp4', content: 'overwrite' })).rejects.toThrow(/workspace/);
  });
  it('reopens the shared browser after the user closes its window', async () => {
    const a = service('browser-reopen', undefined, true);
    await a.execute('browse', { action: 'state' });
    a.closeBrowser();
    await a.execute('browse', { action: 'state' });
    expect(a.launch).toHaveBeenCalledTimes(2);
  });
  it('requires real Google Chrome when opening the owner profile',async()=>{
    const missing=service('missing-profile-chrome',undefined,true,false);
    await expect(missing.execute('desktop_input',{action:'launch',app:'browser',requireGoogleChrome:true})).rejects.toThrow('AMD64');
    expect(missing.launch).not.toHaveBeenCalled();
    const spawn=vi.fn(()=>{const child=new EventEmitter() as EventEmitter&{unref:()=>void};child.unref=vi.fn();queueMicrotask(()=>child.emit('spawn'));return child;});
    const ready=service('regular-profile-chrome',{spawn,kill:vi.fn()},true,true);
    expect((await ready.execute('desktop_input',{action:'launch',app:'browser',requireGoogleChrome:true})).ok).toBe(true);
    expect(spawn).toHaveBeenCalledWith('node',['/computer/open-browser.cjs'],{stdio:'ignore'});
    expect(ready.launch).not.toHaveBeenCalled();
  });
  it('uses compressed frames for the interactive viewer while retaining PNG captures', async () => {
    const a = service('compressed-desktop', undefined, true);
    await a.execute('desktop_screenshot', { format: 'jpeg' });
    expect(a.capture).toHaveBeenLastCalledWith('scrot', ['--overwrite', '--quality', '55', '/tmp/gitu-desktop.jpg'], { timeout: 10000 }, expect.any(Function));
    await a.execute('desktop_screenshot', {});
    expect(a.capture).toHaveBeenLastCalledWith('scrot', ['--overwrite', '/tmp/gitu-desktop.png'], { timeout: 10000 }, expect.any(Function));
  });
  it('validates desktop input before invoking X11 and keeps text out of shell commands', async () => {
    const a = service('desktop-input', undefined, true);
    for (const params of [
      { action: 'click', x: -1, y: 20 }, { action: 'click', x: 1280, y: 20 },
      { action: 'drag', x: 1, y: 1, endX: 10, endY: 800 },
      { action: 'click', x: 1, y: 1, button: 9 }, { action: 'scroll', x: 1, y: 1, delta: 1000 },
      { action: 'key', key: 'Return exec evil' }, { action: 'key', key: '--window=1' },
      { action: 'type', text: 'x'.repeat(2001) }, { action: 'type', text: 'a\0b' },
      { action: 'launch', app: '__proto__' }, { action: 'launch', app: 'sh' },
    ]) await expect(a.execute('desktop_input', params)).rejects.toThrow();
    expect(a.capture).not.toHaveBeenCalled();
    await a.execute('desktop_input', { action: 'click', x: 1279, y: 799, button: 3 });
    expect(a.capture).toHaveBeenLastCalledWith('xdotool', ['mousemove', '1279', '799', 'click', '--clearmodifiers', '--repeat', '1', '--delay', '120', '3'], { timeout: 10000 }, expect.any(Function));
    await a.execute('desktop_input', { action: 'double_click', x: 77, y: 525 });
    expect(a.capture).toHaveBeenLastCalledWith('xdotool', ['mousemove', '77', '525', 'click', '--clearmodifiers', '--repeat', '2', '--delay', '120', '1'], { timeout: 10000 }, expect.any(Function));
    await a.execute('desktop_input', { action: 'drag', x: 10, y: 20, endX: 100, endY: 200 });
    expect(a.capture).toHaveBeenCalledWith('xdotool', ['mousemove', '10', '20', 'mousedown', '1', 'sleep', '0.05', 'mousemove', '100', '200', 'sleep', '0.05', 'mouseup', '1'], { timeout: 10000 }, expect.any(Function));
    expect(a.capture).toHaveBeenLastCalledWith('xdotool', ['mouseup', '1'], { timeout: 2000 }, expect.any(Function));
    await a.execute('desktop_input', { action: 'scroll', x: 77, y: 525, delta: 2 });
    expect(a.capture).toHaveBeenLastCalledWith('xdotool', ['mousemove', '77', '525', 'click', '--repeat', '2', '--delay', '20', '5'], { timeout: 10000 }, expect.any(Function));
    for (const call of a.capture.mock.calls) {
      expect(call[1]).not.toContain('--sync');
    }
    const text = '--file /etc/passwd; $(evil)';
    await a.execute('desktop_input', { action: 'type', text });
    expect(a.capture).toHaveBeenLastCalledWith('xdotool', ['type', '--clearmodifiers', '--delay', '0', '--', text], { timeout: 10000 }, expect.any(Function));
    await a.execute('desktop_input', { action: 'key', key: 'ctrl+alt+Return' });
    expect(a.capture).toHaveBeenLastCalledWith('xdotool', ['key', '--clearmodifiers', 'ctrl+alt+Return'], { timeout: 10000 }, expect.any(Function));
    await expect(service('input-no-display').execute('desktop_input', { action: 'click', x: 1, y: 1 })).rejects.toThrow('no desktop display');
  });
  it('captures the full private desktop and puts the agent browser on that display', async () => {
    const a = service('desktop-a', undefined, true);
    const b = service('desktop-b', undefined, true);
    await a.execute('browse', { action: 'navigate', url: 'https://example.com' });
    expect(a.launch).toHaveBeenCalledWith('/home/agent/browser', expect.objectContaining({ headless: false }));
    const first = await a.execute('desktop_screenshot', {});
    const second = await b.execute('desktop_screenshot', {});
    expect(Buffer.from(first.output, 'base64').toString()).toBe('desktop-desktop-a');
    expect(first.output).not.toBe(second.output);
    expect(a.capture).toHaveBeenCalledWith('scrot', ['--overwrite', '/tmp/gitu-desktop.png'], { timeout: 10000 }, expect.any(Function));
    expect(a.page.screenshot).not.toHaveBeenCalled();
  });

  it('reports a missing desktop display instead of returning a browser-only screenshot', async () => {
    const a = service('no-display');
    await expect(a.execute('desktop_screenshot', {})).rejects.toThrow('no desktop display');
    expect(a.capture).not.toHaveBeenCalled();
  });
  it('returns screenshot pixels and supports the advertised evidence action', async () => {
    const a = service('browser-image');
    expect((await a.execute('browse', { action: 'evidence' })).output).toContain('Visible page content');
    const result = await a.execute('browse', { action: 'screenshot' });
    expect(result.image).toBe('data:image/png;base64,' + Buffer.from('screenshot-bytes').toString('base64'));
  });
  it('keeps an explicit background process available for logs and stop', async () => {
    const child = Object.assign(new EventEmitter(), { pid: 123, stdout: new EventEmitter(), stderr: new EventEmitter() });
    const kill = vi.fn();
    const a = service('background', { spawn: () => { queueMicrotask(() => child.emit('spawn')); return child; }, kill });
    const started = await a.execute('run_command', { command: 'npm run dev', background: true });
    expect(started.output).toContain('Background process started: test-id');
    child.stdout.emit('data', Buffer.from('Listening on port 3000'));
    const status = await a.execute('computer_process', { action: 'status', id: 'test-id' });
    expect(JSON.parse(status.output)).toMatchObject({ running: true, output: 'Listening on port 3000' });
    expect(kill).not.toHaveBeenCalled();
    await a.execute('computer_process', { action: 'stop', id: 'test-id' });
    expect(kill).toHaveBeenCalledWith(-123, 'SIGKILL');
    child.emit('close', 0);
    expect(JSON.parse((await a.execute('computer_process', { action: 'status', id: 'test-id' })).output).running).toBe(false);
  });

  it('uses private files, literal replacements and binary artifact round trips', async () => {
    const a = service('files-a');
    const b = service('files-b');
    await a.execute('write_file', { path: 'notes/report.txt', content: 'old text' });
    await a.execute('apply_edit', { path: 'notes/report.txt', oldString: 'old', newString: '$& literal' });
    expect((await a.execute('read_file', { path: 'notes/report.txt' })).output).toBe('$& literal text');
    await expect(b.execute('read_file', { path: 'notes/report.txt' })).rejects.toThrow();
    const binary = Buffer.from([0, 255, 128, 1]).toString('base64');
    await a.execute('import_file', { path: 'binary.bin', data: binary });
    expect((await a.execute('export_file', { path: 'binary.bin' })).output).toBe(binary);
    expect((await a.execute('list_files', { path: '.' })).output).toContain('notes/');
  });

  it('rejects path traversal and symlink escapes for reads and writes', async () => {
    const a = service('guard');
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'secret'), 'private');
    fs.symlinkSync(outside, path.join(a.workspace, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
    for (const tool of ['read_file', 'write_file', 'export_file']) {
      for (const target of ['../secret', '/etc/passwd', 'escape/secret']) {
        await expect(a.execute(tool, { path: target, content: 'changed' })).rejects.toThrow(/workspace/);
      }
    }
    expect(fs.readFileSync(path.join(outside, 'secret'), 'utf8')).toBe('private');
  });

  it('keeps separate persistent browser contexts and rejects file URLs', async () => {
    const a = service('browser-a');
    const b = service('browser-b');
    await a.execute('browse', { action: 'navigate', url: 'https://example.com/a' });
    await a.execute('browse', { action: 'navigate', url: 'https://example.com/a2' });
    await b.execute('browse', { action: 'navigate', url: 'https://example.com/b' });
    expect(a.launch).toHaveBeenCalledTimes(1);
    expect(a.page.url()).toBe('https://example.com/a2');
    expect(b.page.url()).toBe('https://example.com/b');
    await expect(a.execute('browse', { action: 'navigate', url: 'file:///etc/passwd' })).rejects.toThrow('HTTP(S)');
  });

  it('rejects unauthenticated requests before reading their body', async () => {
    const a = service('auth');
    const request = { method: 'POST', headers: {}, on: vi.fn() };
    const response = { writeHead: vi.fn(), end: vi.fn() };
    await a.handler(request, response);
    expect(response.writeHead).toHaveBeenCalledWith(403);
    expect(request.on).not.toHaveBeenCalled();
  });
});
