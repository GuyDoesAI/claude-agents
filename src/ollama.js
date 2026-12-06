// Optional free mode: run Claude Code against a model on this Mac through Ollama's Anthropic-compatible API.
// Claude Agents can install Ollama (via Homebrew, or by sending you to the download page), download a model,
// and give it a long-context copy (Claude Code needs about 64k tokens of room). No account or key is involved.
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { cleanEnv } = require('./util');

const HOST = 'http://127.0.0.1:11434';
const BASE_URL = 'http://localhost:11434';
const CTX = 65536;
const strip = (s) => String(s).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '\n');
const okModel = (m) => /^[A-Za-z0-9][\w.:\/-]{0,79}$/.test(String(m));

function bin() {
  if (process.env.CD_OLLAMA) return fs.existsSync(process.env.CD_OLLAMA) ? process.env.CD_OLLAMA : null; // testing
  const home = os.homedir();
  for (const p of ['/opt/homebrew/bin/ollama', '/usr/local/bin/ollama', '/Applications/Ollama.app/Contents/Resources/ollama', path.join(home, 'Applications/Ollama.app/Contents/Resources/ollama')]) if (fs.existsSync(p)) return p;
  return null;
}
const brew = () => process.env.CD_BREW || ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'].find((p) => fs.existsSync(p)) || null;
const appPath = () => process.env.CD_OLLAMA ? null : ['/Applications/Ollama.app', path.join(os.homedir(), 'Applications/Ollama.app')].find((p) => fs.existsSync(p)) || null;

async function get(p, ms = 2000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(HOST + p, { signal: ctl.signal }); return r.ok ? await r.json() : null; } catch { return null; } finally { clearTimeout(t); }
}
const running = async () => !!(await get('/api/version', 1500));

async function status() {
  const b = bin();
  const up = await running();
  let models = [];
  if (up) { const t = await get('/api/tags'); models = ((t && t.models) || []).map((m) => ({ name: m.name, size: m.size || 0 })); }
  return { installed: !!b || !!appPath(), running: up, models, brew: !!brew() };
}

// start the Ollama server if it is not already answering
async function ensureRunning() {
  if (await running()) return true;
  const app = appPath();
  if (app) execFile('/usr/bin/open', ['-g', '-a', app], () => {});
  else if (bin()) { const p = spawn(bin(), ['serve'], { detached: true, stdio: 'ignore', env: { ...cleanEnv(), HOME: os.homedir() } }); p.on('error', () => {}); p.unref(); }
  else return false;
  for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 500)); if (await running()) return true; }
  return false;
}

let job = null;
const busy = () => !!job;

function install(emit) {
  if (job) return Promise.resolve({ ok: false, error: 'Something is already running.' });
  const b = brew();
  if (!b) return Promise.resolve({ ok: false, manual: true, error: 'Homebrew was not found, so Claude Agents can’t install Ollama by itself. Download it from ollama.com/download, open it once, then press Check again.' });
  return new Promise((resolve) => {
    const proc = spawn(b, ['install', 'ollama'], { env: { ...cleanEnv(), HOMEBREW_NO_AUTO_UPDATE: '1', HOMEBREW_NO_ANALYTICS: '1' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    job = { proc, kind: 'install' }; let tail = '', over = false;
    const feed = (d) => { const t = strip(d); tail = (tail + t).slice(-1200); for (const l of t.split('\n').map((x) => x.trim()).filter(Boolean)) emit({ k: 'log', text: l.slice(0, 200) }); };
    proc.stdout.on('data', feed); proc.stderr.on('data', feed);
    const end = (r) => { if (over) return; over = true; clearTimeout(timer); job = null; resolve(r); };
    job.end = end;
    const timer = setTimeout(() => { try { process.kill(-proc.pid, 'SIGTERM'); } catch {} end({ ok: false, error: 'The install took too long and was stopped.' }); }, 15 * 60 * 1000);
    proc.on('error', (e) => end({ ok: false, error: e.message }));
    proc.on('close', (code) => end(code === 0 && bin() ? { ok: true } : { ok: false, error: 'Homebrew could not install Ollama: ' + (tail.split('\n').map((l) => l.trim()).filter(Boolean).slice(-2).join(' ') || `exit code ${code}`) }));
  });
}

// download a model (streams progress), then make a long-context copy named cd-<model>
async function pull(model, emit) {
  if (job) return { ok: false, error: 'Something is already running.' };
  if (!okModel(model)) return { ok: false, error: 'That model name does not look right.' };
  const ctl = new AbortController();
  job = { kind: 'pull', end: () => ctl.abort(), cancelled: false };
  const me = job;
  try {
    if (!(await ensureRunning())) return { ok: false, error: 'Ollama is installed but would not start. Open the Ollama app once and try again.' };
    const have = (await status()).models.some((m) => m.name === model || m.name === model + ':latest');
    if (!have) {
      const r = await fetch(HOST + '/api/pull', { method: 'POST', body: JSON.stringify({ model, stream: true }), signal: ctl.signal, headers: { 'content-type': 'application/json' } });
      if (!r.ok || !r.body) return { ok: false, error: `Ollama could not download “${model}” (${r.status}). Check the name and your internet connection.` };
      const dec = new TextDecoder(); let buf = '', failed = '';
      for await (const chunk of r.body) {
        buf += dec.decode(chunk, { stream: true });
        let i; while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
          let j; try { j = JSON.parse(line); } catch { continue; }
          if (j.error) failed = j.error;
          emit({ k: 'pull', status: j.status || '', pct: j.total ? Math.round((j.completed || 0) / j.total * 100) : null });
        }
      }
      if (failed) return { ok: false, error: failed.slice(0, 200) };
    }
    emit({ k: 'pull', status: 'Giving it room to work with long instructions…', pct: null });
    const name = 'cd-' + model.replace(/[^\w.-]+/g, '-').toLowerCase();
    const r2 = await fetch(HOST + '/api/create', { method: 'POST', body: JSON.stringify({ model: name, from: model, parameters: { num_ctx: CTX }, stream: false }), signal: ctl.signal, headers: { 'content-type': 'application/json' } });
    if (!r2.ok) { const t = await r2.text().catch(() => ''); return { ok: false, error: 'The model downloaded, but setting it up failed: ' + t.slice(0, 160) }; }
    return { ok: true, model: name, base: model };
  } catch (e) {
    return { ok: false, error: me.cancelled || e.name === 'AbortError' ? 'Cancelled.' : 'Something went wrong: ' + e.message };
  } finally { job = null; }
}

function cancel() { if (job) { job.cancelled = true; try { job.end({ ok: false, error: 'Cancelled.' }); } catch {} try { if (job && job.proc) process.kill(-job.proc.pid, 'SIGTERM'); } catch {} } }

// settings the runner applies when answers should come from the local model
function env(base, settings) {
  if (settings && settings.provider === 'apikey') return require('./apikey').env(base, settings);
  if (!settings || settings.provider !== 'ollama') return base;
  return { ...base, ANTHROPIC_BASE_URL: BASE_URL, ANTHROPIC_AUTH_TOKEN: 'ollama', ANTHROPIC_API_KEY: '', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };
}

module.exports = { status, ensureRunning, install, pull, cancel, busy, env, okModel, bin, BASE_URL };
