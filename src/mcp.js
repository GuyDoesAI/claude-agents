// Connectors and MCP servers, managed through Claude Code itself (`claude mcp ...`) so they are
// shared with the terminal version and no keys are stored by this app.
const { execFile } = require('node:child_process');
const os = require('node:os');
const { cleanEnv, findClaude } = require('./util');

const run = (args, timeout = 90000) => new Promise((resolve) => {
  const bin = findClaude();
  if (!bin) return resolve({ ok: false, out: '', error: 'The claude command was not found.' });
  execFile(bin, args, { env: cleanEnv(), cwd: os.homedir(), timeout, maxBuffer: 1 << 20 }, (err, out, stderr) => resolve({ ok: !err, out: String(out || ''), error: String(stderr || (err && err.message) || '').trim() }));
});

const toolPrefix = (name) => 'mcp__' + name.replace(/[^A-Za-z0-9_-]/g, '_');

// "name: target - ✔ Connected" per line
function parse(text) {
  const servers = [];
  for (const line of text.split('\n')) {
    const m = /^(\S.*?): (\S.*) - (\S.*)$/.exec(line.trim());
    if (!m) continue;
    const [, name, target, status] = m;
    const state = /Connected/i.test(status) ? 'connected' : /auth/i.test(status) ? 'auth' : /fail|error/i.test(status) ? 'failed' : 'unknown';
    const source = name.startsWith('claude.ai ') ? 'account' : name.startsWith('plugin:') ? 'plugin' : 'yours';
    servers.push({ name, target: target.replace(/ \(HTTP\)$/, ''), status: status.trim(), state, source, prefix: toolPrefix(name) });
  }
  return servers;
}

async function list() {
  const r = await run(['mcp', 'list']);
  return { servers: parse(r.out), error: r.ok || r.out ? '' : r.error };
}

// shell-like split that keeps "quoted strings" together (no shell is ever used)
function words(s) { return (String(s || '').match(/"[^"]*"|'[^']*'|\S+/g) || []).map((w) => w.replace(/^["']|["']$/g, '')); }

async function add({ name, kind, url, command, args, env, headers }) {
  name = String(name || '').trim();
  if (!/^[\w.-]{1,40}$/.test(name)) return { ok: false, error: 'Use letters, numbers, dashes or dots for the name.' };
  const a = ['mcp', 'add', '-s', 'user'];
  if (kind === 'http') {
    if (!/^https:\/\//i.test(url || '')) return { ok: false, error: 'The address must start with https://' };
    a.push('--transport', 'http');
    for (const h of String(headers || '').split('\n').map((x) => x.trim()).filter(Boolean)) a.push('--header', h);
    a.push(name, url.trim());
  } else {
    if (!String(command || '').trim()) return { ok: false, error: 'Enter the command that starts the server.' };
    for (const e of String(env || '').split('\n').map((x) => x.trim()).filter(Boolean)) { if (!/^\w+=/.test(e)) return { ok: false, error: 'Environment lines look like KEY=value.' }; a.push('-e', e); }
    a.push(name, '--', ...words(command), ...words(args));
  }
  const r = await run(a, 30000);
  return r.ok ? { ok: true } : { ok: false, error: r.error || r.out };
}

async function remove(name) {
  if (!/^[\w.-]{1,40}$/.test(name)) return { ok: false, error: 'Only servers you added can be removed here.' };
  const r = await run(['mcp', 'remove', '-s', 'user', name], 30000);
  return r.ok ? { ok: true } : { ok: false, error: r.error || r.out };
}

module.exports = { list, add, remove, toolPrefix };
