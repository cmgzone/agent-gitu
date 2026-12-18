const path = require('node:path');
const fs = require('node:fs/promises');

function registerProjectFolder(webContents, appOriginOrPredicate, openPath, pickProjectFolder) {
  const isTrusted = typeof appOriginOrPredicate === 'function'
    ? appOriginOrPredicate
    : (origin) => Boolean(appOriginOrPredicate) && origin === appOriginOrPredicate;
  webContents.ipc.handle('gitu:open-project-folder', async (event, value) => {
    if (webContents.isDestroyed() || event.senderFrame !== webContents.mainFrame) return { ok: false, error: 'Open folders from the main app window.' };
    try {
      if (!isTrusted(new URL(event.senderFrame.url).origin) || typeof value !== 'string' || value.length > 32768 || value.includes('\0') || !path.isAbsolute(value)) {
        return { ok: false, error: 'Choose a valid project folder.' };
      }
      const resolved = await fs.realpath(value);
      if (!(await fs.stat(resolved)).isDirectory()) return { ok: false, error: 'Choose a folder.' };
      const error = await openPath(resolved);
      return error ? { ok: false, error: 'The system could not open this folder.' } : { ok: true };
    } catch { return { ok: false, error: 'This folder is unavailable. Check its location and access.' }; }
  });
  if (typeof pickProjectFolder === 'function') {
    webContents.ipc.handle('gitu:pick-project-folder', async (event) => {
      if (webContents.isDestroyed() || event.senderFrame !== webContents.mainFrame) return { ok: false, error: 'Choose folders from the main app window.' };
      try {
        if (!isTrusted(new URL(event.senderFrame.url).origin)) {
          return { ok: false, error: 'Native folder picker is unavailable here.' };
        }
        const picked = await pickProjectFolder();
        if (!picked) return { ok: false, cancelled: true };
        const resolved = await fs.realpath(picked);
        if (!(await fs.stat(resolved)).isDirectory()) return { ok: false, error: 'Choose a folder.' };
        return { ok: true, path: resolved };
      } catch {
        return { ok: false, error: 'Could not open that folder.' };
      }
    });
  }
}

module.exports = { registerProjectFolder };
