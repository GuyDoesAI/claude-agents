// Finds the skills and custom commands Claude Code would load, so they can be listed and
// offered in the "/" menu. Claude Code itself decides what actually runs.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

function frontmatter(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8').slice(0, 4000); } catch { return {}; }
  const m = /^---\n([\s\S]*?)\n---/.exec(text);
  const out = {};
  if (!m) return out;
  const lines = m[1].split('\n');
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^[>|][-+]?$/.test(v)) { v = ''; while (i + 1 < lines.length && /^\s+/.test(lines[i + 1])) v += ' ' + lines[++i].trim(); }
    out[kv[1]] = v.replace(/^["']|["']$/g, '').trim();
  }
  return out;
}

function skillsIn(dir, source, prefix = '') {
  const found = [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return found; }
  for (const n of names) {
    const file = path.join(dir, n, 'SKILL.md');
    if (!fs.existsSync(file)) continue;
    const fm = frontmatter(file);
    if (fm['user-invocable'] === 'false') continue;
    found.push({ name: prefix + (fm.name || n), description: (fm.description || '').slice(0, 200), source, kind: 'skill' });
  }
  return found;
}

function commandsIn(dir, source) {
  const found = [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return found; }
  for (const n of names) {
    if (!n.endsWith('.md')) continue;
    const fm = frontmatter(path.join(dir, n));
    found.push({ name: n.slice(0, -3), description: (fm.description || '').slice(0, 200), source, kind: 'command' });
  }
  return found;
}

function list(cwd) {
  const home = os.homedir();
  cwd = cwd && fs.existsSync(cwd) ? cwd : home;
  const out = [
    ...skillsIn(path.join(cwd, '.claude', 'skills'), 'This folder'), ...commandsIn(path.join(cwd, '.claude', 'commands'), 'This folder'),
    ...skillsIn(path.join(home, '.claude', 'skills'), 'You'), ...commandsIn(path.join(home, '.claude', 'commands'), 'You'),
  ];
  try {
    const reg = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), 'utf8'));
    const plugins = reg.plugins || reg;
    for (const [key, entries] of Object.entries(plugins)) {
      const plugin = key.split('@')[0];
      for (const e of [].concat(entries)) {
        if (e && e.installPath) out.push(...skillsIn(path.join(e.installPath, 'skills'), 'Plugin: ' + plugin, plugin + ':'), ...commandsIn(path.join(e.installPath, 'commands'), 'Plugin: ' + plugin).map((c) => ({ ...c, name: plugin + ':' + c.name })));
      }
    }
  } catch {}
  const seen = new Set();
  return out.filter((s) => (seen.has(s.name) ? false : seen.add(s.name))).sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = { list };
