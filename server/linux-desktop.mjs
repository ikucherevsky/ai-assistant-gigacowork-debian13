import { execFile, spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, extname, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { lstat, writeFile } from 'node:fs/promises';

const execute = promisify(execFile);
export async function targetStamp(file) {
  const entry = await lstat(file).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!entry) return null;
  if (!entry.isFile()) throw Error('Выберите обычный файл для сохранения.');
  return [entry.size, entry.mtimeMs, entry.ino].join(':');
}

async function dialog(args) {
  try {
    return (await execute('/usr/bin/zenity', args, { encoding: 'utf8', timeout: 300000 })).stdout;
  } catch (error) {
    if (error.code === 1 && !/cannot open display|failed to initialize/i.test(error.stderr ?? '')) return null;
    throw Error('Не удалось открыть диалог Zenity в сеансе рабочего стола.');
  }
}

export async function chooseSaveFile(extension, filename, extensions = [extension]) {
  const stdout = await dialog([
    '--file-selection', '--save', '--title=Сохранить результат AI Assistant',
    '--filename=' + join(homedir(), filename),
    ...extensions.map(ext => '--file-filter=' + ext.toUpperCase() + ' | *.' + ext)
  ]);
  if (stdout === null) return { cancelled: true };
  const file = stdout.replace(/\r?\n$/, '');
  const chosen = extname(file).slice(1).toLowerCase();
  if (!isAbsolute(file) || !extensions.includes(chosen)) {
    throw Error('Укажите имя файла с одним из расширений: ' + extensions.map(ext => '.' + ext).join(', '));
  }
  const stamp = await targetStamp(file);
  if (stamp !== null && await dialog(['--question', '--no-markup', '--default-cancel',
    '--title=Заменить файл?', '--text=Заменить существующий файл?\n' + file]) === null) return { cancelled: true };
  return { file, extension: chosen, stamp };
}

export async function saveFile(bytes, extension, filename, alternatives = {}) {
  const choice = await chooseSaveFile(extension, filename, [extension, ...Object.keys(alternatives)]);
  if (choice.cancelled) return choice;
  if (await targetStamp(choice.file) !== choice.stamp) throw Error('Файл изменился. Повторите сохранение.');
  await writeFile(choice.file, choice.extension === extension ? bytes : Buffer.from(alternatives[choice.extension], 'base64'),
    { flag: choice.stamp === null ? 'wx' : 'w', mode: 0o600 });
  return { ok: true, file: choice.file };
}

function clipboardCommand(file, args, data) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: ['pipe', 'ignore', 'ignore'] });
    const timer = setTimeout(() => child.kill(), 5000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(Error('Команда буфера обмена завершилась с ошибкой'));
    });
    child.stdin.on('error', reject);
    child.stdin.end(data);
  });
}

async function setClipboard(type, data) {
  if (process.env.WAYLAND_DISPLAY) {
    try {
      await clipboardCommand('/usr/bin/wl-copy', ['--type', type], data);
      return { ok: true };
    } catch { /* Try X11 in a mixed Wayland/XWayland session. */ }
  }
  if (process.env.DISPLAY) {
    try {
      await clipboardCommand('/usr/bin/xclip', ['-selection', 'clipboard', '-target', type], data);
      return { ok: true };
    } catch { /* No clipboard owner is available. */ }
  }
  throw Error('Буфер обмена недоступен. Проверьте сеанс рабочего стола и установку wl-clipboard или xclip.');
}

export function copyImage(value) {
  const [header, base64] = value.split(',', 2);
  return setClipboard(header === 'data:image/png;base64' ? 'image/png' : 'image/jpeg', Buffer.from(base64, 'base64'));
}

export function copyRichText(html, text) {
  return setClipboard(html ? 'text/html' : 'text/plain;charset=utf-8', Buffer.from(html || text));
}

export async function openInR7(executable, file) {
  await new Promise((resolve, reject) => {
    const child = spawn(executable, [file], { cwd: dirname(executable), detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}
