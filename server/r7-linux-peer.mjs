import { lstat, readdir, readFile, readlink } from 'node:fs/promises';
import { posix } from 'node:path';

export const r7Root = '/opt/r7-office/desktopeditors';
export const r7Executable = r7Root + '/DesktopEditors';

// Linux presents IPv4 addresses in little-endian order in /proc/net/tcp.
const loopbacks = new Set(['0100007F', '0000000000000000FFFF00000100007F']);
export function loopbackInode(tables, clientPort, serverPort, uid) {
  for (const line of tables.split('\n')) {
    const fields = line.trim().split(/\s+/);
    if (fields[3] !== '01' || Number(fields[7]) !== uid || !/^[1-9]\d*$/.test(fields[9] ?? '')) continue;
    const [local, localPort] = fields[1].split(':');
    const [remote, remotePort] = fields[2].split(':');
    if (loopbacks.has(local) && loopbacks.has(remote) &&
      parseInt(localPort, 16) === clientPort && parseInt(remotePort, 16) === serverPort) return fields[9];
  }
}

async function trustedExecutable(path, fs) {
  if (!path.startsWith(r7Root + '/') || posix.normalize(path) !== path ||
    !/^(DesktopEditors|editors|editors_helper)$/.test(posix.basename(path))) return false;
  let entry = await fs.lstat(path);
  if (!entry.isFile() || entry.uid !== 0 || (entry.mode & 0o022) !== 0 || (entry.mode & 0o111) === 0) return false;
  for (let directory = posix.dirname(path); directory !== '/'; directory = posix.dirname(directory)) {
    entry = await fs.lstat(directory);
    if (!entry.isDirectory() || entry.uid !== 0 || (entry.mode & 0o022) !== 0) return false;
  }
  return true;
}

export async function verifyLinuxR7Peer(socket, uid, fs = { lstat, readdir, readFile, readlink }) {
  if (!Number.isInteger(uid) || uid <= 0 || socket.localAddress !== '127.0.0.1' ||
    socket.remoteAddress !== '127.0.0.1' || ![socket.remotePort, socket.localPort].every(Number.isInteger)) return false;
  async function inode() {
    const tables = await Promise.all(['/proc/net/tcp', '/proc/net/tcp6'].map(path => fs.readFile(path, 'utf8').catch(() => '')));
    return loopbackInode(tables.join('\n'), socket.remotePort, socket.localPort, uid);
  }
  try {
    const expected = await inode();
    if (!expected) return false;
    const processes = await fs.readdir('/proc');
    for (const pid of processes.filter(entry => /^[1-9]\d*$/.test(entry))) {
      const process = '/proc/' + pid;
      try {
        if ((await fs.lstat(process)).uid !== uid) continue;
        const executable = await fs.readlink(process + '/exe');
        if (!await trustedExecutable(executable, fs)) continue;
        for (const fd of await fs.readdir(process + '/fd')) {
          const path = process + '/fd/' + fd;
          if (await fs.readlink(path).catch(() => '') !== 'socket:[' + expected + ']') continue;
          return !socket.destroyed && await inode() === expected &&
            await fs.readlink(process + '/exe') === executable &&
            await fs.readlink(path) === 'socket:[' + expected + ']';
        }
      } catch { /* Exiting or inaccessible processes cannot be authenticated. */ }
    }
  } catch { /* Missing procfs or unreadable socket ownership fails closed. */ }
  return false;
}
