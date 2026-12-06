// Add-ons = plugins from Claude Code's own marketplaces (skills, connectors, commands bundled together).
// Everything goes through the `claude plugin` command, so it works for anyone signed in to Claude Code
// and stays shared with the terminal version. No catalog or keys of our own.
const { execFile } = require('node:child_process');
const os = require('node:os');
const { cleanEnv, findClaude } = require('./util');

const run = (args, timeout = 120000) => new Promise((resolve) => {
  const bin = findClaude();
  if (!bin) return resolve({ ok: false, out: '', error: 'Claude Code was not found on this Mac.' });
  execFile(bin, args, { env: cleanEnv(), cwd: os.homedir(), timeout, maxBuffer: 64 << 20 },
    (err, out, stderr) => resolve({ ok: !err, out: String(out || ''), error: String(stderr || (err && err.message) || '').trim() }));
});

let cache = null;
async function catalog(force) {
  if (cache && !force && Date.now() - cache.t < 5 * 60 * 1000) return cache.data;
  const r = await run(['plugin', 'list', '--available', '--json'], 60000);
  let d; try { d = JSON.parse(r.out); } catch { return cache ? cache.data : { installed: [], available: [], error: r.error || 'Could not read the plugin catalog.' }; }
  const installed = (d.installed || []).map((p) => ({ id: p.id, name: String(p.id).split('@')[0], enabled: p.enabled !== false, version: p.version }));
  const have = new Set(installed.map((p) => p.id));
  const available = (d.available || []).map((p) => ({
    id: p.pluginId, name: p.name, desc: String(p.description || '').replace(/\s+/g, ' ').trim(), market: p.marketplaceName, installs: p.installCount || 0, installed: have.has(p.pluginId),
  }));
  const data = { installed, available, error: '' };
  cache = { t: Date.now(), data };
  return data;
}

const STOP = new Set('the and for with that this from your you are who what when how use using into about have has will can any all not but its their them they our out get make want need help work works agent assistant should always never also than then more most very just like want please able based over per via'.split(' '));
const stem = (w) => w.replace(/(ing|ers|er|es|s)$/, '');
function tokens(text) {
  const out = new Set();
  for (const w of String(text || '').toLowerCase().match(/[a-z0-9+#.]{3,}/g) || []) { if (!STOP.has(w)) { out.add(w); const s = stem(w); if (s.length >= 3) out.add(s); } }
  return [...out];
}

// relevance of one plugin to a piece of text (instructions or a search): name hits count most, popularity breaks ties
function score(p, toks) {
  if (!toks.length) return Math.log10(p.installs + 1);
  const name = p.name.toLowerCase(), desc = p.desc.toLowerCase();
  let s = 0;
  for (const t of toks) {
    if (name === t) s += 8; else if (name.includes(t)) s += 4;
    if (new RegExp('\\b' + t.replace(/[.+#]/g, '\\$&')).test(desc)) s += 1.5;
  }
  return s > 0 ? s + Math.log10(p.installs + 1) * 0.6 : 0;
}

function rank(text, list, n) {
  const toks = tokens(text);
  return list.map((p) => ({ p, s: score(p, toks) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, n).map((x) => x.p);
}

async function search({ q, refresh } = {}) {
  const c = await catalog(!!refresh);
  const query = String(q || '').trim();
  let items;
  if (!query) items = c.available.slice().sort((a, b) => b.installs - a.installs).slice(0, 30);
  else {
    const toks = tokens(query); const raw = query.toLowerCase();
    items = c.available.map((p) => ({ p, s: score(p, toks.length ? toks : [raw]) + (p.name.toLowerCase().includes(raw) ? 3 : 0) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 40).map((x) => x.p);
  }
  return { items, total: c.available.length, error: c.error };
}

async function installed() {
  const c = await catalog(true);
  const byId = new Map(c.available.map((p) => [p.id, p]));
  return { items: c.installed.map((i) => ({ ...(byId.get(i.id) || { id: i.id, name: i.name, desc: '', market: i.id.split('@')[1] || '', installs: 0 }), installed: true, enabled: i.enabled, version: i.version })), error: c.error };
}

const okId = (id) => /^[\w.-]{1,80}@[\w.-]{1,80}$/.test(String(id));
async function change(verb, id) {
  if (!okId(id)) return { ok: false, error: 'That does not look like a plugin id.' };
  const r = await run(['plugin', verb, id], 180000);
  cache = null;
  if (r.ok) return { ok: true };
  const msg = (r.error || r.out).split('\n').filter(Boolean).slice(-2).join(' ');
  return { ok: false, error: msg || 'That did not work.' };
}
const install = (id) => change('install', id);
const uninstall = (id) => change('uninstall', id);

module.exports = { catalog, search, installed, install, uninstall, rank, tokens, run };
