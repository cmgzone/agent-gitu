/* Runs only inside the private Linux container. No host mounts or public ports. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const execFileAsync = require('node:util').promisify(execFile);
const { chromium } = require('playwright');
const secret = require('node:crypto').randomBytes(32).toString('hex');
fs.writeFileSync('/tmp/gitu-computer-key', secret, { mode: 0o600 });
const jobs = new Map();
const processes = new Map();
const cancelled = new Set();
let browser;
const browserAuth = require('./browser-auth.cjs').createBrowserAuth(browserPage);
let browserQueue = Promise.resolve();
let screenQueue = Promise.resolve();
const shareRoots = ['/workspace', ...['Downloads', 'Desktop', 'Documents', 'Pictures', 'Music', 'Videos'].map((folder) => '/home/agent/' + folder)];

async function configureDesktop() {
  if (!process.env.DISPLAY) return;
  for (const folder of shareRoots.slice(1)) fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const property = (channel, name, type, value) => execFileAsync('xfconf-query', ['-c', channel, '-p', name, '-s', value], { timeout: 5000 })
    .catch(() => execFileAsync('xfconf-query', ['-c', channel, '-p', name, '-n', '-t', type, '-s', value], { timeout: 5000 }));
  // Refresh these settings in cached desktops as well as newly built images.
  // Poll the virtual framebuffer reliably instead of relying on DAMAGE hints.
  // Input and redraws never wait for idle naps or batches of ten events.
  await Promise.all([
    execFileAsync('x11vnc', ['-R', 'noxdamage,input_skip:1,input_eagerly,wait:10,defer:0,setdefer:-2,nonap,sb:0,nowait_bog'], { timeout: 5000 }),
    property('xfwm4', '/general/use_compositing', 'bool', 'false'),
    property('xfwm4', '/general/theme', 'string', 'Arc-Dark'),
    property('xsettings', '/Net/ThemeName', 'string', 'Arc-Dark'),
    property('xsettings', '/Net/IconThemeName', 'string', 'Papirus-Dark'),
    property('xsettings', '/Gtk/FontName', 'string', 'Inter 10'),
    property('xfce4-panel', '/panels/panel-1/size', 'uint', '32'),
    property('xfce4-panel', '/panels/panel-2/size', 'uint', '48'),
  ]);
  // XFCE's image loader can omit SVG support in minimal containers. Render the
  // bundled vector once per wallpaper revision and use a native PNG backdrop.
  const wallpaperSvg = fs.readFileSync('/computer/gitu-wallpaper.svg', 'utf8');
  const wallpaperHash = require('node:crypto').createHash('sha256').update(wallpaperSvg).digest('hex').slice(0, 12);
  const wallpaper = `/tmp/gitu-wallpaper-${wallpaperHash}.png`;
  if (!fs.existsSync(wallpaper)) {
    const renderer = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    try {
      const page = await renderer.newPage({ viewport: { width: 2560, height: 1600 } });
      await page.setContent(wallpaperSvg);
      await page.addStyleTag({ content: 'html,body{margin:0}svg{display:block}' });
      await page.screenshot({ path: wallpaper });
    } finally { await renderer.close(); }
  }
  const properties = (await execFileAsync('xfconf-query', ['-c', 'xfce4-desktop', '-l'], { timeout: 5000 })).stdout.split('\n').filter((name) => /\/backdrop\/.*\/last-image$/.test(name));
  if (!properties.length) properties.push('/backdrop/screen0/monitorscreen/workspace0/last-image');
  await Promise.all(properties.flatMap((name) => [
    property('xfce4-desktop', name, 'string', wallpaper),
    property('xfce4-desktop', name.replace(/last-image$/, 'image-style'), 'int', '5'),
  ]));
}

async function desktopInput(p) {
  if (!process.env.DISPLAY) throw new Error('This computer has no desktop display.');
  const coordinate = (value, limit) => {
    if (!Number.isInteger(value) || value < 0 || value >= limit) throw new Error('Desktop coordinates are outside the screen.');
    return String(value);
  };
  const position = () => ['mousemove', '--sync', coordinate(p.x, 1280), coordinate(p.y, 800)];
  let args;
  switch (p.action) {
    case 'launch': {
      if (p.app === 'browser' && p.requireGoogleChrome === true && !fs.existsSync('/usr/bin/google-chrome-stable')) throw new Error('Google Chrome profile sign-in needs an AMD64 computer server with Google Chrome installed. Chromium on ARM64 cannot provide Chrome account sync.');
      const apps = { browser: ['node', '/computer/open-browser.cjs'], agent_browser: ['node', '/computer/open-agent-browser.cjs'], files: ['thunar', '/workspace'], terminal: ['xfce4-terminal', '--working-directory=/workspace'] };
      const app = Object.hasOwn(apps, p.app) ? apps[p.app] : undefined;
      if (!app) throw new Error('Unknown desktop app.');
      await new Promise((resolve, reject) => {
        const child = spawn(app[0], app.slice(1), { stdio: 'ignore' });
        child.once('error', reject);
        child.once('spawn', () => { child.unref(); resolve(); });
      });
      return { ok: true, output: 'Desktop app opened.' };
    }
    case 'click':
    case 'double_click': {
      const button = p.button ?? 1;
      if (![1, 2, 3].includes(button)) throw new Error('Invalid mouse button.');
      args = [...position(), 'click', '--clearmodifiers', '--repeat', p.action === 'double_click' ? '2' : '1', '--delay', '120', String(button)];
      break;
    }
    case 'drag':
      args = [...position(), 'mousedown', '1', 'sleep', '0.05', 'mousemove', '--sync', coordinate(p.endX, 1280), coordinate(p.endY, 800), 'sleep', '0.05', 'mouseup', '1'];
      break;
    case 'scroll':
      if (!Number.isInteger(p.delta) || p.delta === 0 || Math.abs(p.delta) > 10) throw new Error('Invalid scroll amount.');
      args = [...position(), 'click', '--repeat', String(Math.abs(p.delta)), '--delay', '20', p.delta > 0 ? '5' : '4'];
      break;
    case 'key':
      if (typeof p.key !== 'string' || !/^(?:(?:ctrl|alt|shift|super)\+){0,4}(?:[a-zA-Z0-9]|F(?:[1-9]|1[0-2])|Return|BackSpace|Tab|Escape|Delete|Insert|Home|End|Page_Up|Page_Down|Left|Right|Up|Down|space)$/.test(p.key)) throw new Error('Invalid desktop key.');
      args = ['key', '--clearmodifiers', p.key];
      break;
    case 'type':
      if (typeof p.text !== 'string' || !p.text || p.text.length > 2000 || p.text.includes('\0')) throw new Error('Text must contain 1–2000 characters.');
      args = ['type', '--clearmodifiers', '--delay', '0', '--', p.text];
      break;
    default:
      throw new Error('Unknown desktop input action.');
  }
  try { await execFileAsync('xdotool', args, { timeout: 10000 }); }
  finally {
    if (p.action === 'drag') await execFileAsync('xdotool', ['mouseup', '1'], { timeout: 2000 }).catch(() => {});
  }
  return { ok: true, output: 'Desktop input delivered.' };
}

async function desktopScreenshot(format = 'png') {
  if (!process.env.DISPLAY) throw new Error('This computer has no desktop display. Stop and start it to upgrade the private desktop.');
  const file = format === 'jpeg' ? '/tmp/gitu-desktop.jpg' : '/tmp/gitu-desktop.png';
  await execFileAsync('scrot', format === 'jpeg' ? ['--overwrite', '--quality', '55', file] : ['--overwrite', file], { timeout: 10000 });
  const image = fs.readFileSync(file);
  if (image.length > 5_000_000) throw new Error('Desktop screenshot exceeds 5 MB.');
  return { ok: true, output: image.toString('base64') };
}

function safePath(value = '.', roots = ['/workspace']) {
  const resolved = path.resolve('/workspace', String(value));
  const within = (p) => roots.some((root) => p === root || p.startsWith(root + '/'));
  if (!within(resolved)) throw new Error('Path must stay inside /workspace or an allowed desktop file folder.');
  let ancestor = resolved;
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  if (!within(fs.realpathSync(ancestor))) throw new Error('Symlink leaves /workspace or the allowed desktop file folders.');
  return resolved;
}
function smallFile(file) {
  if (fs.statSync(file).size > 2_000_000) throw new Error('File exceeds 2 MB limit.');
  return fs.readFileSync(file);
}
function killGroup(child) {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {}
}
async function command(id, params) {
  if (typeof params.command !== 'string' || !params.command.trim()) throw new Error('command is required');
  const timeoutMs = Number(params.timeoutMs ?? 0);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0) throw new Error('timeoutMs must be a nonnegative integer; 0 means no deadline.');
  const background = params.background === true;
  if (background && [...processes.values()].filter((p) => p.running).length >= 8) throw new Error('Stop an existing background process before starting another (limit: 8).');
  return new Promise((resolve) => {
    const child = spawn('/bin/sh', ['-c', params.command], { cwd: '/workspace', detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    jobs.set(id, () => killGroup(child));
    let output = '';
    let timedOut = false;
    const record = { id, running: true, output: '', exitCode: null };
    if (background) {
      processes.set(id, record);
      for (const [key, process] of processes) if (!process.running && processes.size > 100) processes.delete(key);
      child.on('spawn', () => resolve({ ok: true, output: `Background process started: ${id}. Use computer_process to read output or stop it.` }));
    }
    let timer;
    let remaining = timeoutMs;
    const nextDeadline = () => {
      const slice = Math.min(remaining, 2147483647);
      timer = setTimeout(() => {
        remaining -= slice;
        if (remaining > 0) nextDeadline();
        else { timedOut = true; killGroup(child); }
      }, slice);
    };
    if (!background && timeoutMs) nextDeadline();
    const collect = (d) => {
      output = (output + d.toString()).slice(-16000);
      record.output = output;
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', (e) => collect(e.message));
    child.on('close', (code) => {
      clearTimeout(timer);
      killGroup(child); // Do not leave background processes after the tool completes.
      jobs.delete(id);
      record.running = false;
      record.exitCode = code;
      resolve({ ok: code === 0 && !timedOut, exitCode: code ?? 1, output: output + (timedOut ? '\nCommand timed out; process group terminated.' : '') || '(no output)' });
    });
  });
}
async function browserPage(id) {
  if (cancelled.has(id)) throw new Error('Browser operation cancelled.');
  if (!browser) {
    const context = await chromium.launchPersistentContext('/home/agent/browser', { ...(fs.existsSync('/usr/bin/google-chrome-stable') ? { channel: 'chrome' } : {}), headless: !process.env.DISPLAY, viewport: { width: 1280, height: 720 }, args: ['--no-sandbox', '--start-maximized', '--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist'] });
    browser = context;
    context.on('close', () => { if (browser === context) browser = undefined; });
  }
  if (cancelled.has(id)) {
    await browser.close();
    browser = undefined;
    throw new Error('Browser operation cancelled.');
  }
  const page = browser.pages()[0] || (await browser.newPage());
  page.setDefaultTimeout(15000);
  return page;
}
async function browse(id, p) {
  const page = await browserPage(id);
  jobs.set(id, () => {
    void browser?.close().catch(() => {});
    browser = undefined;
  });
  let image;
  try {
    switch (p.action) {
      case 'navigate': {
        const url = new URL(p.url);
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only HTTP(S) navigation is supported.');
        await page.bringToFront().catch(() => {});
        await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30000 });
        break;
      }
      case 'click':
        if (p.selector) await page.locator(p.selector).click();
        else await page.mouse.click(Number(p.x), Number(p.y));
        break;
      case 'type':
        await page.keyboard.insertText(String(p.text ?? ''));
        break;
      case 'fill':
        await page.locator(p.selector).fill(String(p.text ?? ''));
        break;
      case 'select':
        await page.locator(p.selector).selectOption(String(p.value ?? ''));
        break;
      case 'wait':
        await page.waitForTimeout(Math.min(10000, Math.max(0, Number(p.ms) || 1000)));
        break;
      case 'press':
        await page.keyboard.press(String(p.key));
        break;
      case 'scroll':
        await page.mouse.wheel(Number(p.deltaX) || 0, Number(p.deltaY) || 600);
        break;
      case 'back':
        await page.goBack();
        break;
      case 'forward':
        await page.goForward();
        break;
      case 'reload':
        await page.reload();
        break;
      case 'screenshot':
        image = 'data:image/png;base64,' + (await page.screenshot({ path: safePath(p.path || 'screenshot.png') })).toString('base64');
        break;
      case 'evidence':
      case 'state':
        break;
      default:
        throw new Error('Unknown browser action. Use navigate, evidence, state, screenshot, click, fill, select, wait, type, press, scroll, back, forward, reload.');
    }
    return {
      ok: true,
      image,
      output: browserAuth.redact(JSON.stringify({
        url: page.url(),
        title: await page.title(),
        text: (await page.locator('body').innerText()).slice(0, 12000),
        controls: page.locator('body').ariaSnapshot ? (await page.locator('body').ariaSnapshot()).slice(0, 8000) : undefined,
        screenshot: p.action === 'screenshot' ? p.path || 'screenshot.png' : undefined,
      })),
    };
  } finally {
    jobs.delete(id);
  }
}
async function vaultBrowserFill(id, p) {
  const entries = Array.isArray(p.entries) ? p.entries : [];
  if (!entries.length) throw new Error('No vault fields provided.');
  const page = await browserPage(id);
  jobs.set(id, () => {
    void browser?.close().catch(() => {});
    browser = undefined;
  });
  try {
    const rawUrl = page.url();
    let parsed;
    try { parsed = new URL(rawUrl); } catch { throw new Error('Open an HTTPS website before filling vault data.'); }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Open an HTTPS website before filling vault data.');
    if (parsed.username || parsed.password) throw new Error('Refused to fill on a URL containing embedded credentials.');
    const hasSecret = entries.some(e => e && e.secret);
    if (hasSecret && p.blockInsecureHttp !== false && parsed.protocol === 'http:') {
      const h = parsed.hostname.toLowerCase();
      if (h !== 'localhost' && h !== '127.0.0.1' && h !== '::1' && h !== '[::1]') {
        throw new Error(`Refused to paste secrets on insecure http://${parsed.host}. Navigate to https:// first.`);
      }
    }
    if (p.enforceSiteMatch === true && Array.isArray(p.allowedSites) && p.allowedSites.length > 0) {
      const targetHost = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const ok = p.allowedSites.some(site => {
        const clean = String(site || '').trim().toLowerCase().replace(/^www\./, '');
        return clean && (targetHost === clean || targetHost.endsWith('.' + clean));
      });
      if (!ok) throw new Error(`Vault item "${String(p.itemLabel || 'item')}" is restricted to: ${p.allowedSites.join(', ')}.`);
    }
    for (const e of entries) {
      if (e && e.secret && typeof e.value === 'string') browserAuth.addSecret(e.value);
    }
    const filled = [];
    for (const e of entries) {
      const val = typeof e.value === 'string' ? e.value : '';
      if (!val) continue;
      if (e.selector && e.mode !== 'type') {
        const loc = page.locator(String(e.selector)).first();
        if (e.secret) {
          await loc.evaluate(el => {
            if (el && el.tagName === 'INPUT' && el.type !== 'password') {
              el.style.setProperty('-webkit-text-security', 'disc', 'important');
            }
          }).catch(() => {});
        }
        await loc.fill(val);
      } else {
        await page.keyboard.insertText(val);
      }
      filled.push(`${String(e.label || e.field || 'field')}${e.secret ? ' [secret]' : ''}`);
    }
    if (p.submitSelector) {
      await page.locator(String(p.submitSelector)).first().click();
    }
    return {
      ok: true,
      output: browserAuth.redact(`Filled ${filled.length} vault field(s) from "${String(p.itemLabel || 'Vault item')}" (${filled.join(', ')}) on ${parsed.origin} without exposing secret values.${p.submitSelector ? ' Clicked submit.' : ''}`),
    };
  } finally {
    jobs.delete(id);
  }
}
async function vaultDesktopType(p) {
  const entries = Array.isArray(p.entries) ? p.entries : [];
  if (!entries.length) throw new Error('No vault fields provided.');
  for (const e of entries) {
    if (e && e.secret && typeof e.value === 'string') browserAuth.addSecret(e.value);
  }
  const typed = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const val = typeof e.value === 'string' ? e.value : '';
    if (!val) continue;
    await desktopInput({ action: 'type', text: val });
    typed.push(`${String(e.label || e.field || 'field')}${e.secret ? ' [secret]' : ''}`);
    if (i < entries.length - 1 && p.tabBetween !== false) {
      await desktopInput({ action: 'key', key: 'Tab' });
    }
  }
  return {
    ok: true,
    output: browserAuth.redact(`Typed ${typed.length} vault field(s) from "${String(p.itemLabel || 'Vault item')}" (${typed.join(', ')}) into the active desktop window without exposing secret values.`),
  };
}
async function execute({ id, tool, params: p = {} }) {
  if (tool === 'browser_auth_prepare' || tool === 'browser_auth_submit') {
    const next = browserQueue.then(async () => {
      if (cancelled.has(id)) return { ok: false, output: 'Browser action cancelled.' };
      jobs.set(id, () => { void browser?.close().catch(() => {}); browser = undefined; });
      try { return await browserAuth.execute(id, p, tool === 'browser_auth_submit'); } finally { jobs.delete(id); }
    });
    browserQueue = next.catch(() => {}); return next;
  }
  if (tool === 'vault_browser_fill') {
    const next = browserQueue.then(async () => {
      if (cancelled.has(id)) return { ok: false, output: 'Browser action cancelled.' };
      return await vaultBrowserFill(id, p);
    });
    browserQueue = next.catch(() => {}); return next;
  }
  if (tool === 'vault_desktop_type') {
    const next = screenQueue.then(() => {
      if (cancelled.has(id)) throw new Error('Computer operation cancelled.');
      return vaultDesktopType(p);
    });
    screenQueue = next.catch(() => {}); return next;
  }
  if (tool === 'desktop_screenshot' || tool === 'desktop_input') {
    const next = screenQueue.then(() => {
      if (cancelled.has(id)) throw new Error('Computer operation cancelled.');
      return tool === 'desktop_screenshot' ? desktopScreenshot(p.format) : desktopInput(p);
    });
    screenQueue = next.catch(() => {});
    return next;
  }
  if (cancelled.has(id)) throw new Error('Computer operation cancelled.');
  const file = () => safePath(p.path);
  if(process.env.GITU_DISK_LIMIT_MB&&['run_command','write_file','import_file','file_transfer_write','browse'].includes(tool)){
    const usage=await execFileAsync('du',['-sm','/workspace','/home/agent'],{timeout:30000});const used=usage.stdout.trim().split('\n').reduce((sum,line)=>sum+Number(line.split(/\s+/)[0]),0);
    if(used>=Number(process.env.GITU_DISK_LIMIT_MB))throw new Error('Private computer disk allowance reached. Ask the owner to free space or raise its allowance.');
  }
  switch (tool) {
    case 'run_command':
      return command(id, p);
    case 'computer_process': {
      const record = processes.get(String(p.id ?? ''));
      if (!record) throw new Error('Unknown background process id.');
      if (p.action === 'stop') jobs.get(record.id)?.();
      else if (p.action !== 'status') throw new Error('action must be status or stop.');
      return { ok: true, output: JSON.stringify(record) };
    }
    case 'browse': {
      const next = browserQueue.then(() => browse(id, p));
      browserQueue = next.catch(() => {});
      return next;
    }
    case 'read_file':
      return { ok: true, output: smallFile(file()).toString('utf8').slice(0, 16000) };
    case 'list_files':
      return {
        ok: true,
        output: fs
          .readdirSync(safePath(p.path, shareRoots), { withFileTypes: true })
          .slice(0, 400)
          .map((e) => e.name + (e.isDirectory() ? '/' : ''))
          .join('\n'),
      };
    case 'write_file':
    case 'import_file': {
      const target = file();
      const content = tool === 'import_file' ? Buffer.from(p.data, 'base64') : String(p.content ?? '');
      const limit = tool === 'import_file' ? 20_000_000 : 2_000_000;
      if (Buffer.byteLength(content) > limit) throw new Error('File exceeds ' + limit / 1_000_000 + ' MB limit.');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
      return { ok: true, output: `Wrote ${p.path}` };
    }
    case 'export_file': {
      const target = safePath(p.path, shareRoots);
      const info = fs.statSync(target);
      if (!info.isFile()) throw new Error('Only regular files can be attached to chat.');
      if (info.size > 20_000_000) throw new Error('Chat attachments cannot exceed 20 MB.');
      return { ok: true, output: fs.readFileSync(target).toString('base64') };
    }
    case 'file_transfer_info': {
      const target=safePath(p.path,shareRoots),info=fs.statSync(target);
      if(!info.isFile())throw new Error('Only regular files can be transferred.');
      return {ok:true,output:JSON.stringify({size:info.size,mtime:info.mtimeMs})};
    }
    case 'file_transfer_checksum': {
      const hash=require('node:crypto').createHash('sha256');for await(const chunk of fs.createReadStream(safePath(p.path,shareRoots)))hash.update(chunk);return{ok:true,output:hash.digest('hex')};
    }
    case 'file_transfer_read': {
      const target=safePath(p.path,shareRoots),offset=Number(p.offset),length=Math.min(5*1024*1024,Number(p.length));
      if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(length)||length<1)throw new Error('Invalid transfer range.');
      const fd=fs.openSync(target,'r');try{const buffer=Buffer.alloc(length),count=fs.readSync(fd,buffer,0,length,offset);return {ok:true,output:buffer.subarray(0,count).toString('base64')};}finally{fs.closeSync(fd);}
    }
    case 'file_transfer_write': {
      const target=file(),offset=Number(p.offset),bytes=Buffer.from(String(p.data||''),'base64');
      if(!Number.isSafeInteger(offset)||offset<0||bytes.length>5*1024*1024)throw new Error('Invalid transfer chunk.');
      fs.mkdirSync(path.dirname(target),{recursive:true});const fd=fs.openSync(target,offset===0?'w':'r+');try{fs.writeSync(fd,bytes,0,bytes.length,offset);}finally{fs.closeSync(fd);}return {ok:true,output:String(offset+bytes.length)};
    }
    case 'file_transfer_finish': {
      const target=file(),destination=safePath(String(p.destination||''));
      if(fs.statSync(target).size!==Number(p.size))throw new Error('Transfer is incomplete.');
      if(p.checksum){const hash=require('node:crypto').createHash('sha256');for await(const chunk of fs.createReadStream(target))hash.update(chunk);if(hash.digest('hex')!==p.checksum)throw new Error('Transfer checksum mismatch.');}
      fs.renameSync(target,destination);return {ok:true,output:'File transfer complete.'};
    }
    case 'apply_edit': {
      const text = smallFile(file()).toString('utf8');
      if (typeof p.oldString !== 'string' || !p.oldString || typeof p.newString !== 'string') throw new Error('oldString and newString are required.');
      if (text.split(p.oldString).length !== 2) throw new Error('oldString must match exactly once.');
      fs.writeFileSync(
        file(),
        text.replace(p.oldString, () => p.newString),
      );
      return { ok: true, output: `Edited ${p.path}` };
    }
    case 'search_files': {
      // Search runs inside the container with a hard timeout and bounded output.
      const needle = String(p.pattern ?? '');
      if (!needle) throw new Error('pattern is required');
      const quote = (s) => "'" + s.replace(/'/g, "'\\''") + "'";
      return command(id, { command: `grep -rnI -E --exclude-dir=node_modules --exclude-dir=.git -- ${quote(needle)} ${quote(file())}`, timeoutMs: 10000 });
    }
    default:
      throw new Error(`Unknown computer tool: ${tool}`);
  }
}
http
  .createServer(async (req, res) => {
    // Webpages in the private browser cannot invoke computer tools through CSRF.
    if(req.url==='/file-chunks'&&['GET','PATCH'].includes(req.method)&&req.headers['x-gitu-key']===secret){
      try{
        const target=safePath(decodeURIComponent(String(req.headers['x-file-path']||'')),req.method==='GET'?shareRoots:undefined),offset=Number(req.headers['upload-offset']),length=Number(req.headers['x-chunk-length']);
        if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(length)||length<0||length>5*1024*1024)throw new Error('Invalid file chunk.');
        if(req.method==='GET'){
          const stat=fs.statSync(target);if(!stat.isFile()||offset+length>stat.size)throw new Error('Invalid file range.');
          res.writeHead(200,{'content-type':'application/octet-stream','content-length':length});if(!length)res.end();else fs.createReadStream(target,{start:offset,end:offset+length-1}).on('error',()=>res.destroy()).pipe(res);
        }else{
          if(process.env.GITU_DISK_LIMIT_MB){const used=Number((await execFileAsync('du',['-sm','/workspace','/home/agent'],{timeout:10000})).stdout.split('\n').reduce((sum,line)=>sum+(Number(line.split(/\s+/)[0])||0),0));if(used+length/1048576>Number(process.env.GITU_DISK_LIMIT_MB))throw new Error('Private computer disk limit reached.');}
          const chunks=[];let count=0;for await(const chunk of req){count+=chunk.length;if(count>length)throw new Error('File chunk too large.');chunks.push(chunk);}if(count!==length)throw new Error('File chunk incomplete.');
          fs.mkdirSync(path.dirname(target),{recursive:true});if(offset&&(!fs.existsSync(target)||fs.statSync(target).size!==offset))throw new Error('File offset changed.');
          const fd=fs.openSync(target,offset?'r+':'w');try{const bytes=Buffer.concat(chunks,count);let written=0;while(written<count)written+=fs.writeSync(fd,bytes,written,count-written,offset+written);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}res.writeHead(200,{'content-type':'application/octet-stream'});res.end();
        }
      }catch{if(!res.headersSent){res.writeHead(400);res.end('Private computer file chunk failed.');}else res.destroy();}return;
    }
    if (req.method !== 'POST' || req.headers['x-gitu-key'] !== secret) {
      res.writeHead(403);
      res.end('{}');
      return;
    }
    let body = '';
    req.on('data', (data) => {
      body += data;
      if (body.length > 28_000_000) req.destroy();
    });
    req.on('end', async () => {
      res.setHeader('content-type', 'application/json');
      try {
        if (req.url === '/cancel') {
          cancelled.add(body);
          if (cancelled.size > 1000) cancelled.delete(cancelled.values().next().value);
          jobs.get(body)?.();
          res.end('{}');
          return;
        }
        res.end(JSON.stringify(await execute(JSON.parse(body))));
      } catch (e) {
        res.end(JSON.stringify({ ok: false, output: browserAuth.redact(e.message) }));
      }
    });
  })
  .listen(8765, '127.0.0.1', () => { configureDesktop().catch((error) => console.error('Desktop input tuning failed:', error.message)); });
