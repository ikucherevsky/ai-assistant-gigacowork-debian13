import { execFile, spawn } from 'node:child_process';
import { access, readFile, readdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { loaderFile, registerHost } from './debian-register.mjs';
import { startLauncher } from './on-demand-launcher.mjs';
import { loadDebianEndpoints } from './debian-endpoints.mjs';

if (process.platform !== 'linux' || process.getuid() === 0) throw Error('Запустите помощник под пользователем рабочего стола Debian.');
const { backend, appName } = JSON.parse(await readFile(new URL('../debian-variant.json', import.meta.url), 'utf8'));
const service = 'r7-ai-assistant-' + backend + '-launcher.service';
const systemConfig = '/etc/r7-ai-assistant-' + backend + '/launcher.json';
const execute = promisify(execFile);
const entry = fileURLToPath(new URL('./debian-r7-plugin.mjs', import.meta.url));

async function settings() {
  const contents = await readFile(systemConfig, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '{}';
    throw error;
  });
  const config = JSON.parse(contents);
  if (!config || typeof config !== 'object' || Array.isArray(config) ||
      ['executable', 'loaderConfig'].some(key => config[key] !== undefined && typeof config[key] !== 'string')) {
    throw Error('Некорректный файл ' + systemConfig);
  }
  return config;
}

async function registration(remove = false) {
  const config = await settings();
  const file = loaderFile(backend, config.loaderConfig);
  await registerHost(file, entry, remove);
  return { file, executable: config.executable };
}

async function detectDesktopFile() {
  const names = backend === 'gigacowork' ? /^(?:giga[- ]?cowork|гига[- ]?коворк)$/i : /^(?:multi[- ]?tool|мультитул)$/i;
  for (const dir of ['/usr/local/share/applications', '/usr/share/applications']) {
    const files = await readdir(dir).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const file of files.filter(name => name.endsWith('.desktop')).sort()) {
      const path = join(dir, file);
      const contents = await readFile(path, 'utf8').catch(() => '');
      const header = contents.split(/(?=^\[)/m).find(section => /^\[Desktop Entry\]\s*$/m.test(section));
      if (!header || /^Hidden=true\s*$/im.test(header) || !/^Type=Application\s*$/im.test(header)) continue;
      const labels = [...header.matchAll(/^Name(?:\[ru(?:_RU)?\])?=(.+)$/gim)].map(match => match[1].trim());
      if (labels.some(label => names.test(label))) return path;
    }
  }
}

function launchProcess(command, args, cwd, configFile) {
  return new Promise((resolve, reject) => {
    const env = backend === 'multitool' ? { ...process.env, OPENCODE_CONFIG: configFile } : process.env;
    const child = spawn(command, args, { cwd, env, detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

const action = process.argv[2] ?? 'serve';
if (action === 'desktop-login') {
  const env = ['DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS', 'XDG_CURRENT_DESKTOP']
    .filter(name => process.env[name]);
  if (env.length) await execute('/usr/bin/systemctl', ['--user', 'import-environment', ...env]);
  await execute('/usr/bin/systemctl', ['--user', 'start', '--no-block', service]);
} else if (action === 'register' || action === 'unregister') {
  const { file } = await registration(action === 'unregister');
  console.log(file);
} else if (action === 'serve') {
  const { hostPort, launcherPort } = await loadDebianEndpoints(backend);
  await registration();
  await startLauncher({
    appName,
    port: launcherPort,
    async ready() {
      const response = await fetch('http://127.0.0.1:' + hostPort + '/health', { signal: AbortSignal.timeout(1000) });
      if (!response.ok) return false;
      const health = await response.json();
      return health.service === 'r7-ai-assistant-host' && health.backend === backend;
    },
    async launch() {
      const { file, executable } = await registration();
      if (executable) {
        if (!isAbsolute(executable) || /[\r\n\0]/.test(executable)) throw Error('Укажите абсолютный путь к ' + appName + ' в ' + systemConfig + '.');
        await access(executable, constants.X_OK).catch(() => {
          throw Error('Исполняемый файл недоступен: ' + executable);
        });
        await launchProcess(executable, [], dirname(executable), file);
        return;
      }
      const desktop = await detectDesktopFile();
      if (!desktop) throw Error('Системный ярлык ' + appName + ' не найден. Укажите executable в ' + systemConfig + '.');
      await launchProcess('/usr/bin/gio', ['launch', desktop], '/', file);
    }
  });
} else {
  throw Error('Неизвестный режим помощника запуска: ' + action);
}
