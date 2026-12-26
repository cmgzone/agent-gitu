/**
 * Assembles a combined portable Windows bundle (`dist-windows/Pikpam/`) containing:
 *   - `pikpam.exe` (native Rust desktop app)
 *   - `local-server/` (bundled Node runtime + esbuild-bundled Agent Gitu server)
 *
 * When launched, `pikpam.exe` automatically discovers `<exe_dir>/local-server`
 * and switches between Local and Cloud instantly with zero download wait.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const exePath = path.join(root, 'apps', 'windows-native', 'target', 'release', 'pikpam.exe');
const stagedServer = path.join(root, '.release', `agent-gitu-${version}-win32-x64`);
const outDir = path.join(root, 'dist-windows', 'Pikpam');

if (!existsSync(exePath)) {
  throw new Error(
    `Native Windows executable not found at ${exePath}. Build it first with: cargo build --release --manifest-path apps/windows-native/Cargo.toml`,
  );
}
if (!existsSync(path.join(stagedServer, 'app', 'dist', 'bundle', 'cli.js'))) {
  throw new Error(
    `Staged local server not found at ${stagedServer}. Run npm run package:cli first.`,
  );
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
cpSync(exePath, path.join(outDir, 'pikpam.exe'));
cpSync(stagedServer, path.join(outDir, 'local-server'), { recursive: true });

console.log(`Combined Pikpam Windows bundle ready at ${outDir}`);
