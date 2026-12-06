// API-key sign-in. The key is kept in the macOS Keychain, never in data.json and never sent to the window after it is saved.
// Works with: Anthropic API keys (sk-ant-api…), Claude Code long-lived tokens (sk-ant-oat…, from `claude setup-token`),
// and any Anthropic-compatible service or company gateway (give its web address and the key it issued).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { cleanEnv, findClaude } = require('./util');

// The key lives in the macOS Keychain under "Claude Agents API key", written and read through Apple's own `security`
// tool. That never shows a password prompt (the app itself never touches Keychain, so there is no "Safe Storage" pop-up),
// and it keeps working after the app is updated.
const SVC = 'Claude Agents API key', ACC = 'api-key', SEC = '/usr/bin/security';
const { execFileSync } = require('node:child_process');
let cache, loaded = false; // decrypted key, in memory only
const init = () => {};
const canEncrypt = () => process.platform === 'darwin' && fs.existsSync(SEC);

const read = (svc) => { try { return execFileSync(SEC, ['find-generic-password', '-s', svc, '-a', ACC, '-w'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 8000 }).toString().replace(/\n$/, '') || null; } catch { return null; } };
function load() {
  if (loaded) return cache;
  cache = read(SVC);
  if (!cache) { // a key saved when the app was still called "Claude Dev"
    const old = read('Claude Dev API key');
    if (old) { cache = old; try { put(old); execFileSync(SEC, ['delete-generic-password', '-s', 'Claude Dev API key', '-a', ACC], { stdio: 'ignore', timeout: 8000 }); } catch {} }
  }
  loaded = true; return cache;
}
function put(key) {
  if (!canEncrypt()) throw new Error('The Mac’s Keychain is not available, so the key cannot be stored safely.');
  try { execFileSync(SEC, ['add-generic-password', '-U', '-s', SVC, '-a', ACC, '-l', SVC, '-w', key], { stdio: 'ignore', timeout: 8000 }); }
  catch { throw new Error('The Keychain would not store the key.'); }
  cache = key; loaded = true;
}
function remove() { cache = null; loaded = true; try { execFileSync(SEC, ['delete-generic-password', '-s', SVC, '-a', ACC], { stdio: 'ignore', timeout: 8000 }); } catch {} }

const clean = (s) => String(s || '').trim().replace(/^["'`]+|["'`]+$/g, '').replace(/\s+/g, '');
const normBase = (b) => { b = String(b || '').trim().replace(/\/+$/, ''); if (!b) return ''; if (!/^https?:\/\//i.test(b)) b = 'https://' + b; return b.replace(/\/v1\/messages$/, '').replace(/\/v1$/, ''); };
const kindOf = (key, base) => (/^sk-ant-oat/.test(key) ? 'token' : base ? 'gateway' : 'api');

// environment variables Claude Code reads for each kind of key
function envFor(base, key, baseUrl) {
  const out = { ...base };
  if (!key) return out;
  const kind = kindOf(key, baseUrl);
  if (kind === 'token') out.CLAUDE_CODE_OAUTH_TOKEN = key;
  else if (kind === 'gateway') { out.ANTHROPIC_BASE_URL = baseUrl; out.ANTHROPIC_AUTH_TOKEN = key; out.ANTHROPIC_API_KEY = key; out.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1'; }
  else out.ANTHROPIC_API_KEY = key;
  return out;
}
function env(base, settings) {
  if (!settings || settings.provider !== 'apikey') return base;
  return envFor(base, load(), normBase(settings.apiKeyBase));
}

function status(settings) {
  const k = load(); const st = settings || {};
  return { has: !!k, hint: k ? '…' + k.slice(-4) : '', kind: k ? kindOf(k, normBase(st.apiKeyBase)) : '', base: normBase(st.apiKeyBase), model: st.apiKeyModel || '', secure: canEncrypt() };
}

// a tiny real request through Claude Code, so every kind of key is tested the way it will be used
function test({ key, base, model }) {
  return new Promise((resolve) => {
    const bin = findClaude(); if (!bin) return resolve({ ok: false, error: 'Claude Code is not installed yet.' });
    const args = ['-p', 'Reply with the single word OK.', '--output-format', 'json', '--max-turns', '1', '--setting-sources', 'project', '--disallowed-tools', 'Bash,Edit,Write,Read,WebFetch,WebSearch'];
    if (model) args.push('--model', model);
    const p = spawn(bin, args, { env: envFor(cleanEnv(), key, base), cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '', done = false;
    const end = (r) => { if (done) return; done = true; clearTimeout(t); try { p.kill(); } catch {} resolve(r); };
    const t = setTimeout(() => end({ ok: false, error: 'No answer after a minute. Check your internet connection and the web address (if you entered one).' }), 60000);
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => end({ ok: false, error: e.message }));
    p.on('close', () => {
      let j = null; try { j = JSON.parse(out); } catch {}
      if (j && !j.is_error && (j.result !== undefined)) return end({ ok: true });
      const raw = String((j && j.result) || err || out || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trim();
      let msg = 'That key did not work.';
      if (/401|invalid|authentication|api key|unauthor/i.test(raw)) msg = 'That key was not accepted. Check that you copied all of it, with nothing missing at the start or end.';
      else if (/403|permission|forbidden/i.test(raw)) msg = 'The key was recognised, but it is not allowed to use this. Check its permissions.';
      else if (/credit|billing|balance|quota|402/i.test(raw)) msg = 'The key works, but the account has no credit left. Add credit (billing) and try again.';
      else if (/404|not.?found|model/i.test(raw)) msg = 'The service answered, but did not know that model name. Check the model, or leave it empty.';
      else if (/ENOTFOUND|ECONNREFUSED|fetch failed|network|certificate|getaddrinfo/i.test(raw)) msg = 'Could not reach the service. Check your internet connection and the web address.';
      end({ ok: false, error: msg + (raw ? ' (' + raw.split('\n')[0].slice(0, 160).replace(/sk-[A-Za-z0-9_-]{6,}/g, 'sk-…') + ')' : '') });
    });
  });
}

// test, then keep. Nothing is stored unless the test passes.
async function save({ key, base, model }, settings) {
  key = clean(key); base = normBase(base); model = String(model || '').trim();
  if (!key) return { ok: false, error: 'Paste your key first.' };
  if (key.length < 20 || /^https?:/i.test(key)) return { ok: false, error: 'That does not look like a key. Keys are one long line of letters and numbers, often starting with “sk-”.' };
  if (!canEncrypt()) return { ok: false, error: 'The Mac’s Keychain is not available, so the key cannot be stored safely.' };
  const r = await test({ key, base, model });
  if (!r.ok) return r;
  put(key);
  return { ok: true, base, model, kind: kindOf(key, base) };
}

module.exports = { init, env, status, save, remove, normBase, load, test, envFor, put };
