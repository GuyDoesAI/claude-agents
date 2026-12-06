// Voice input. A small native helper (native/dictate.swift) does the listening with Apple's own speech
// recognition, on the Mac when it can. This file starts it, relays its text to the window, and stops it.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { systemPreferences, shell } = require('electron');

const CANDIDATES = [path.join(__dirname, '..', '..', 'dictate'), path.join(__dirname, '..', 'native', 'build', 'dictate')];
const bin = () => CANDIDATES.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
const available = () => process.platform === 'darwin' && !!bin();

let proc = null;

const mic = () => { try { return systemPreferences.getMediaAccessStatus('microphone'); } catch { return 'unknown'; } };

function status() {
  return new Promise((resolve) => {
    const b = bin(); if (!b) return resolve({ available: false });
    execFile(b, ['--status'], { timeout: 5000 }, (err, out) => {
      let j = {}; try { j = JSON.parse(String(out).trim().split('\n').pop()); } catch {}
      resolve({ available: true, mic: mic(), speech: j.speech || 'unknown' });
    });
  });
}
function locales() {
  return new Promise((resolve) => {
    const b = bin(); if (!b) return resolve([]);
    execFile(b, ['--locales'], { timeout: 5000 }, (err, out) => { try { resolve(JSON.parse(String(out).trim()).locales || []); } catch { resolve([]); } });
  });
}

async function start({ lang, hints } = {}, emit) {
  const b = bin();
  if (!b) return { error: 'Voice input is not available in this build.', code: 'missing' };
  if (proc) return { error: 'Already listening.', code: 'busy' };
  // the microphone question is asked by the app itself, so macOS names Claude Agents in the prompt
  let m = mic();
  if (m === 'not-determined') { try { await systemPreferences.askForMediaAccess('microphone'); } catch {} m = mic(); }
  if (m === 'denied' || m === 'restricted') return { error: 'Microphone access is turned off for Claude Agents.', code: 'mic-denied' };
  const args = [];
  if (lang) args.push('--lang', String(lang));
  const hs = (hints || []).map((h) => String(h).replace(/[,\n]/g, ' ').trim()).filter(Boolean).slice(0, 40);
  if (hs.length) args.push('--hint', hs.join(','));
  const p = spawn(b, args, { stdio: ['pipe', 'pipe', 'pipe'] });
  proc = p;
  let buf = '', sawAny = false, ended = false, err = '';
  const end = (ev) => { if (ended) return; ended = true; emit(ev); };
  p.stdout.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let j; try { j = JSON.parse(line); } catch { continue; }
      sawAny = true;
      if (j.t === 'error') end({ k: 'error', code: j.code, msg: j.msg });
      else if (j.t === 'end') end({ k: 'end' });
      else emit({ k: j.t, text: j.text, v: j.v, onDevice: j.onDevice });
    }
  });
  p.stderr.on('data', (d) => { err = (err + d).slice(-400); });
  p.on('error', (e) => { proc = null; end({ k: 'error', code: 'failed', msg: e.message }); });
  p.on('exit', (code, sig) => {
    if (proc === p) proc = null;
    if (!ended) end(sawAny ? { k: 'end' } : { k: 'error', code: sig ? 'crashed' : 'failed', msg: 'Voice input stopped before it started.' + (err ? ' ' + err.trim() : '') });
  });
  p.stdin.on('error', () => {});
  return { ok: true };
}
const stop = () => { if (proc) { try { proc.stdin.write('stop\n'); } catch {} setTimeout(() => { if (proc) try { proc.kill('SIGTERM'); } catch {} }, 6000); } return { ok: true }; };
const cancel = () => { if (proc) { const p = proc; proc = null; try { p.stdin.write('cancel\n'); } catch {} setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, 500); } return { ok: true }; };
const openSettings = (which) => shell.openExternal('x-apple.systempreferences:com.apple.preference.security?' + (which === 'speech' ? 'Privacy_SpeechRecognition' : 'Privacy_Microphone'));

// transcribe an existing recording (used by the built-in self-test)
function transcribeFile(file, lang) {
  return new Promise((resolve) => {
    const b = bin(); if (!b) return resolve({ error: 'missing' });
    execFile(b, ['--file', file, ...(lang ? ['--lang', lang] : [])], { timeout: 60000 }, (err, out) => {
      const last = String(out).trim().split('\n').pop(); let j = {}; try { j = JSON.parse(last); } catch {}
      resolve(j.t === 'final' ? { text: j.text, onDevice: j.onDevice } : { error: j.msg || (err && err.message) || 'failed', code: j.code });
    });
  });
}
module.exports = { available, status, locales, start, stop, cancel, openSettings, transcribeFile };
