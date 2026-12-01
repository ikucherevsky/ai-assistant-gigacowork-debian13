import assert from 'node:assert/strict';
import test from 'node:test';
import { r7Root, verifyLinuxR7Peer } from '../server/r7-linux-peer.mjs';

const socket = { localAddress: '127.0.0.1', remoteAddress: '127.0.0.1', localPort: 47847, remotePort: 53210 };
const row = '2: 0100007F:CFDA 0100007F:BAE7 01 0:0 0:0 0 1000 0 54872';

function procFixture({ executable = r7Root + '/editors', parentMode = 0o755, tcp = [row, row], fd = 'socket:[54872]' } = {}) {
  let reads = 0;
  return {
    async readFile(path) { return path.endsWith('/tcp6') ? '' : tcp[reads++]; },
    async readdir(path) { return path === '/proc' ? ['self', '872'] : ['5']; },
    async lstat(path) {
      const file = path === executable;
      return { uid: path === '/proc/872' ? 1000 : 0, mode: path === r7Root ? parentMode : 0o755,
        isFile: () => file, isDirectory: () => !file };
    },
    async readlink(path) { return path.endsWith('/exe') ? executable : fd; }
  };
}

test('Linux pairs only an established same-user loopback socket owned by a system R7 process', async () => {
  assert.equal(await verifyLinuxR7Peer(socket, 1000, procFixture()), true);
  assert.equal(await verifyLinuxR7Peer(socket, 1001, procFixture()), false);
  assert.equal(await verifyLinuxR7Peer(socket, 0, procFixture()), false);
  assert.equal(await verifyLinuxR7Peer(socket, 1000, procFixture({ executable: '/home/test/editors' })), false);
  assert.equal(await verifyLinuxR7Peer(socket, 1000, procFixture({ executable: r7Root + '/curl' })), false);
  assert.equal(await verifyLinuxR7Peer(socket, 1000, procFixture({ parentMode: 0o775 })), false);
  assert.equal(await verifyLinuxR7Peer(socket, 1000, procFixture({ fd: 'socket:[1234]' })), false);
  assert.equal(await verifyLinuxR7Peer(socket, 1000, procFixture({ tcp: [row, row.replace('54872', '1234')] })), false);
  assert.equal(await verifyLinuxR7Peer({ ...socket, destroyed: true }, 1000, procFixture()), false);
});
