import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { createGigaCoworkPlugin } from './embedded-plugin.mjs';
import { linuxConfigDirectory } from './runtime-paths.mjs';

const { backend } = JSON.parse(readFileSync(new URL('../debian-variant.json', import.meta.url), 'utf8'));
const host = createGigaCoworkPlugin({ backend });
export default {
  id: host.id,
  async server(context, options) {
    if (process.platform !== 'linux' || process.getuid() === 0) {
      throw Error('Debian Host должен работать в GigaCowork под обычным пользователем.');
    }
    return host.server(context, { modelFile: join(linuxConfigDirectory, 'host-model.json'), ...options });
  }
};
