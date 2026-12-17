import { execFileSync, spawnSync } from 'node:child_process';
import { accessSync, closeSync, constants, existsSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

export function candidates(platform = process.platform, env = process.env, home = homedir()) {
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    return [join(local, 'Programs'), local, env.ProgramFiles, env['ProgramFiles(x86)']]
      .filter(Boolean).map(base => join(base, 'orca', 'resources', 'app.asar'));
  }
  if (platform === 'darwin') {
    return ['/Applications', join(home, 'Applications')].map(base => join(base, 'Orca.app', 'Contents', 'Resources', 'app.asar'));
  }
  if (platform !== 'linux') throw new Error(`Unsupported platform: ${platform}`);
  return [join(home, '.local', 'share'), join(home, '.local', 'opt'), '/opt', '/usr/lib', '/usr/share', '/usr/local/lib']
    .flatMap(base => ['Orca', 'orca'].map(name => join(base, name, 'resources', 'app.asar')));
}

export function defaultAsarPath(target = process.env.ORCA_APP_ASAR) {
  if (target) return resolve(target);
  const paths = candidates();
  return paths.find(p => existsSync(p)) || paths[0];
}

export function orcaRunning() {
  const windows = process.platform === 'win32';
  const output = execFileSync(windows ? 'tasklist.exe' : 'ps', windows
    ? ['/FI', 'IMAGENAME eq Orca.exe', '/FO', 'CSV', '/NH'] : ['-ax', '-o', 'comm='],
    { encoding: 'utf8', windowsHide: true, timeout: 10000, maxBuffer: 8 * 1024 * 1024 });
  return windows ? /^"Orca\.exe",/im.test(output) : /(?:^|\/)orca(?: Helper(?: \([^)]+\))?)?$/im.test(output);
}

// Electron's Integrity resource contains a JSON path and digest. Keep the overlap for split matches.
function hasAsarDigest(exe) {
  const fd = openSync(exe, 'r');
  try {
    const chunk = Buffer.allocUnsafe(1024 * 1024);
    let tail = '';
    let length;
    while ((length = readSync(fd, chunk))) {
      const text = tail + chunk.toString('latin1', 0, length);
      if (/"file"\s*:\s*"resources[\\/]+app\.asar"/i.test(text)) return true;
      tail = text.slice(-128);
    }
    return false;
  } finally { closeSync(fd); }
}

export function checkNativeTarget(path) {
  if (!existsSync(path)) throw new Error(`Orca archive missing: ${path}. Use --target <app.asar> or ORCA_APP_ASAR.`);
  if (basename(path) !== 'app.asar' || !lstatSync(path).isFile()) throw new Error('Expected a regular app.asar file.');
  const real = realpathSync(path);
  const root = dirname(dirname(real));
  if (/[/\\](?:WindowsApps|\.mount_[^/\\]*|snap|flatpak)[/\\]/i.test(real)) throw new Error('Managed or mounted package unsupported. Use a writable native installation.');
  if (basename(root) === 'Contents') {
    if (process.platform !== 'darwin' || existsSync(join(root, '_CodeSignature'))) throw new Error('Cannot modify signed or non-native macOS bundles.');
    const result = spawnSync('/usr/bin/codesign', ['-dv', dirname(root)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } });
    if (result.status !== 1 || !result.stderr.includes('not signed at all')) throw new Error('An unsigned macOS bundle is required.');
    const plist = execFileSync('/usr/bin/plutil', ['-p', join(root, 'Info.plist')], { encoding: 'utf8' });
    if (plist.includes('ElectronAsarIntegrity')) throw new Error('Cannot modify an integrity-protected macOS bundle.');
  }
  const exe = join(root, 'Orca.exe');
  if (process.platform === 'win32' && existsSync(exe) && hasAsarDigest(exe)) throw new Error('Cannot modify an integrity-protected Windows package.');
  accessSync(real, constants.R_OK | constants.W_OK);
  accessSync(dirname(real), constants.W_OK);
  if (orcaRunning()) throw new Error('Quit Orca completely (including the tray) before continuing.');
}
