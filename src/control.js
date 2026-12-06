// Lets a script on this Mac drive this running app. It listens on a socket file that only
// your own user account can open; there is no network port, so no web page can reach it.
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const SOCK = path.join(store.DIR, 'control.sock');

function startControl(api) {
  try { fs.unlinkSync(SOCK); } catch {}
  const server = net.createServer((socket) => {
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('error', () => {});
    socket.on('data', async (chunk) => {
      buffer += chunk;
      if (buffer.length > 262144) return socket.destroy();
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl); buffer = buffer.slice(nl + 1);
        if (!line.trim()) continue;
        let reply;
        try {
          const { cmd, args } = JSON.parse(line);
          if (typeof api[cmd] !== 'function') throw new Error('Unknown command: ' + cmd);
          reply = { ok: true, ...((await api[cmd](args || {})) || {}) };
        } catch (e) { reply = { ok: false, error: e.message }; }
        if (!socket.destroyed) socket.end(JSON.stringify(reply) + '\n');
      }
    });
  });
  server.on('error', (e) => console.error('control socket:', e.message));
  server.listen(SOCK, () => { try { fs.chmodSync(SOCK, 0o600); } catch {} });
  return { close() { server.close(); try { fs.unlinkSync(SOCK); } catch {} } };
}

module.exports = { startControl, SOCK };
