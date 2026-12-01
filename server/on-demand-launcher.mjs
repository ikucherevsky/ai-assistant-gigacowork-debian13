import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { verifyR7Peer } from './r7-peer.mjs';
import { discoverR7Installation } from './windows.mjs';

async function hasConfiguredExecutable(path) {
  try { return (await stat(path)).isFile(); }
  catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
}

export async function startLauncher({ executable, port = 47848, authorize, launch, ready, appName = 'GigaCowork' } = {}) {
  authorize ??= async socket => verifyR7Peer(socket, process.platform === 'win32' ? await discoverR7Installation() : undefined);
  ready ??= async () => {
    const response = await fetch('http://127.0.0.1:47847/health', { signal: AbortSignal.timeout(1000) });
    return response.ok && (await response.json()).service === 'r7-ai-assistant-host';
  };
  let launchedProcess;
  launch ??= () => {
    if (launchedProcess) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const child = spawn(executable, [], { cwd: dirname(executable), detached: true, stdio: 'ignore' });
      child.once('error', reject);
      child.once('spawn', () => { launchedProcess = child; child.unref(); resolve(); });
      child.once('exit', () => { if (launchedProcess === child) launchedProcess = undefined; });
    });
  };

  let starting;
  async function ensureHost() {
    starting ??= (async () => {
      if (await ready().catch(() => false)) return;
      if (executable && !(await hasConfiguredExecutable(executable))) {
        throw Object.assign(Error('GigaCowork отсутствует по настроенному пути'), { code: 'GIGACOWORK_MISSING' });
      }
      await launch();
      const deadline = Date.now() + 35000;
      while (Date.now() < deadline) {
        if (await ready().catch(() => false)) return;
        await delay(500);
      }
      throw Error(appName + ' запущен, но Host не ответил. Проверьте, что открыта рабочая область и загружен плагин.');
    })().finally(() => { starting = undefined; });
    await starting;
  }

  const server = createServer(async (req, res) => {
    const origin = req.headers.origin;
    const send = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(value === undefined ? undefined : JSON.stringify(value));
    };
    if (req.headers.host !== `127.0.0.1:${server.address().port}` || ![undefined, 'null', 'file://'].includes(origin)) return send(403);
    if (req.url !== '/start') return send(404);
    if (origin !== undefined) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      res.setHeader('Access-Control-Allow-Headers', 'X-R7-Launch');
      return send(204);
    }
    if (req.method !== 'POST' || req.headers['x-r7-launch'] !== '1') return send(405);
    if (!(await authorize(req.socket).catch(() => false))) return send(403, { error: 'Запуск доступен из Р7-Офис.' });
    try { await ensureHost(); return send(200, { ok: true }); }
    catch (error) {
      if (error.code === 'GIGACOWORK_MISSING') {
        return send(503, {
          code: error.code,
          error: 'Для этой функции установите GigaCowork. Если приложение уже установлено, обновите путь в настройке помощника запуска.'
        });
      }
      return send(503, { error: error.code ? 'Не удалось запустить GigaCowork. Проверьте настроенный путь.' : error.message });
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.platform === 'linux') {
    if (process.getuid() === 0) throw Error('Запустите помощник от имени пользователя рабочего стола.');
    const configured = '/etc/r7-ai-assistant-host/gigacowork-path';
    await startLauncher({ async launch() {
      const executable = (await readFile(configured, 'utf8').catch(error => {
        if (error.code === 'ENOENT') throw Error('Настройте путь GigaCowork в ' + configured + ' или запустите GigaCowork вручную.');
        throw error;
      })).trim();
      if (!isAbsolute(executable) || /[\r\n\0]/.test(executable)) throw Error('Укажите абсолютный путь к GigaCowork в ' + configured + '.');
      if (!await hasConfiguredExecutable(executable)) {
        throw Object.assign(Error('GigaCowork отсутствует'), { code: 'GIGACOWORK_MISSING' });
      }
      await new Promise((resolve, reject) => {
        const child = spawn(executable, [], { cwd: dirname(executable), detached: true, stdio: 'ignore' });
        child.once('error', reject);
        child.once('spawn', () => { child.unref(); resolve(); });
      });
    } });
  } else {
    const executable = process.argv[2];
    if (process.platform !== 'win32' || !executable || !isAbsolute(executable) || basename(executable).toLowerCase() !== 'multitool.exe') {
      throw Error('Укажите полный путь к MultiTool.exe в Windows.');
    }
    await startLauncher({ executable });
  }
}
