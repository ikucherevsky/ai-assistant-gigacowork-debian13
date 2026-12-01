import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { createGigaCoworkPlugin } from './embedded-plugin.mjs';
import { linuxConfigDirectory } from './runtime-paths.mjs';
import { loadDebianEndpoints } from './debian-endpoints.mjs';

const { backend } = JSON.parse(readFileSync(new URL('../debian-variant.json', import.meta.url), 'utf8'));
let host;
export default {
  id: 'r7-ai-assistant-embedded-host',
  async server(context, options) {
    if (process.platform !== 'linux' || process.getuid() === 0) {
      throw Error('Debian Host должен работать в GigaCowork под обычным пользователем.');
    }
    const { hostPort } = await loadDebianEndpoints(backend);
    host ??= createGigaCoworkPlugin({ backend, port: hostPort });
    return host.server(context, { modelFile: join(linuxConfigDirectory, 'host-model.json'), ...options });
  }
};
