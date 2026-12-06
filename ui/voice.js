// ---------- voice input ----------
// Press the mic (or ⌘⇧D), talk, and your words appear in the box as you speak. ↵ finishes and sends.
const V = { state: 'idle', base: '', text: '', waiters: [], level: 0, onDevice: true };
const micBtn = $('#btn-mic');
const voiceActive = () => V.state === 'starting' || V.state === 'listening' || V.state === 'finishing';

function voiceUI() {
  micBtn.classList.toggle('rec', V.state === 'listening');
  micBtn.classList.toggle('wait', V.state === 'starting' || V.state === 'finishing');
  $('#composer').classList.toggle('dictating', voiceActive());
  micBtn.title = V.state === 'idle' ? 'Dictate (⌘⇧D)' : 'Done (⌘⇧D)';
  const keys = $('#composer .keys');
  if (keys) { if (!keys.dataset.was) keys.dataset.was = keys.textContent; keys.textContent = voiceActive() ? (V.state === 'starting' ? 'Starting the microphone…' : V.state === 'finishing' ? 'Finishing…' : 'Listening · ↵ send · Esc done') : keys.dataset.was; }
  if (V.state === 'idle') micBtn.style.removeProperty('--lv');
}
function voiceShow(text) {
  V.text = text;
  const sep = V.base && !/\s$/.test(V.base) && text ? ' ' : '';
  input.value = V.base + sep + text; autosize(); input.scrollTop = input.scrollHeight;
}
function voiceDone() {
  V.state = 'idle'; voiceUI();
  const ws = V.waiters; V.waiters = []; ws.forEach((r) => r());
}
async function voiceStart() {
  if (V.state !== 'idle') return;
  V.state = 'starting'; V.base = input.value; V.text = ''; voiceUI();
  const r = await window.cd.voiceStart({});
  if (r && r.error) { voiceDone(); voiceProblem(r.code, r.error); }
}
// finish and keep what was heard; resolves when the last words have landed
function voiceStop() {
  if (V.state === 'idle') return Promise.resolve();
  return new Promise((res) => {
    V.waiters.push(res);
    if (V.state !== 'finishing') { V.state = 'finishing'; voiceUI(); window.cd.voiceStop(); }
  });
}
function voiceCancel() { if (V.state !== 'idle') { window.cd.voiceCancel(); voiceDone(); } }
const voiceToggle = () => { if (V.state === 'idle') voiceStart(); else voiceStop(); };

async function voiceProblem(code, msg) {
  const which = code === 'speech-denied' ? 'speech' : 'mic';
  if (code === 'mic-denied' || code === 'speech-denied') {
    const what = which === 'speech' ? 'Speech Recognition' : 'Microphone';
    if (await confirmModal(what + ' is turned off', 'To dictate, Claude Agents needs ' + (which === 'speech' ? 'Speech Recognition' : 'the Microphone') + ' under System Settings › Privacy & Security. Turn on Claude Agents there, then press the mic again.', 'Open System Settings', 'Not now', false)) window.cd.voiceSettings(which);
    return;
  }
  toast(msg || 'Voice input stopped.');
}

window.cd.on('voice', (ev) => {
  if (V.state === 'idle' && ev.k !== 'error') return;
  if (ev.k === 'ready') { V.onDevice = ev.onDevice !== false; if (V.state === 'starting') V.state = 'listening'; voiceUI(); }
  else if (ev.k === 'level') { V.level = V.level * 0.5 + (ev.v || 0) * 0.5; micBtn.style.setProperty('--lv', V.level.toFixed(2)); }
  else if (ev.k === 'partial') { if (V.state !== 'idle') voiceShow(ev.text || ''); }
  else if (ev.k === 'final') { voiceShow(ev.text || ''); }
  else if (ev.k === 'end') { voiceDone(); focusInput(); input.setSelectionRange(input.value.length, input.value.length); }
  else if (ev.k === 'error') { const was = V.state; voiceDone(); if (was !== 'idle') voiceProblem(ev.code, ev.msg); }
});

micBtn.onclick = voiceToggle;
// typing while it listens means you want to edit: stop listening and leave the words as they are
input.addEventListener('beforeinput', (e) => { if (e.isTrusted && V.state === 'listening' && e.inputType !== 'insertCompositionText') voiceCancel(); });
document.addEventListener('keydown', (e) => {
  if (e.metaKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'd') { e.preventDefault(); if (S.info && S.info.voice) voiceToggle(); }
  else if (e.key === 'Escape' && voiceActive() && document.activeElement === input) { e.preventDefault(); e.stopPropagation(); voiceStop(); }
}, true);
window.addEventListener('beforeunload', () => voiceCancel());

// Settings card: language and permissions
function voiceCard() {
  const s = S.settings; const card = h('div', { class: 'card' }, h('h3', {}, 'Voice input'));
  if (!(S.info && S.info.voice)) { card.append(h('p', { class: 'note', style: 'margin:0' }, 'Voice input is not included in this build.')); return card; }
  const stat = h('p', { class: 'note', style: 'margin:0 0 10px;line-height:1.55' }, 'Checking…');
  const sel = h('select', { onchange: (e) => setSetting({ voiceLang: e.target.value }) }, h('option', { value: '' }, 'Same as my Mac'));
  const dn = (() => { try { return new Intl.DisplayNames([navigator.language], { type: 'language', languageDisplay: 'standard' }); } catch { return null; } })();
  window.cd.voiceLocales().then((l) => l.forEach((id) => { let name = id; try { name = dn ? dn.of(id.replace('_', '-')) : id; } catch {} sel.append(h('option', { value: id, selected: s.voiceLang === id }, name)); sel.value = s.voiceLang || ''; }));
  window.cd.voiceStatus().then((st) => {
    const word = { authorized: 'allowed', granted: 'allowed', denied: 'blocked', restricted: 'blocked', notDetermined: 'not asked yet', 'not-determined': 'not asked yet' };
    stat.textContent = '';
    stat.append('Microphone: ', h('b', {}, word[st.mic] || 'unknown'), '  ·  Speech recognition: ', h('b', {}, word[st.speech] || 'unknown'));
    if (st.mic === 'denied' || st.mic === 'restricted' || st.speech === 'denied' || st.speech === 'restricted')
      stat.append(h('div', { style: 'margin-top:8px' }, h('button', { class: 'pill ghost', onclick: () => window.cd.voiceSettings(st.speech === 'denied' || st.speech === 'restricted' ? 'speech' : 'mic') }, 'Open System Settings')));
  });
  card.append(h('p', { class: 'note', style: 'margin:-4px 0 10px;line-height:1.55' }, 'Press the mic next to the message box, or ⌘⇧D, and talk. Your words appear as you speak. Press ↵ to send, or Esc to stop and edit. Recognition is done by macOS, on your Mac when your language supports it. The microphone is only on while the mic button is lit.'),
    stat, h('div', { class: 'row2' }, h('span', {}, 'Language'), sel));
  return card;
}
function voiceInit() {
  const on = !!(S.info && S.info.voice);
  micBtn.hidden = !on;
}
(function wait() { if (S.info && S.info.agents) voiceInit(); else setTimeout(wait, 50); })();
