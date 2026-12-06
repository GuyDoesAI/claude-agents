// First-run setup: installs Claude Code (official installer) and signs in with the user's Claude account.
// Sign-in happens in the user's own browser; this app never sees or stores a password.
const { spawn } = require('node:child_process');
const { cleanEnv, findClaude, forgetClaude } = require('./util');

const INSTALL_CMD = 'curl -fsSL https://claude.ai/install.sh | bash';
const installCmd = () => (process.argv.includes('--cd-test') && process.env.CD_INSTALL_CMD) || INSTALL_CMD;
const strip = (s) => String(s).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '\n');

// kill the whole process group so helper programs (curl, sleep, a browser opener) stop too
const killTree = (proc) => { try { process.kill(-proc.pid, 'SIGTERM'); } catch { try { proc.kill('SIGTERM'); } catch {} } };
let job = null; // one setup task at a time
const busy = () => !!job;

function status() {
  return new Promise((resolve) => {
    const bin = findClaude(); if (!bin) return resolve({ installed: false, loggedIn: false });
    const p = spawn(bin, ['auth', 'status'], { env: cleanEnv(), stdio: ['ignore', 'pipe', 'ignore'] });
    let out = ''; const t = setTimeout(() => { try { p.kill(); } catch {} }, 15000);
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', () => { clearTimeout(t); resolve({ installed: true, loggedIn: false }); });
    p.on('close', () => { clearTimeout(t); let i = {}; try { i = JSON.parse(out); } catch {} resolve({ installed: true, loggedIn: !!i.loggedIn, method: i.authMethod || '' }); });
  });
}

function install(emit) {
  if (job) return Promise.resolve({ ok: false, error: 'Something is already running.' });
  return new Promise((resolve) => {
    const proc = spawn('/bin/bash', ['-c', installCmd()], { env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    job = { proc, kind: 'install' };
    let tail = '';
    const feed = (d) => { const t = strip(d); tail = (tail + t).slice(-1500); for (const line of t.split('\n').map((l) => l.trim()).filter(Boolean)) emit({ k: 'log', text: line.slice(0, 200) }); };
    proc.stdout.on('data', feed); proc.stderr.on('data', feed);
    const timer = setTimeout(() => killTree(proc), 6 * 60 * 1000);
    let over = false;
    const end = (r) => { if (over) return; over = true; clearTimeout(timer); job = null; forgetClaude(); resolve(r); };
    job.end = end;
    proc.on('error', (e) => end({ ok: false, error: e.message }));
    proc.on('close', (code, sig) => {
      if (sig) return end({ ok: false, error: 'The install took too long and was stopped. Check your internet connection and try again.' });
      if (code === 0 && findClaude()) return end({ ok: true });
      const lines = tail.split('\n').map((l) => l.trim()).filter(Boolean);
      end({ ok: false, error: code === 0 ? 'The installer finished, but Claude Code still was not found. Try the Terminal steps below.' : 'The installer did not finish: ' + (lines.slice(-2).join(' ') || `exit code ${code}`) });
    });
  });
}

// opts.console: sign in with an Anthropic Console account (pay per use) instead of a Claude plan
function login(emit, opts = {}) {
  if (job) return Promise.resolve({ ok: false, error: 'Something is already running.' });
  const bin = findClaude(); if (!bin) return Promise.resolve({ ok: false, error: 'Claude Code is not installed yet.' });
  return new Promise((resolve) => {
    const proc = spawn(bin, ['auth', 'login', opts.console ? '--console' : '--claudeai'], { env: cleanEnv(), stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    job = { proc, kind: 'login' };
    let tail = '', sentUrl = false, over = false;
    const feed = (d) => {
      const t = strip(d); tail = (tail + t).slice(-1500);
      const m = /https:\/\/[^\s"'<>]+/.exec(t);
      if (m && !sentUrl) { sentUrl = true; emit({ k: 'url', url: m[0] }); }
    };
    proc.stdout.on('data', feed); proc.stderr.on('data', feed);
    proc.stdin.on('error', () => {});
    const finish = (r) => { if (over) return; over = true; if (poll) clearInterval(poll); clearTimeout(timer); job = null; killTree(proc); resolve(r); };
    job.end = finish;
    // (when re-signing in on purpose the old session still looks valid, so wait for the sign-in itself to end)
    const poll = opts.force ? null : setInterval(async () => { const s = await status(); if (!over && s.loggedIn) finish({ ok: true }); }, 2000);
    const timer = setTimeout(() => finish({ ok: false, error: 'Sign-in took too long and was stopped. Press Sign in to try again.' }), 5 * 60 * 1000);
    proc.on('error', (e) => finish({ ok: false, error: e.message }));
    proc.on('close', async (code) => {
      if (over) return;
      const s = await status();
      if (s.loggedIn) return finish({ ok: true });
      const lines = tail.split('\n').map((l) => l.trim()).filter(Boolean);
      finish({ ok: false, error: code === 0 ? 'Sign-in did not complete. Press Sign in to try again.' : 'Sign-in did not finish' + (lines.length ? ': ' + lines.slice(-1)[0] : '.') });
    });
  });
}

function code(text) { if (job && job.kind === 'login' && job.proc.stdin.writable) { job.proc.stdin.write(String(text).trim() + '\n'); return true; } return false; }
function cancel() { if (job) { const j = job; killTree(j.proc); j.end({ ok: false, error: 'Cancelled.' }); } }

module.exports = { install, login, code, cancel, busy, status, INSTALL_CMD, installCmd };
