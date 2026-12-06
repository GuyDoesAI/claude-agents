// Suggests add-ons for an agent from its instructions. Starts the moment an agent is created.
// Step 1 (instant): rank the whole catalog by keywords. Step 2: ask Claude (small, fast model, no tools)
// to pick the few that really fit and explain why in plain words. If Claude is unavailable we fall back to step 1.
const { spawn } = require('node:child_process');
const os = require('node:os');
const addons = require('./addons');
const { cleanEnv, findClaude } = require('./util');
const ollama = require('./ollama');

const SYSTEM = 'You recommend add-ons (plugins that bundle skills, connectors and commands) for an AI assistant. ' +
  'Choose only ones that clearly help with the assistant\'s described job. Prefer fewer, better picks. ' +
  'Write the reason for a non-technical person: one short sentence, no jargon. Reply with JSON only, no other text.';

function ask(prompt, model, settings) {
  return new Promise((resolve) => {
    const bin = findClaude(); if (!bin) return resolve(null);
    const args = ['-p', '--tools', '', '--setting-sources', 'project', '--disable-slash-commands', '--no-session-persistence', '--output-format', 'text', '--system-prompt', SYSTEM];
    if (model) args.push('--model', model);
    const p = spawn(bin, args, { env: ollama.env(cleanEnv(), settings), cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = ''; let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
    const t = setTimeout(() => { try { p.kill('SIGTERM'); } catch {} finish(null); }, 75000);
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', () => finish(null));
    p.on('close', (code) => finish(code === 0 ? out : null));
    p.stdin.on('error', () => {});
    p.stdin.end(prompt);
  });
}

const first = (s) => { const m = /^(.{20,160}?[.!?])(\s|$)/.exec(s); return m ? m[1] : s.slice(0, 140) + (s.length > 140 ? '…' : ''); };
const pretty = (n) => String(n).replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
const shape = (p, why) => ({ id: p.id, name: pretty(p.name), why, installs: p.installs, market: p.market, installed: false });

async function recommend({ name, instructions }, settings) {
  const local = settings && settings.provider === 'ollama' && settings.ollamaModel;
  const text = `${name || ''}\n${instructions || ''}`;
  const cat = await addons.catalog(false);
  if (cat.error && !cat.available.length) return { status: 'error', error: cat.error, items: [] };
  const pool = cat.available.filter((p) => !p.installed);
  const cands = addons.rank(text, pool, 40);
  if (!cands.length) return { status: 'done', items: [], source: 'none' };
  const list = cands.map((p) => `${p.id} | ${p.desc.slice(0, 170)}`).join('\n');
  const prompt = `The assistant is called "${String(name || '').slice(0, 60)}". Its standing instructions:\n"""\n${String(instructions || '').slice(0, 3500)}\n"""\n\n` +
    `Candidate add-ons (id | what it does):\n${list}\n\nPick up to 5 that would genuinely help this assistant do its job. ` +
    `Reply with a JSON array like [{"id":"<id from the list>","why":"<one plain sentence>"}]. Use only ids from the list. If none fit, reply [].`;
  let raw = await ask(prompt, local ? settings.ollamaModel : 'haiku', settings);
  if (raw === null && !local) raw = await ask(prompt, '', settings);
  if (raw !== null) {
    try {
      const s = raw.indexOf('['), e = raw.lastIndexOf(']');
      const arr = JSON.parse(raw.slice(s, e + 1));
      const byId = new Map(cands.map((p) => [p.id, p]));
      const items = [];
      for (const x of arr) { const p = byId.get(x && x.id); if (p && !items.some((i) => i.id === p.id)) items.push(shape(p, String(x.why || first(p.desc)).slice(0, 220))); }
      return { status: 'done', items: items.slice(0, 5), source: 'claude' };
    } catch {}
  }
  return { status: 'done', items: cands.slice(0, 3).map((p) => shape(p, first(p.desc))), source: 'keywords' };
}

module.exports = { recommend };
