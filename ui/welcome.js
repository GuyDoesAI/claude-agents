// ---------- first-run welcome ----------
// A short, skippable tour the first time the app opens. It ends by offering a few extra agents,
// and then the usual "connect your Claude account" step appears if that is still needed.
const W = { i: 0, picks: new Set(), dir: 1 };
const W_PICKS = ['writing-coach', 'language-tutor', 'interview-coach', 'research-analyst', 'meal-planner', 'fitness-coach'];

function wAvatars() {
  const list = [['✦', '#E5B582', 'Assistant'], ['📚', '#7AA2F7', 'Study Buddy'], ['💻', '#7BC47F', 'Software Engineer']];
  return h('div', { class: 'w-avs' }, list.map(([icon, color, name], i) => h('div', { class: 'w-av', style: `animation-delay:${i * 0.25}s` }, avatar({ name, icon, color }, 'xl'), h('span', {}, name))));
}
const MIC = () => { const d = document.createElement('div'); d.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>'; return d.firstChild; };

function wSlides() {
  return [
    { title: 'Meet your AI helpers', body: [h('p', {}, 'Claude Agents lets you keep several helpers, called agents, each good at something different. Three are ready for you right now.'), wAvatars(), h('p', { class: 'w-note' }, 'It runs on your own Claude account, so there is nothing to pay Claude Agents and no keys to copy.')] },
    { title: 'You set the guidelines', body: [h('p', {}, 'Every agent has a box of guidelines. It is not a message to send. It is how the agent should behave, every time.'),
      h('div', { class: 'w-mock' }, h('small', {}, 'Guidelines for Study Buddy'), h('div', {}, 'Explain things simply first. Quiz me before moving on. Be patient and never make me feel silly.')),
      h('p', { class: 'w-note' }, 'Change them any time with Edit. Each agent also remembers its own chats, so nothing gets mixed up.')] },
    { title: 'Talk, type or drop things in', body: [h('div', { class: 'w-tiles' },
      h('div', { class: 'w-tile' }, h('div', { class: 'ic' }, MIC()), h('b', {}, 'Dictate'), h('span', {}, 'Press the mic or ⌘⇧D and just talk. Your words appear as you speak.')),
      h('div', { class: 'w-tile' }, h('div', { class: 'ic' }, '+'), h('b', {}, 'Add things'), h('span', {}, 'Use + for a folder to work in, a file or an image. You can also drag them in.')),
      h('div', { class: 'w-tile' }, h('div', { class: 'ic' }, '🗂'), h('b', {}, 'Chats are saved'), h('span', {}, 'Pick an agent and its recent chats appear under it. Click one to continue.'))),
      h('p', { class: 'w-note' }, 'Anything that changes your files or runs a command asks you first, and risky ones are double-checked.')] },
    { title: 'Add a few more helpers?', body: [h('p', {}, 'Optional. Pick any you like. You can add more later from Templates.'), wPickGrid()] },
  ];
}
function wPickGrid() {
  const wrap = h('div', { class: 'w-picks' }, h('p', { class: 'w-note' }, 'Loading…'));
  window.cd.templatesList().then((d) => {
    wrap.textContent = '';
    W_PICKS.map((id) => d.items.find((t) => t.id === id)).filter(Boolean).forEach((t) => {
      const b = h('button', { class: 'w-pick' + (W.picks.has(t.id) ? ' on' : ''), onclick: () => { if (W.picks.has(t.id)) W.picks.delete(t.id); else W.picks.add(t.id); b.classList.toggle('on', W.picks.has(t.id)); wFoot(); } },
        avatar({ name: t.name, icon: t.icon, color: t.color }), h('span', {}, h('b', {}, t.name), h('small', {}, t.blurb)), h('i', {}, '✓'));
      wrap.append(b);
    });
  });
  return wrap;
}

function openWelcome() { W.i = 0; W.picks = new Set(); $('#welcome').hidden = false; wRender(); }
function wRender() {
  const root = $('#welcome .w-card'); const slides = wSlides(); const s = slides[W.i];
  root.textContent = '';
  const body = h('div', { class: 'w-body ' + (W.dir > 0 ? 'fwd' : 'back') }, h('h1', {}, s.title), s.body);
  const dots = h('div', { class: 'w-dots' }, slides.map((_, i) => h('i', { class: i === W.i ? 'on' : i < W.i ? 'past' : '' })));
  root.append(h('div', { class: 'w-logo' }, '✦'), body, dots, h('div', { class: 'w-foot', id: 'w-foot' }));
  wFoot();
}
function wFoot() {
  const f = $('#w-foot'); if (!f) return; f.textContent = '';
  const last = W.i === wSlides().length - 1;
  f.append(
    W.i === 0 ? h('button', { class: 'linkbtn', onclick: () => wFinish(false) }, 'Skip') : h('button', { class: 'linkbtn', onclick: () => { W.dir = -1; W.i--; wRender(); } }, '← Back'),
    last ? h('button', { class: 'pill lg', onclick: () => wFinish(true) }, W.picks.size ? `Add ${W.picks.size} and get started` : 'Get started')
         : h('button', { class: 'pill lg', onclick: () => { W.dir = 1; W.i++; wRender(); } }, W.i === 0 ? 'Show me around' : 'Next'));
}
async function wFinish(add) {
  if (add) for (const id of W.picks) await window.cd.templatesAdd(id);
  await setSetting({ welcomed: true });
  if (add && W.picks.size) await refreshAgents();
  const el = $('#welcome'); el.classList.add('leaving');
  setTimeout(() => { el.hidden = true; el.classList.remove('leaving'); if (!ready()) openSetup(); else focusInput(); }, 260);
}
document.addEventListener('keydown', (e) => {
  if ($('#welcome').hidden) return;
  if (e.key === 'Enter' && !(e.target && e.target.tagName === 'BUTTON')) { e.preventDefault(); const b = $('#w-foot .pill'); if (b) b.click(); }
  if (e.key === 'ArrowRight') { const b = $('#w-foot .pill'); if (b) b.click(); }
  if (e.key === 'ArrowLeft' && W.i > 0) { W.dir = -1; W.i--; wRender(); }
});
// runs once the page and its scripts are ready
(function boot() {
  if (!S.settings || !S.info) return setTimeout(boot, 60);
  if (S.settings.welcomed === false) openWelcome();
})();
