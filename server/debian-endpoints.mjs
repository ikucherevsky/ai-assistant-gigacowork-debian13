import { readFile } from 'node:fs/promises';

export async function loadDebianEndpoints(backend, file) {
  if (!['gigacowork', 'multitool'].includes(backend)) throw Error('Неизвестный тип Host: ' + backend);
  file ??= '/etc/r7-ai-assistant-' + backend + '/endpoints.json';
  let ports;
  try {
    ports = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { hostPort: 47847, launcherPort: 47848 };
    if (error instanceof SyntaxError) throw Error('Некорректный JSON в ' + file);
    throw error;
  }
  const { hostPort, launcherPort } = ports ?? {};
  const validPort = value => Number.isInteger(value) && value >= 1024 && value <= 65535;
  if (!validPort(hostPort) || !validPort(launcherPort) || hostPort === launcherPort) {
    throw Error('В ' + file + ' задайте разные целые hostPort и launcherPort от 1024 до 65535.');
  }
  return { hostPort, launcherPort };
}
