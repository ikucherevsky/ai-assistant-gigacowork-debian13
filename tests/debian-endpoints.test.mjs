import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadDebianEndpoints } from '../server/debian-endpoints.mjs';

test('Debian endpoints accept paired custom ports and reject invalid configuration', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'r7-endpoints-'));
  try {
    const file = join(directory, 'endpoints.json');
    assert.deepEqual(await loadDebianEndpoints('multitool', file), { hostPort: 47847, launcherPort: 47848 });
    const custom = { hostPort: 47917, launcherPort: 47918 };
    await writeFile(file, JSON.stringify(custom));
    assert.deepEqual(await loadDebianEndpoints('gigacowork', file), custom);
    for (const hostPort of [47918, 65536, '47917']) {
      await writeFile(file, JSON.stringify({ ...custom, hostPort }));
      await assert.rejects(loadDebianEndpoints('gigacowork', file), /hostPort.*launcherPort/);
    }
    await writeFile(file, '{');
    await assert.rejects(loadDebianEndpoints('multitool', file), /JSON.*endpoints\.json/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
