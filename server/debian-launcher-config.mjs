import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

export function userLauncherConfig(backend, env = process.env, home = homedir()) {
  const root = isAbsolute(env.XDG_CONFIG_HOME || '') ? env.XDG_CONFIG_HOME : join(home, '.config');
  return join(root, 'r7-ai-assistant-' + backend, 'launcher.json');
}

async function readConfig(file) {
  let config;
  try {
    config = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    if (error instanceof SyntaxError) throw Error('Некорректный JSON: ' + file, { cause: error });
    throw error;
  }
  if (!config || typeof config !== 'object' || Array.isArray(config) ||
      ['executable', 'loaderConfig'].some(key => config[key] != null && typeof config[key] !== 'string')) {
    throw Error('Некорректный файл ' + file);
  }
  if (config.executable != null && (!isAbsolute(config.executable) || /[\r\n\0]/.test(config.executable))) {
    throw Error('Укажите абсолютный путь в executable: ' + file);
  }
  return config;
}

export async function loadLauncherConfig(systemFile, userFile) {
  return { ...await readConfig(systemFile), ...await readConfig(userFile) };
}
