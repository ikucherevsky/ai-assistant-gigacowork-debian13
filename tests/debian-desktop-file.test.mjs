import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { detectDesktopFile } from '../server/debian-desktop-file.mjs';

test('launcher finds the user AppImage entry, honors XDG paths and ignores hidden entries', async () => {
  const home = await mkdtemp(join(tmpdir(), 'r7-launcher-'));
  try {
    const user = join(home, '.local', 'share');
    const system = join(home, 'system');
    const custom = join(home, 'xdg');
    const entry = '[Desktop Entry]\nName=MultiTool\nType=Application\nExec="/home/user/My Apps/MultiTool.AppImage" %U\n';
    for (const root of [user, system, custom]) await mkdir(join(root, 'applications'), { recursive: true });
    const install = (root, content) => writeFile(join(root, 'applications', 'multitool.desktop'), content);
    const env = { XDG_DATA_DIRS: system };
    await install(system, entry);
    await install(user, entry);
    assert.equal(await detectDesktopFile('multitool', env, home), join(user, 'applications', 'multitool.desktop'));
    assert.equal(await detectDesktopFile('multitool', { ...env, XDG_DATA_HOME: custom }, home), join(system, 'applications', 'multitool.desktop'));
    await install(custom, entry + 'Hidden=true\n');
    assert.equal(await detectDesktopFile('multitool', { ...env, XDG_DATA_HOME: custom }, home), undefined);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
