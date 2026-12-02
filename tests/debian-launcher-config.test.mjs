import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadLauncherConfig, userLauncherConfig } from '../server/debian-launcher-config.mjs';

test('launcher accepts per-user paths with spaces and preserves other system settings', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'r7-launch-config-'));
  try {
    const system = join(temp, 'system.json');
    const user = join(temp, 'user.json');
    await writeFile(system, JSON.stringify({ executable: '/opt/app', loaderConfig: '/etc/loader.json' }));
    assert.equal((await loadLauncherConfig(system, user)).executable, '/opt/app');
    await writeFile(user, JSON.stringify({ executable: '/home/user/My Apps/app.AppImage' }));
    assert.deepEqual(await loadLauncherConfig(system, user),
      { executable: '/home/user/My Apps/app.AppImage', loaderConfig: '/etc/loader.json' });
    await writeFile(user, JSON.stringify({ executable: null }));
    assert.equal((await loadLauncherConfig(system, user)).executable, null);
    await writeFile(user, JSON.stringify({ executable: '../app' }));
    await assert.rejects(loadLauncherConfig(system, user), /абсолютный путь/);
    assert.equal(userLauncherConfig('gigacowork', { XDG_CONFIG_HOME: '/custom/config' }, '/home/user'),
      '/custom/config/r7-ai-assistant-gigacowork/launcher.json');
    assert.equal(userLauncherConfig('multitool', {}, '/home/user'),
      '/home/user/.config/r7-ai-assistant-multitool/launcher.json');
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
