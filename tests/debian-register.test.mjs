import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import jsonc from 'jsonc-parser';
import { registerHost } from '../server/debian-register.mjs';

test('registers once, keeps other options, replaces a previous Host and can unregister', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'debian-register-'));
  try {
    const file = join(dir, '.wsc', 'config', 'wsc.json');
    const entry = join(dir, 'r7-ai-assistant-host-gigacowork', 'server', 'debian-r7-plugin.mjs');
    assert.equal(await registerHost(file, entry), true);
    const source = '{\n// preserve comment\n"model":"active",\n"plugin":[["./plugins/other",{"active":true}],"file:///opt/ai-assistant-host-debian13/server/debian-qa-plugin.mjs",],\n}\n';
    await writeFile(file, source);
    assert.equal(await registerHost(file, entry), true);
    assert.equal(await registerHost(file, entry), false);
    const updated = await readFile(file, 'utf8');
    assert.match(updated, /preserve comment/);
    const config = jsonc.parse(updated, [], { allowTrailingComma: true });
    assert.deepEqual(config, { model: 'active', plugin: [['./plugins/other', { active: true }], pathToFileURL(entry).href] });
    const backup = (await readdir(join(dir, '.wsc', 'config'))).find(name => name.includes('.before-ai-assistant-'));
    assert.equal(await readFile(join(dir, '.wsc', 'config', backup), 'utf8'), source);
    assert.equal(await registerHost(file, entry, true), true);
    assert.equal(await registerHost(file, entry, true), false);
    await writeFile(file, '{"plugin": "not-an-array"}');
    await assert.rejects(registerHost(file, entry), /массив plugin/);
    assert.equal(await readFile(file, 'utf8'), '{"plugin": "not-an-array"}');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
