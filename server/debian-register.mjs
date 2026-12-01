import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import jsonc from 'jsonc-parser';

export async function registerHost(file, entry, remove = false) {
  const url = pathToFileURL(entry).href;
  const original = await readConfig(file);
  if (original === null && remove) return false;
  const source = original ?? '{}\n';
  const errors = [];
  const config = jsonc.parse(source, errors, { allowTrailingComma: true });
  if (errors.length || !config || typeof config !== 'object' || Array.isArray(config) ||
      (config.plugin !== undefined && !Array.isArray(config.plugin))) {
    throw Error('Проверьте JSON и массив plugin в ' + file);
  }
  const entries = config.plugin ?? [];
  const name = item => Array.isArray(item) ? item[0] : item;
  const obsolete = value => typeof value === 'string' &&
    /^(?:file:\/\/\/|\.\/|\/).*?(?:ai-assistant-host|AI_assist_host).*?\/server\/(?:debian-(?:r7|qa)-plugin|gigacowork-plugin)\.mjs$/i.test(value);
  let registered = false;
  const next = entries.filter(item => {
    const value = name(item);
    if (value !== url) return remove || !obsolete(value);
    if (remove || registered) return false;
    registered = true;
    return true;
  });
  if (!remove && !registered) next.push(url);
  if (JSON.stringify(next) === JSON.stringify(entries)) return false;
  const updated = jsonc.applyEdits(source, jsonc.modify(source, ['plugin'], next, {
    formattingOptions: { insertSpaces: true, tabSize: 2 }
  }));
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const suffix = '.before-ai-assistant-' + randomUUID();
  const temp = file + suffix + '.tmp';
  try {
    await writeFile(temp, updated, { mode: 0o600, flag: 'wx' });
    if (await readConfig(file) !== original) throw Error('Конфигурация изменилась во время регистрации: ' + file);
    if (original !== null) await writeFile(file + suffix, original, { mode: 0o600, flag: 'wx' });
    if (await readConfig(file) !== original) throw Error('Конфигурация изменилась во время регистрации: ' + file);
    await rename(temp, file);
  } finally {
    await unlink(temp).catch(() => {});
  }
  return true;
}

async function readConfig(file) {
  try {
    const info = await lstat(file);
    if (!info.isFile()) throw Error('Укажите обычный файл конфигурации: ' + file);
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export function loaderFile(backend, override) {
  if (override) {
    if (override.startsWith('~/')) return join(homedir(), override.slice(2));
    if (!isAbsolute(override)) throw Error('loaderConfig должен быть абсолютным путём или начинаться с ~/.');
    return override;
  }
  if (backend === 'gigacowork') return join(homedir(), '.wsc', 'config', 'wsc.json');
  const xdg = process.env.XDG_CONFIG_HOME;
  return join(xdg && isAbsolute(xdg) ? xdg : join(homedir(), '.config'), 'gigatool', 'opencode.json');
}
