// File helpers for coding agents: save code blocks, read / open / copy the files an agent changed, open the working folder.
// The window may only touch (a) files inside the agent's working folder and (b) files the agent itself wrote or edited.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const MAX_READ = 1 << 20; // 1 MB
const home = (p) => String(p || '').trim().replace(/^~(?=\/|$)/, os.homedir());
const workdir = (a) => (a.cwd && a.cwd.trim() ? home(a.cwd) : os.homedir());
const inside = (root, p) => { const r = path.relative(path.resolve(root), path.resolve(p)); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

// paths the agent touched with its own file tools
function touched(a) {
  const out = new Set();
  for (const m of a.messages || []) for (const b of m.blocks || []) {
    if (b && b.type === 'tool' && ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(b.name) && b.input) {
      const p = b.input.file_path || b.input.notebook_path; if (p) out.add(path.resolve(home(p)));
    }
  }
  return out;
}
function allowed(a, p) {
  if (!a || typeof p !== 'string' || !path.isAbsolute(p)) return false;
  const full = path.resolve(p);
  if (touched(a).has(full)) return true;
  // inside the working folder, but never the home folder itself (that would be everything)
  const root = workdir(a);
  return path.resolve(root) !== os.homedir() && inside(root, full);
}

// a safe relative name for a file inside a chosen folder
function safeName(n, fallback) {
  const parts = String(n || '').replace(/\\/g, '/').split('/').filter((x) => x && x !== '.' && x !== '..').map((x) => x.replace(/[\0:*?"<>|]/g, '_'));
  return parts.length ? parts.join('/').slice(0, 200) : fallback;
}
function uniquePath(dir, rel) {
  let full = path.join(dir, rel); if (!fs.existsSync(full)) return full;
  const ext = path.extname(rel), base = rel.slice(0, rel.length - ext.length);
  for (let i = 2; i < 1000; i++) { full = path.join(dir, `${base} (${i})${ext}`); if (!fs.existsSync(full)) return full; }
  return full;
}
function writeMany(dir, files) {
  const done = [];
  files.slice(0, 200).forEach((f, i) => {
    const rel = safeName(f.name, `file-${i + 1}.txt`);
    const full = uniquePath(dir, rel); fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, String(f.content == null ? '' : f.content)); done.push(full);
  });
  return done;
}
function copyMany(dir, a, paths) {
  const root = workdir(a); const done = [];
  for (const p of paths.slice(0, 200)) {
    if (!allowed(a, p) || !fs.existsSync(p) || !fs.statSync(p).isFile()) continue;
    const rel = inside(root, p) && path.resolve(root) !== os.homedir() ? path.relative(root, p) : path.basename(p);
    const full = uniquePath(dir, safeName(rel, path.basename(p))); fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.copyFileSync(p, full); done.push(full);
  }
  return done;
}
function read(a, p) {
  if (!allowed(a, p)) return { error: 'That file is outside this agent’s folder.' };
  try {
    const st = fs.statSync(p); if (!st.isFile()) return { error: 'That is not a file.' };
    if (st.size > MAX_READ) return { error: 'That file is too large to copy here (over 1 MB). Use Open or Show instead.' };
    const buf = fs.readFileSync(p); if (buf.includes(0)) return { error: 'That looks like a binary file, not text.' };
    return { text: buf.toString('utf8') };
  } catch (e) { return { error: e.code === 'ENOENT' ? 'That file no longer exists.' : e.message }; }
}
// 'finder' | 'terminal' | 'editor'
function openFolder(a, kind, shell) {
  const dir = workdir(a);
  if (!fs.existsSync(dir)) return Promise.resolve({ error: 'This agent’s folder does not exist.' });
  if (kind === 'finder') return shell.openPath(dir).then(() => ({ ok: true }));
  const tryApps = kind === 'terminal' ? ['Terminal'] : ['Visual Studio Code', 'Cursor', 'Zed', 'Sublime Text', 'Xcode', 'TextEdit'];
  return new Promise((resolve) => {
    const next = (i) => {
      if (i >= tryApps.length) return resolve({ error: kind === 'terminal' ? 'Could not open Terminal.' : 'No code editor found.' });
      execFile('/usr/bin/open', ['-a', tryApps[i], dir], (err) => (err ? next(i + 1) : resolve({ ok: true, app: tryApps[i] })));
    };
    next(0);
  });
}
module.exports = { workdir, allowed, read, writeMany, copyMany, openFolder, touched };
