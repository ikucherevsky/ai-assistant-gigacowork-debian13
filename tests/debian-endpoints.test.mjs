import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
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

test("panel policy allows the SDK's local config and only the configured Host ports", async () => {
  const script = await readFile(new URL('../plugin/local-endpoints.js', import.meta.url), 'utf8');
  function policyFor(ports) {
    const meta = {};
    const window = { AILocalPorts: ports };
    const document = { createElement: () => meta, head: { append: () => {} } };
    runInNewContext(script, { window, document });
    return meta.content;
  }

  assert.equal(policyFor({ hostPort: 47917, launcherPort: 47918 }),
    "connect-src 'self' http://127.0.0.1:47917 http://127.0.0.1:47918");
  assert.equal(policyFor({ hostPort: 47917, launcherPort: 47917 }), "connect-src 'self'");
});
