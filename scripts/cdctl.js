#!/usr/bin/env node
// Talk to a running Claude Agents:  cdctl.js ping | agents | open | switch NAME | ask NAME "prompt" | stop NAME | status
const net = require('node:net'), path = require('node:path'), os = require('node:os');
const sock = path.join(os.homedir(), 'Library/Application Support/Claude Agents/control.sock');
const [cmd, a, ...rest] = process.argv.slice(2);
const args = cmd === 'ask' ? { agent: a, prompt: rest.join(' ') } : cmd === 'snapshot' ? { name: a } : cmd === 'eval' ? { js: [a, ...rest].join(' ') } : a ? { agent: a } : {};
const c = net.connect(sock, () => c.write(JSON.stringify({ cmd, args }) + '\n'));
c.setEncoding('utf8'); let buf = '';
c.on('data', (d) => { buf += d; if (buf.includes('\n')) { console.log(buf.trim()); c.end(); } });
c.on('error', (e) => { console.error('not running:', e.message); process.exit(1); });
