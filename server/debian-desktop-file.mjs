import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

export async function detectDesktopFile(backend, env = process.env, home = homedir()) {
  const names = backend === 'gigacowork' ? /^(?:giga[- ]?cowork|гига[- ]?коворк)$/i : /^(?:multi[- ]?tool|мультитул)$/i;
  const dataHome = isAbsolute(env.XDG_DATA_HOME || '') ? env.XDG_DATA_HOME : join(home, '.local', 'share');
  const dataDirs = (env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(isAbsolute);
  const seen = new Set();

  for (const root of new Set([dataHome, ...dataDirs])) {
    const dir = join(root, 'applications');
    const files = await readdir(dir).catch(error => {
      if (error.code === 'ENOENT' || error.code === 'EACCES') return [];
      throw error;
    });
    for (const file of files.filter(name => name.endsWith('.desktop')).sort()) {
      if (seen.has(file)) continue;
      const path = join(dir, file);
      const contents = await readFile(path, 'utf8').catch(() => '');
      const header = contents.split(/(?=^\[)/m).find(section => /^\[Desktop Entry\]\s*$/m.test(section));
      if (!header) continue;
      seen.add(file);
      if (/^Hidden=true\s*$/im.test(header) || !/^Type=Application\s*$/im.test(header)) continue;
      const labels = [...header.matchAll(/^Name(?:\[ru(?:_RU)?\])?=(.+)$/gim)].map(match => match[1].trim());
      if (labels.some(label => names.test(label))) return path;
    }
  }
}
