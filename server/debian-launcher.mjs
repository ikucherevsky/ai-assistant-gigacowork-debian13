import { execFile, spawn } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { loaderFile, registerHost } from './debian-register.mjs';
import { startLauncher } from './on-demand-launcher.mjs';
import { loadDebianEndpoints } from './debian-endpoints.mjs';
import { detectDesktopFile } from './debian-desktop-file.mjs';
import { loadLauncherConfig, userLauncherConfig } from './debian-launcher-config.mjs';

if (process.platform !== 'linux' || process.getuid() === 0) throw Error('Запустите помощник под пользователем рабочего стола Debian.');
const { backend, appName } = JSON.parse(await readFile(new URL('../debian-variant.json', import.meta.url), 'utf8'));
const service = 'r7-ai-assistant-' + backend + '-launcher.service';
const systemConfig = '/etc/r7-ai-assistant-' + backend + '/launcher.json';
const execute = promisify(execFile);
const entry = fileURLToPath(new URL('./debian-r7-plugin.mjs', import.meta.url));

const userConfig = userLauncherConfig(backend);

async function registration(remove = false) {
  const config = await loadLauncherConfig(systemConfig, userConfig);
  const file = loaderFile(backend, config.loaderConfig);
  await registerHost(file, entry, remove);
  return { file, executable: config.executable };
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
  const env = ['DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS', 'XDG_CURRENT_DESKTOP', 'XDG_DATA_HOME', 'XDG_DATA_DIRS', 'XDG_CONFIG_HOME']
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
        await access(executable, constants.X_OK).catch(() => {
          throw Error('Исполняемый файл недоступен: ' + executable);
        });
        await launchProcess(executable, [], dirname(executable), file);
        return;
      }
      const desktop = await detectDesktopFile(backend);
      if (!desktop) throw Error('Ярлык ' + appName + ' не найден. Укажите executable в ' + userConfig + '.');
      await launchProcess('/usr/bin/gio', ['launch', desktop], '/', file);
    }
  });
} else {
  throw Error('Неизвестный режим помощника запуска: ' + action);
}
