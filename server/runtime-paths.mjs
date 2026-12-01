import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

export const solutionRoot = resolve(import.meta.dirname, '..');
const xdg = (value, fallback) => value && isAbsolute(value) ? value : join(homedir(), fallback);
export const linuxConfigDirectory = join(xdg(process.env.XDG_CONFIG_HOME, '.config'), 'r7-ai-assistant-host');
export const dataDirectory = process.platform === 'linux'
  ? join(xdg(process.env.XDG_STATE_HOME, '.local/state'), 'r7-ai-assistant-host')
  : resolve(solutionRoot, 'local');
