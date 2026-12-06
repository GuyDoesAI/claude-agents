'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
}

const THEMES = [
  { id: 'system', name: 'Match my Mac', bg: 'linear-gradient(90deg,#1C1F26 50%,#FAF8F4 50%)', fg: '#888', accent: '#E5B582' },
  { id: 'dark', name: 'Dark', bg: '#1C1F26', fg: '#ECEEF2', accent: '#E5B582' },
  { id: 'light', name: 'Light', bg: '#FAF8F4', fg: '#2B2A28', accent: '#B4690E' },
];
const COLORS = ['#E5B582', '#F2A65A', '#EE8B8B', '#F38BA8', '#CBA6F7', '#7AA2F7', '#88C0D0', '#8FD0A0', '#B8BB26', '#FABD2F', '#C9CED8', '#FF7A59'];
const ICONS = ['', '✦', '🔭', '🧠', '⚡️', '🛠', '📚', '🧪', '🎨', '💻', '🗂', '✍️', '🧭', '🌿', '🔥', '🪄', '🎯', '🛰', '🦊', '🐙', '🌙', '☀️', '🎧', '🧩'];
const BUILTIN = [['plugin', 'Find and add plugins, skills and connected apps'], ['new', 'Start a new conversation with this agent'], ['stop', 'Stop the current answer']];

const S = { skills: [], mcp: null, env: null, agents: [], settings: {}, activeId: null, live: {}, msgs: [], perms: [], busy: false, tab: 'agents', editing: null, stick: true, drafts: {}, unread: new Set(), info: {}, systemDark: true, narrow: false };

// ---------- helpers ----------
const agentById = (id) => S.agents.find((a) => a.id === id);
const active = () => agentById(S.activeId);
const initial = (a) => a.icon || (a.name.trim()[0] || '?').toUpperCase();
function avatar(a, cls = '') { return h('div', { class: 'avatar ' + cls, style: `--c:${a.color}` }, initial(a)); }
let toastTimer;
function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2200); }
function confirmModal(title, text, ok = 'Delete') {
  return new Promise((res) => {
    $('#modal-title').textContent = title; $('#modal-text').textContent = text; $('#modal-ok').textContent = ok;
    const m = $('#modal'); m.hidden = false;
    const done = (v) => { m.hidden = true; $('#modal-ok').onclick = $('#modal-cancel').onclick = null; document.removeEventListener('keydown', key, true); res(v); };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(false); } else if (e.key === 'Enter') { e.preventDefault(); done(true); } };
    document.addEventListener('keydown', key, true);
    $('#modal-ok').onclick = () => done(true); $('#modal-cancel').onclick = () => done(false);
    $('#modal-cancel').focus();
  });
}

// ---------- appearance ----------
function applySettings() {
  const s = S.settings, b = document.body;
  const theme = s.theme === 'system' ? (S.systemDark ? 'dark' : 'light') : s.theme;
  b.dataset.theme = theme; b.dataset.density = s.density; b.dataset.motion = s.motion; b.classList.toggle('show-steps', !!s.showSteps); try { if (S.agents && S.agents.length && typeof renderBar === 'function') renderBar(); } catch {} $$('.stepsopt input').forEach((c) => { c.checked = !!s.showSteps; }); b.classList.toggle('show-steps', !!s.showSteps);
  const root = document.documentElement.style;
  root.setProperty('--fs', s.fontSize + 'px');
  root.setProperty('--sw', Math.max(200, Math.min(460, +s.sidebarWidth || 252)) + 'px');
  const custom = String(s.customFont || '').replace(/[^\w ,"'-]/g, '');
  root.setProperty('--font', s.font === 'mono' ? 'var(--mono)' : s.font === 'serif' ? 'var(--serif)' : s.font === 'custom' && custom ? `${custom}, -apple-system, sans-serif` : '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", sans-serif');
  b.classList.toggle('collapsed', !!s.sidebarCollapsed || S.narrow);
  window.cd.themeBg(s.theme);
}
const setSetting = (patch) => { Object.assign(S.settings, patch); applySettings(); return window.cd.setSettings(patch); };
function cycleTheme() { const i = THEMES.findIndex((t) => t.id === S.settings.theme); setSetting({ theme: THEMES[(i + 1) % THEMES.length].id }); toast('Theme: ' + THEMES.find((t) => t.id === S.settings.theme).name); }

// ---------- sidebar ----------
function renderSidebar() {
  const list = $('#agent-list');
  const old = new Map($$('.agent', list).map((n) => [n.dataset.id, n]));
  list.textContent = '';
  S.agents.forEach((a, i) => {
    const live = S.live[a.id] || {};
    const sub = live.perms && live.perms.length ? 'Needs your OK' : live.busy ? 'Working…' : (a.cwd ? a.cwd.replace(/\/$/, '').split('/').pop() : modelName(a.model));
    const dot = h('span', { class: 'dot ' + (live.perms && live.perms.length ? 'ask' : live.busy ? 'busy' : S.unread.has(a.id) ? 'unread' : '') });
    const row = h('div', { class: 'agent' + (a.id === S.activeId ? ' active' : ''), 'data-id': a.id, draggable: 'true', style: old.has(a.id) ? 'animation:none' : `animation-delay:${i * 40}ms`, title: `⌘${i + 1}` },
      avatar(a), h('div', { class: 'nmwrap', title: a.name }, h('span', { class: 'nm' }, a.name), h('span', { class: 'sub' }, sub)), dot,
      h('button', { class: 'more', title: 'More', onclick: (e) => { e.stopPropagation(); contextMenu(a, e.clientX, e.clientY); } }, '⋯'));
    row.addEventListener('click', () => selectAgent(a.id));
    row.addEventListener('contextmenu', (e) => { e.preventDefault(); contextMenu(a, e.clientX, e.clientY); });
    list.append(row);
    if (a.id === S.activeId) list.append(chatsUnder(a, shownFor === a.id));
  });
  shownFor = S.activeId;
  enableDrag(list, '.agent', 'data-id');
}

async function deleteChatAsk(a, c) {
  if (!(await confirmModal('Delete this chat?', '“' + c.title + '” will be deleted for good. This can’t be undone.', 'Delete'))) return;
  const wasOpen = a.chatId === c.id;
  const ok = await window.cd.chatsDelete(a.id, c.id);
  if (!ok) return toast('Stop the agent first, then delete this chat.');
  await refreshAgents(); if (wasOpen && a.id === S.activeId) selectAgent(a.id, true);
}
// the active agent's recent chats, right under it in the sidebar
let shownFor = null;
function chatsUnder(a, already) {
  const all = (a.chats || []).filter((c) => !c.archived && c.count > 0)
    .sort((x, y) => (y.pinned ? 1 : 0) - (x.pinned ? 1 : 0) || y.updated - x.updated);
  const shown = all.slice(0, 6);
  if (a.chatId && !shown.some((c) => c.id === a.chatId)) { const cur = all.find((c) => c.id === a.chatId); if (cur) shown.splice(5, 1, cur); }
  if (!all.length) return h('div', {});
  const inner = h('div', { class: 'chats-in' },
    shown.map((c) => h('div', { class: 'chat-item' + (c.id === a.chatId ? ' on' : ''), role: 'button', tabindex: '0', title: c.title, onclick: () => switchChat(a.id, c.id), oncontextmenu: (e) => { e.preventDefault(); deleteChatAsk(a, c); } },
      c.pinned ? h('span', { class: 'pin' }, '📌') : null, h('span', { class: 'ct' }, c.title),
      h('button', { class: 'chat-del', title: 'Delete this chat', 'aria-label': 'Delete this chat', onclick: (e) => { e.stopPropagation(); deleteChatAsk(a, c); } }, '✕'))),
    h('button', { class: 'chat-more', onclick: openHistory }, all.length > shown.length ? 'All chats (' + all.length + ')…' : 'Search chats…'));
  return h('div', { class: 'chats' + (already ? ' still' : '') }, inner);
}
async function switchChat(agentId, chatId) {
  const a = agentById(agentId);
  if (a && a.chatId === chatId) return focusInput();
  if (a) { a.chatId = chatId; renderSidebar(); }              // highlight at once, no waiting
  const r = await window.cd.chatsOpen(agentId, chatId);
  if (r && r.error) { toast(r.error); return refreshAgents(); }
  await refreshAgents(); selectAgent(agentId, true);
}

function enableDrag(container, sel, attr) {
  let drag = null;
  $$(sel, container).forEach((row) => {
    row.addEventListener('dragstart', (e) => { drag = row; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
    row.addEventListener('dragend', () => { row.classList.remove('dragging'); $$(sel, container).forEach((r) => r.classList.remove('over')); drag = null; });
    row.addEventListener('dragover', (e) => { if (drag && drag !== row) { e.preventDefault(); $$(sel, container).forEach((r) => r.classList.toggle('over', r === row)); } });
    row.addEventListener('drop', (e) => {
      e.preventDefault();
      if (!drag || drag === row) return;
      const ids = $$(sel, container).map((r) => r.getAttribute(attr));
      const from = ids.indexOf(drag.getAttribute(attr)); ids.splice(from, 1);
      ids.splice(ids.indexOf(row.getAttribute(attr)), 0, drag.getAttribute(attr));
      S.agents = ids.map(agentById); renderSidebar(); if (S.settings && $('#settings').classList.contains('shown')) renderSettings(); window.cd.reorder(ids);
    });
  });
}

function contextMenu(a, x, y) {
  closeCtx();
  const item = (label, fn, cls) => h('button', { class: cls || '', onclick: () => { closeCtx(); fn(); } }, label);
  const m = h('div', { class: 'ctx', id: 'ctx', style: `left:${Math.min(x, innerWidth - 190)}px;top:${Math.min(y, innerHeight - 190)}px` },
    item('Edit…', () => openSettings('agents', a.id)), item('Duplicate', async () => { const c = await window.cd.duplicateAgent(a.id); toast('Duplicated'); }),
    item('New conversation', async () => { await window.cd.clear(a.id); if (a.id === S.activeId) selectAgent(a.id, true); }),
    item('Delete…', () => deleteAgent(a), 'del'));
  document.body.append(m);
  setTimeout(() => document.addEventListener('mousedown', closeCtx, { once: true }), 0);
}
const closeCtx = () => { const c = $('#ctx'); if (c) c.remove(); };

async function deleteAgent(a) {
  if (S.agents.length <= 1) return toast('Keep at least one agent.');
  if (!(await confirmModal(`Delete “${a.name}”?`, 'Its conversation history and settings will be removed. This cannot be undone.'))) return;
  const r = await window.cd.deleteAgent(a.id);
  if (r && r.error) return toast(r.error);
  if (S.activeId === a.id) await selectAgent(S.agents.find((x) => x.id !== a.id).id);
  if (S.editing && S.editing.id === a.id) S.editing = null;
  renderSettings(); toast('Deleted');
}

// ---------- conversation ----------
async function selectAgent(id, force) {
  if (!id || (id === S.activeId && !force)) { if (id === S.activeId) focusInput(); return; }
  if (typeof voiceCancel === 'function') voiceCancel();
  if (S.activeId) S.drafts[S.activeId] = $('#input').value;
  S.activeId = id; S.unread.delete(id);
  const data = await window.cd.load(id);
  if (S.activeId !== id) return;
  S.msgs = data ? data.messages : []; S.perms = data ? data.perms : []; S.busy = data ? data.busy : false;
  S.live[id] = { busy: S.busy, perms: S.perms };
  const a = active();
  renderTop(); renderSidebar(); renderMessages(true);
  $('#input').value = S.drafts[id] || ''; autosize(); updateBusy();
  closeSettings(); focusInput();
  window.cd.skills(id).then((l) => { if (S.activeId === id) S.skills = l; });
  document.title = a ? `${a.name} — Claude Agents` : 'Claude Agents';
}

const chatTitle = (a) => { const c = (a.chats || []).find((x) => x.id === a.chatId); return c && c.count ? c.title : 'New chat'; };
function renderTop() {
  const a = active(); if (!a) return;
  const t = $('#top-agent'); t.textContent = '';
  t.replaceWith(Object.assign(h('div', { id: 'top-agent', class: 'no-drag' }, avatar(a), h('span', { class: 't' }, a.name), h('span', { class: 's' }, chatTitle(a))), {}));
  renderBar();
}

function renderMessages(animate) {
  const box = $('#messages'); box.textContent = '';
  if (animate) { box.classList.remove('switching'); void box.offsetWidth; box.classList.add('switching'); }
  const a = active();
  if (!S.msgs.length) {
    box.append(h('div', { class: 'empty' }, avatar(a), h('h2', {}, a.name),
      h('div', {}, a.instructions.trim() ? 'Its guidelines are set. Type a message below to start.' : 'No guidelines yet. Press Edit to describe how this agent should behave.'),
      (a.starters || []).length ? h('div', { class: 'starters' }, a.starters.map((st) => h('button', { class: 'starter', onclick: () => { input.value = st.prompt; autosize(); focusInput(); input.setSelectionRange(input.value.length, input.value.length); } }, h('b', {}, st.label), h('span', {}, st.prompt.trim())))) : null,
      h('div', { class: 'chips' }, a.commands.map((c) => h('button', { class: 'chip', onclick: () => { $('#input').value = '/' + c.name + ' '; autosize(); focusInput(); } }, '/' + c.name)))));
  } else S.msgs.forEach((m) => box.append(msgNode(m)));
  renderPerms(); renderRecs(); scrollEnd(true);
}

function msgNode(m) {
  const a = active();
  if (m.role === 'user') return h('div', { class: 'msg user', 'data-id': m.id }, m.text,
    m.attach && m.attach.length ? h('div', { class: 'att' }, m.attach.map((x) => h('span', { class: 'achip' }, (x.kind === 'image' ? '🖼 ' : '📎 ') + x.name))) : null);
  const n = h('div', { class: 'msg assistant' + (m.status === 'working' ? ' streaming' : ''), 'data-id': m.id },
    h('div', { class: 'who' }, avatar(a), a.name));
  (m.blocks || []).forEach((b, i) => n.append(blockNode(b, i)));
  stepsBox(n, m);
  if (m.status === 'working' && !(m.blocks || []).length) n.append(waitNode());
  if (m.status === 'done') addActions(n, m);
  return n;
}
// what the agent did (commands, files, searches) stays out of sight; a small checkbox shows it
function stepsBox(n, m) {
  const count = (m.blocks || []).filter((b) => b && b.type === 'tool').length;
  let box = $('.stepsopt', n);
  if (!count) return box && box.remove();
  if (!box) {
    box = h('label', { class: 'stepsopt', title: 'Show or hide what the agent did' }, h('input', { type: 'checkbox', checked: !!S.settings.showSteps, onchange: (e) => setSetting({ showSteps: e.target.checked }) }), h('span', {}));
    $('.who', n).append(box);
  }
  $('span', box).textContent = 'Show steps (' + count + ')';
}
const waitNode = () => h('div', { class: 'thinking wait' }, h('i'), h('i'), h('i'), 'Working…');

function blockNode(b, i) {
  if (b.type === 'text') { const d = h('div', { class: 'md', 'data-i': i }); d._raw = b.text; d.innerHTML = renderMarkdown(b.text); return d; }
  if (b.type === 'thinking') return b.done ? h('div', { 'data-i': i, hidden: true }) : h('div', { class: 'thinking', 'data-i': i }, h('i'), h('i'), h('i'), 'Thinking…');
  if (b.type === 'error') return h('div', { class: 'err', 'data-i': i }, b.text);
  if (b.type === 'tool') return toolNode(b, i);
  return h('div', { 'data-i': i });
}
const STATUS = { preparing: '', pending: 'queued', checking: 'checking safety', awaiting: 'needs your OK', running: 'running', done: 'done', error: 'failed', denied: 'denied' };
function toolNode(b, i) {
  const n = h('div', { class: 'tool ' + b.status, 'data-i': i });
  n.append(h('div', { class: 'row', onclick: () => n.classList.toggle('open') }, h('span', { class: 'name' }, b.name === 'Bash' ? 'Terminal' : b.name), h('span', { class: 'sum' }, b.summary || ''), h('span', { class: 'st' }, STATUS[b.status] || '')),
    h('div', { class: 'body' }, h('pre', {}, toolBody(b))));
  return n;
}
function toolBody(b) {
  const inp = b.input && Object.keys(b.input).length ? (b.input.command ? '$ ' + b.input.command : JSON.stringify(b.input, null, 1)) : '';
  return inp + (b.result ? '\n\n' + b.result : '');
}
const EXT = { js: 'js', javascript: 'js', jsx: 'jsx', ts: 'ts', typescript: 'ts', tsx: 'tsx', py: 'py', python: 'py', rb: 'rb', ruby: 'rb', go: 'go', rs: 'rs', rust: 'rs', java: 'java', kt: 'kt', kotlin: 'kt', swift: 'swift', c: 'c', h: 'h', cpp: 'cpp', cs: 'cs', php: 'php', html: 'html', css: 'css', scss: 'scss', json: 'json', yaml: 'yml', yml: 'yml', toml: 'toml', xml: 'xml', sql: 'sql', md: 'md', markdown: 'md', sh: 'sh', bash: 'sh', zsh: 'sh', shell: 'sh', lua: 'lua', r: 'r', dart: 'dart', vue: 'vue', svelte: 'svelte', diff: 'diff', patch: 'patch', txt: 'txt', text: 'txt', dockerfile: 'Dockerfile', makefile: 'Makefile' };
const SHELLY = /^(bash|sh|zsh|shell|console|terminal|cmd|powershell|output|log|text|txt)$/;
const blockName = (el, n) => el.dataset.name || ('snippet' + (n ? '-' + n : '') + '.' + (EXT[el.dataset.lang] || 'txt'));
async function saveBlock(el, btn) {
  const r = await window.cd.codeSave({ id: S.activeId, name: blockName(el), content: el.querySelector('code').textContent });
  if (r && r.ok) { btn.textContent = 'Saved'; setTimeout(() => (btn.textContent = 'Save'), 1400); toast('Saved to ' + tildePath(r.path)); } else if (r && r.error) toast(r.error);
}
// every code block in a reply that looks like a file (named, or a real language, not a shell command)
function fileBlocks(node) {
  const out = []; let n = 0;
  node.querySelectorAll('.code').forEach((el) => { const named = !!el.dataset.name; if (!named && (SHELLY.test(el.dataset.lang) || !el.dataset.lang)) return; n++; out.push({ el, name: blockName(el, n) }); });
  return out;
}
function filesChanged(m) {
  const map = new Map();
  for (const b of m.blocks || []) {
    if (!b || b.type !== 'tool' || !['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(b.name) || ['error', 'denied'].includes(b.status)) continue;
    const p = b.input && (b.input.file_path || b.input.notebook_path); if (!p) continue;
    const f = map.get(p) || { path: p, created: false, parts: [] };
    if (b.name === 'Write') { f.created = true; f.parts.push({ w: b.input.content || '' }); } else if (b.name === 'MultiEdit') (b.input.edits || []).forEach((e) => f.parts.push({ o: e.old_string, n: e.new_string })); else f.parts.push({ o: b.input.old_string, n: b.input.new_string || b.input.new_source });
    map.set(p, f);
  }
  return [...map.values()];
}
function filesCard(m) {
  const list = filesChanged(m); if (!list.length) return null;
  const id = S.activeId; const base = (p) => p.split('/').pop(); const dir = (p) => tildePath(p.replace(/\/[^/]*$/, ''));
  const say = (r, ok) => { if (r && r.error) toast(r.error); else if (r && ok) toast(ok); };
  const rows = list.map((f) => {
    const diff = h('div', { class: 'fdiff md', hidden: true });
    const show = () => {
      if (!diff.hidden) { diff.hidden = true; return; }
      const txt = f.parts.map((x) => x.w !== undefined ? (x.w.length > 6000 ? x.w.slice(0, 6000) + '\n…' : x.w) : '- ' + String(x.o || '').split('\n').join('\n- ') + '\n+ ' + String(x.n || '').split('\n').join('\n+ ')).join('\n\n');
      const lang = f.parts.some((x) => x.w !== undefined) ? (/\.([A-Za-z0-9]+)$/.exec(f.path) || [])[1] || '' : 'diff';
      diff.innerHTML = renderMarkdown('```' + lang + '\n' + txt.replace(/```/g, '`\u200b``') + '\n```'); diff.hidden = false;
    };
    return h('div', { class: 'frow' }, h('div', { class: 'fl' }, h('span', { class: 'fn' }, base(f.path)), h('span', { class: 'fd', title: f.path }, dir(f.path)), h('span', { class: 'ftag ' + (f.created ? 'new' : '') }, f.created ? 'created' : 'edited')),
      h('div', { class: 'fa' },
        h('button', { class: 'cbtn', onclick: async () => say(await window.cd.fileOpen(id, f.path)) }, 'Open'),
        h('button', { class: 'cbtn', onclick: async () => say(await window.cd.fileReveal(id, f.path)) }, 'Show'),
        h('button', { class: 'cbtn', onclick: async () => { const r = await window.cd.fileRead(id, f.path); if (r.error) toast(r.error); else { navigator.clipboard.writeText(r.text); toast('Copied ' + base(f.path)); } } }, 'Copy'),
        h('button', { class: 'cbtn', onclick: show }, f.created ? 'View' : 'Changes')), diff);
  });
  return h('div', { class: 'fchanged' }, h('div', { class: 'fhead' }, h('b', {}, (list.length === 1 ? '1 file' : list.length + ' files') + ' changed'), h('span', { class: 'sp' }),
    list.length > 1 ? h('button', { class: 'cbtn', onclick: async () => { const r = await window.cd.fileCopyOut(id, list.map((f) => f.path)); if (r && r.ok) toast('Copied ' + r.count + ' files to ' + tildePath(r.dir)); else if (r && r.error) toast(r.error); } }, 'Save copies…') : null,
    h('button', { class: 'cbtn', onclick: () => { navigator.clipboard.writeText(list.map((f) => f.path).join('\n')); toast('Paths copied'); } }, 'Copy paths')), rows);
}
function addActions(n, m) {
  const text = (m.blocks || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n\n').trim();
  if (n.querySelector('.acts')) return;
  const card = filesCard(m); const fb = fileBlocks(n);
  if (!text && !card) return;
  if (card) n.append(card);
  const acts = h('div', { class: 'who acts', style: 'animation: slideUp .3s var(--ease) both' },
    text ? h('button', { class: 'chip', onclick: () => { navigator.clipboard.writeText(text); toast('Copied'); } }, 'Copy') : null,
    fb.length > 1 ? h('button', { class: 'chip', onclick: async () => { const r = await window.cd.codeSaveMany({ id: S.activeId, files: fb.map((x) => ({ name: x.name, content: x.el.querySelector('code').textContent })) }); if (r && r.ok) toast('Saved ' + r.count + ' files to ' + tildePath(r.dir)); else if (r && r.error) toast(r.error); } }, 'Save ' + fb.length + ' files…') : null,
    m.seconds ? h('span', {}, m.seconds + 's') : null);
  n.append(acts);
}

function msgEl(id) { return $(`#messages [data-id="${id}"]`); }
let raf = 0; const dirty = new Set();
function renderDirty() { raf = 0; for (const d of dirty) { d.innerHTML = renderMarkdown(d._raw); } dirty.clear(); scrollEnd(); }

function onEvent({ agentId, ...ev }) {
  const live = S.live[agentId] = S.live[agentId] || {};
  if (ev.k === 'status') { live.busy = ev.busy; live.perms = ev.perms; }
  if (ev.k === 'perm') { live.perms = [...(live.perms || []).filter((p) => p.id !== ev.perm.id), ev.perm]; }
  if (ev.k === 'permDone') { live.perms = (live.perms || []).filter((p) => p.id !== ev.id); }
  if (ev.k === 'unread') { if (ev.unread && agentId !== S.activeId) S.unread.add(agentId); else if (agentId === S.activeId) S.unread.delete(agentId); }
  if (['status', 'perm', 'permDone', 'unread'].includes(ev.k) || (ev.k === 'msgStatus')) renderSidebar();
  if (agentId !== S.activeId) { if (ev.k === 'msgStatus') S.unread.add(agentId), renderSidebar(); return; }

  if (ev.k === 'status') { S.busy = ev.busy; S.perms = ev.perms; updateBusy(); renderPerms(); }
  else if (ev.k === 'perm') { S.perms = live.perms; renderPerms(); scrollEnd(); }
  else if (ev.k === 'permDone') { const card = $(`.allow[data-id="${CSS.escape(ev.id)}"]`); S.perms = live.perms; if (card) { card.classList.add('leaving'); setTimeout(() => card.remove(), 260); } }
  else if (ev.k === 'msg') {
    if ($('.empty')) $('#messages').textContent = '';
    S.msgs.push(ev.msg); const n = msgNode(ev.msg); $('#messages').insertBefore(n, $('#perms')); S.stick = true; scrollEnd(true);
  } else if (ev.k === 'block') {
    const m = S.msgs.find((x) => x.id === ev.msgId), n = msgEl(ev.msgId); if (!m || !n) return;
    m.blocks[ev.index] = ev.block; const w = $('.wait', n); if (w) w.remove();
    n.append(blockNode(ev.block, ev.index)); stepsBox(n, m); scrollEnd();
  } else if (ev.k === 'text') {
    const m = S.msgs.find((x) => x.id === ev.msgId), n = msgEl(ev.msgId); if (!m || !n) return;
    m.blocks[ev.index].text += ev.t; const d = $(`[data-i="${ev.index}"]`, n); if (d) { d._raw = m.blocks[ev.index].text; dirty.add(d); if (!raf) raf = requestAnimationFrame(renderDirty); }
  } else if (ev.k === 'patch') {
    const m = S.msgs.find((x) => x.id === ev.msgId), n = msgEl(ev.msgId); if (!m || !n) return;
    Object.assign(m.blocks[ev.index], ev.patch); const old = $(`[data-i="${ev.index}"]`, n); const b = m.blocks[ev.index];
    if (old && b.type !== 'text') old.replaceWith(Object.assign(blockNode(b, ev.index), {}));
    if (b.type === 'tool') { const nn = $(`[data-i="${ev.index}"]`, n); if (old && old.classList.contains('open')) nn.classList.add('open'); }
    scrollEnd();
  } else if (ev.k === 'msgStatus') {
    const m = S.msgs.find((x) => x.id === ev.msgId), n = msgEl(ev.msgId); if (!m) return;
    m.status = ev.status; if (ev.seconds) m.seconds = ev.seconds;
    if (n) { n.classList.remove('streaming'); const w = $('.wait', n); if (w) w.remove(); addActions(n, m); }
    dirty.forEach((d) => { d.innerHTML = renderMarkdown(d._raw); }); dirty.clear(); scrollEnd();
  }
}

function permCard(p) {
  const a = active();
  const act = (allow, opts) => window.cd.perm(S.activeId, p.id, allow, opts);
  const card = h('div', { class: 'allow ' + p.kind + (p.warn ? ' warn' : ''), 'data-id': p.id });
  if (p.kind === 'question') {
    const picked = {};
    card.append(h('h4', {}, a.name + ' has a question'));
    (p.questions || []).forEach((q) => {
      const other = h('input', { type: 'text', class: 'other', placeholder: 'Or type your own answer…', oninput: () => { picked[q.question] = other.value.trim() ? new Set([other.value.trim()]) : new Set(); $$('.opt', box).forEach((b) => b.classList.remove('on')); } });
      const box = h('div', { class: 'opts' });
      (q.options || []).forEach((o) => box.append(h('button', { class: 'opt', onclick: (e) => {
        const set = picked[q.question] = q.multiSelect ? (picked[q.question] || new Set()) : new Set();
        if (!q.multiSelect) { $$('.opt', box).forEach((b) => b.classList.remove('on')); other.value = ''; }
        if (set.has(o.label) && q.multiSelect) { set.delete(o.label); e.currentTarget.classList.remove('on'); } else { set.add(o.label); e.currentTarget.classList.add('on'); }
      } }, h('b', {}, o.label), o.description ? h('span', {}, o.description) : null)));
      card.append(h('div', { class: 'q' }, q.header ? h('span', { class: 'chip' }, q.header) : null, h('div', { class: 'qt' }, q.question), box, other));
    });
    card.append(h('div', { class: 'btns' }, h('button', { class: 'pill', onclick: () => {
      const answers = {};
      for (const q of p.questions || []) answers[q.question] = [...(picked[q.question] || [])].join(', ');
      if (Object.values(answers).some((v) => !v)) return toast('Pick an answer for each question.');
      act(true, { answers });
    } }, 'Send answers'), h('button', { class: 'pill ghost', onclick: () => act(false) }, 'Skip')));
    return card;
  }
  card.append(h('h4', {}, p.title), h('div', { class: 'by' }, p.kind === 'plan' ? `${a.name} made a plan` : `${a.name} wants to do this${p.note ? ' — ' + p.note : ''}`));
  if (p.explain) card.append(h('div', { class: 'explain' }, p.explain));
  if (p.detail) card.append(h('pre', {}, p.detail));
  const btns = h('div', { class: 'btns' });
  if (p.kind === 'plan') btns.append(h('button', { class: 'pill', onclick: () => act(true) }, 'Approve plan'), h('button', { class: 'pill ghost', onclick: () => act(false) }, 'Keep planning'));
  else {
    btns.append(h('button', { class: 'pill', onclick: () => act(true) }, 'Allow once'));
    if (p.suggest) btns.append(h('button', { class: 'pill ghost', title: p.suggest.label, onclick: () => act(true, { always: true }) }, 'Always allow'));
    btns.append(h('button', { class: 'pill ghost', onclick: () => act(false) }, 'Deny'));
  }
  card.append(btns);
  if (p.suggest) card.append(h('div', { class: 'scope' }, '“Always allow” means: ' + p.suggest.label.replace(/^Always allow /, '') + '. You can undo this in the agent’s settings.'));
  return card;
}

function renderPerms() {
  let box = $('#perms');
  if (!box) { box = h('div', { id: 'perms', style: 'display:flex;flex-direction:column;gap:12px' }); $('#messages').append(box); }
  const have = new Set($$('.allow', box).map((n) => n.dataset.id));
  for (const p of S.perms) if (!have.has(p.id)) box.append(permCard(p));
  for (const n of $$('.allow', box)) if (!S.perms.some((p) => p.id === n.dataset.id)) n.remove();
}

function scrollEnd(force) {
  const c = $('#chat');
  if (force || S.stick) requestAnimationFrame(() => { c.scrollTop = c.scrollHeight; });
}
$('#chat').addEventListener('scroll', () => { const c = $('#chat'); S.stick = c.scrollHeight - c.scrollTop - c.clientHeight < 90; });
$('#messages').addEventListener('click', (e) => {
  const link = e.target.closest('a[data-ext]'); if (link) { e.preventDefault(); window.cd.openExternal(link.href); }
  const copy = e.target.closest('.cbtn.copy'); if (copy) { navigator.clipboard.writeText(copy.closest('.code').querySelector('code').textContent); copy.textContent = 'Copied'; setTimeout(() => (copy.textContent = 'Copy'), 1200); }
  const save = e.target.closest('.cbtn.save'); if (save) saveBlock(save.closest('.code'), save);
});

// ---------- composer ----------
const input = $('#input');
function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 220) + 'px'; }
function focusInput() { input.focus(); }
function updateBusy() {
  $('#btn-stop').hidden = !S.busy; $('#btn-send').disabled = S.busy; input.placeholder = S.busy ? 'Working… (Stop with ⌘.)' : `Message ${active() ? active().name : ''}…`;
}
async function send() {
  const text = input.value.trim(); const a = active(); const att = attOf(a.id);
  if ((!text && !att.images.length && !att.files.length) || S.busy) return;
  const m = /^\/(\w+)\s*([\s\S]*)$/.exec(text);
  if (m && m[1] === 'new') { input.value = ''; autosize(); await window.cd.clear(a.id); return selectAgent(a.id, true); }
  if (m && (m[1] === 'plugin' || m[1] === 'plugins')) { input.value = ''; autosize(); hideSlash(); return openAddons(m[2].replace(/^(add|install|search|find)\s+/i, '').trim(), 'discover'); }
  if (m && m[1] === 'stop') { input.value = ''; return window.cd.stop(a.id); }
  input.value = ''; autosize(); hideSlash();
  const r = await window.cd.send(a.id, text, { images: att.images, files: att.files });
  if (r && r.error) { input.value = text; autosize(); if (!r.setup) toast(r.error); }
  else { S.att[a.id] = { images: [], files: [] }; renderAttached(); }
}
$('#btn-send').onclick = async () => { if (typeof voiceActive === 'function' && voiceActive()) await voiceStop(); send(); };

// ---------- saved chats ----------
const dayBucket = (ts) => { const sod = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); const diff = Math.round((sod(new Date()) - sod(new Date(ts))) / 86400000); return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : diff < 8 ? 'Previous 7 days' : 'Older'; };
const when = (ts) => new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' · ' + new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
let hist = { q: '', scope: 'this', t: 0 };
async function openHistory() { hist = { q: '', scope: 'this', t: 0 }; $('#history').hidden = false; await renderHistory(); setTimeout(() => { const i = $('#history .h-search'); if (i) i.focus(); }, 50); }
function closeHistory() { $('#history').hidden = true; focusInput(); }
async function openChat(agentId, chatId) {
  const r = await window.cd.chatsOpen(agentId, chatId);
  if (r && r.error) return toast(r.error);
  closeHistory(); await refreshAgents(); selectAgent(agentId, true);
}
async function renderHistory() {
  const card = $('#history .addons-card'); const a = active(); card.textContent = '';
  const list = h('div', {});
  const search = h('input', { type: 'text', class: 'h-search', placeholder: 'Search your chats…', value: hist.q, spellcheck: 'false', oninput: (e) => { hist.q = e.target.value; clearTimeout(hist.t); hist.t = setTimeout(renderList, 150); } });
  card.append(h('div', { class: 'addons-head' }, h('h2', {}, 'Chats'), h('button', { class: 'icon-btn', title: 'Close', onclick: closeHistory }, '✕')),
    h('p', { class: 'ap-note', style: 'margin:0' }, 'Every chat is saved automatically. Pick one to continue it.'),
    h('div', { class: 'h-tools' }, search, seg([['this', 'This agent'], ['all', 'All agents']], hist.scope, (v) => { hist.scope = v; renderList(); })), list);

  async function renderList() {
    list.textContent = '';
    const q = hist.q.trim();
    if (q) {
      let res = await window.cd.chatsSearch(q);
      if (hist.scope === 'this') res = res.filter((r) => r.agentId === a.id);
      if (!res.length) return list.append(h('div', { class: 'ap-empty' }, 'No chats match “' + q + '”.'));
      res.forEach((r) => list.append(h('div', { class: 'crow' }, h('button', { class: 'main', onclick: () => openChat(r.agentId, r.chatId) },
        h('b', {}, r.title), h('span', {}, (hist.scope === 'all' ? r.agentName + ' · ' : '') + when(r.updated) + (r.snippet ? ' · ' + r.snippet : ''))))));
      return;
    }
    const ags = hist.scope === 'all' ? S.agents : [a];
    let items = [];
    for (const ag of ags) { const cs = await window.cd.chatsList(ag.id); cs.forEach((c) => items.push({ ...c, agentId: ag.id, agentName: ag.name })); }
    items = items.filter((c) => c.count > 0);
    if (!items.length) return list.append(h('div', { class: 'ap-empty' }, 'No saved chats yet. Start talking and they will appear here.'));
    items.sort((x, y) => y.updated - x.updated);
    const groups = new Map();
    const put = (k, c) => { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); };
    items.forEach((c) => put(c.archived ? 'Archived' : c.pinned ? 'Pinned' : dayBucket(c.updated), c));
    for (const k of ['Pinned', 'Today', 'Yesterday', 'Previous 7 days', 'Older', 'Archived']) {
      const g = groups.get(k); if (!g) continue;
      const rows = h('div', {}, g.map(chatRow));
      if (k === 'Archived') list.append(h('details', {}, h('summary', { class: 'h-head', style: 'cursor:pointer' }, 'Archived (' + g.length + ')'), rows));
      else list.append(h('div', { class: 'h-head' }, k), rows);
    }
  }
  function chatRow(c) {
    const row = h('div', { class: 'crow' + (c.active && c.agentId === a.id ? ' on' : '') });
    const act = async (fn) => { await fn(); await refreshAgents(); renderList(); };
    const title = h('b', {}, c.title);
    const main = h('button', { class: 'main', onclick: () => openChat(c.agentId, c.id) }, title,
      h('span', {}, (hist.scope === 'all' ? c.agentName + ' · ' : '') + when(c.updated) + ' · ' + c.count + (c.count === 1 ? ' message' : ' messages') + (c.preview ? ' · ' + c.preview : '')));
    const rename = () => {
      const inp = h('input', { type: 'text', class: 'rn', value: c.title });
      const done = async (save) => { if (save && inp.value.trim() && inp.value.trim() !== c.title) await act(() => window.cd.chatsPatch(c.agentId, c.id, { title: inp.value })); else renderList(); };
      inp.onkeydown = (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
      inp.onblur = () => done(true);
      main.replaceWith(inp); inp.focus(); inp.select();
    };
    row.append(main, h('div', { class: 'acts2' },
      h('button', { title: c.pinned ? 'Unpin' : 'Pin to the top', onclick: () => act(() => window.cd.chatsPatch(c.agentId, c.id, { pinned: !c.pinned })) }, c.pinned ? '📍' : '📌'),
      h('button', { title: 'Rename', onclick: rename }, '✎'),
      h('button', { title: c.archived ? 'Move out of the archive' : 'Archive (keeps it, tucks it away)', onclick: () => act(() => window.cd.chatsPatch(c.agentId, c.id, { archived: !c.archived })) }, c.archived ? '📤' : '📦'),
      h('button', { title: 'Save as a Markdown file', onclick: async () => { const r = await window.cd.chatsExport(c.agentId, c.id); if (r && r.error) toast(r.error); else if (r && r.ok) toast('Saved'); } }, '⤓'),
      h('button', { title: 'Delete', onclick: async () => {
        if (!(await confirmModal('Delete this chat?', '“' + c.title + '” will be deleted for good. This can’t be undone.', 'Delete'))) return;
        const ok = await window.cd.chatsDelete(c.agentId, c.id);
        if (!ok) return toast('Stop the agent first, then delete this chat.');
        await refreshAgents(); if (c.agentId === S.activeId && c.active) selectAgent(S.activeId, true); renderList();
      } }, '🗑')));
    return row;
  }
  await renderList();
}
document.addEventListener('keydown', (e) => {
  if (e.metaKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'y') { e.preventDefault(); if ($('#history').hidden) openHistory(); else closeHistory(); }
  if (e.key === 'Escape' && !$('#history').hidden) closeHistory();
});
$('#history').addEventListener('mousedown', (e) => { if (e.target === $('#history')) closeHistory(); });

// ---- the bar: a + menu on the left, model and thinking level underneath ----
S.att = {};
const attOf = (id) => (S.att[id] = S.att[id] || { images: [], files: [] });
const tildePath = (p) => (p || '').replace(/^\/Users\/[^/]+/, '~');
const modelName = (v) => (v ? ((MODELS_MAIN.find((x) => x[0] === v) || MODELS_SPECIFIC.find((x) => x[0] === v) || [0, v])[1]) : 'Default model');
const effortName = (v) => (EFFORT_LEVELS.find((x) => x[0] === (v || '')) || EFFORT_LEVELS[0])[1];
function renderBar() {
  const a = active(); if (!a) return;
  const local = S.settings.provider === 'ollama';
  const forced = S.settings.provider === 'apikey' && S.settings.apiKeyModel;
  $('#pick-model').textContent = (local ? 'Local model' : forced ? S.settings.apiKeyModel : modelName(a.model)) + ' ▾'; $('#pick-model').disabled = local || !!forced;
  $('#pick-effort').hidden = local; $('#pick-effort').textContent = 'Thinking: ' + effortName(a.effort) + ' ▾';
  $('#hint-cwd').textContent = '📁 ' + (a.cwd ? tildePath(a.cwd) : '~ (home folder)');
  renderAttached();
}
async function patchActive(patch) { const a = active(); const r = await window.cd.patchAgent(a.id, patch); if (r) { Object.assign(a, r); renderSidebar(); renderTop && renderTop(); renderBar(); } return r; }

const pop = $('#pop');
let popOpen = null;
function closePop() { pop.hidden = true; popOpen = null; }
function openPop(anchor, build) {
  popOpen = { anchor, build };
  pop.textContent = ''; build(pop); pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + 'px';
  pop.style.bottom = (window.innerHeight - r.top + 8) + 'px';
}
const rebuildPop = () => popOpen && openPop(popOpen.anchor, popOpen.build);
const pitem = (title, sub, on, fn) => h('button', { class: 'pi' + (on ? ' on' : ''), onclick: fn }, h('b', {}, title), sub ? h('span', {}, sub) : null);
document.addEventListener('mousedown', (e) => { if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('#btn-plus, .pk')) closePop(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { closePop(); focusInput(); } });

function addImage(file) {
  const a = active(); const att = attOf(a.id);
  const types = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
  if (!types.includes(file.type)) return toast('That image type isn’t supported. Use PNG, JPEG, GIF or WebP.');
  if (file.size > 5 * 1024 * 1024) return toast('That image is over 5 MB. Try a smaller one.');
  if (att.images.length >= 5) return toast('You can add up to 5 images at a time.');
  const fr = new FileReader();
  fr.onload = () => { const url = String(fr.result); att.images.push({ name: file.name || 'pasted image', media: file.type, data: url.slice(url.indexOf(',') + 1), thumb: url }); renderAttached(); };
  fr.readAsDataURL(file);
}
function renderAttached() {
  const a = active(); const box = $('#attached'); if (!a) return; box.textContent = '';
  const att = attOf(a.id);
  att.images.forEach((im, i) => box.append(h('div', { class: 'achip img' }, h('img', { src: im.thumb || ('data:' + im.media + ';base64,' + im.data) }), h('span', {}, im.name), h('button', { title: 'Remove', onclick: () => { att.images.splice(i, 1); renderAttached(); } }, '✕'))));
  att.files.forEach((f, i) => box.append(h('div', { class: 'achip' }, '📎 ', h('span', {}, f.name), h('button', { title: 'Remove', onclick: () => { att.files.splice(i, 1); renderAttached(); } }, '✕'))));
}
async function pickAttach(kind) {
  closePop();
  const r = await window.cd.attachPick(kind); const att = attOf(active().id);
  if (kind === 'image') for (const it of r.items) { if (att.images.length < 5) att.images.push({ ...it, thumb: 'data:' + it.media + ';base64,' + it.data }); }
  else r.items.forEach((it) => { if (!att.files.some((f) => f.path === it.path)) att.files.push(it); });
  if (r.skipped) toast(kind === 'image' ? 'Some images were skipped (PNG, JPEG, GIF or WebP under 5 MB only).' : 'Some files couldn’t be added.');
  renderAttached(); focusInput();
}
async function useFolder(p) { await patchActive({ cwd: p }); toast(p ? 'Working in ' + tildePath(p) : 'Working in your home folder'); focusInput(); }
function plusMenu(view = 'menu') {
  openPop($('#btn-plus'), (box) => {
    if (view === 'folder') {
      const name = h('input', { type: 'text', placeholder: 'Folder name, e.g. My project', spellcheck: 'false' });
      const go = async () => { const r = await window.cd.createFolder(name.value); if (r.error) return toast(r.error); if (r.canceled) return; closePop(); useFolder(r.path); };
      name.onkeydown = (e) => { if (e.key === 'Enter') go(); };
      box.append(h('div', { class: 'ph' }, 'New folder for this agent'), h('div', { class: 'pform' }, name, h('button', { class: 'pill', onclick: go }, 'Choose where…')),
        h('div', { class: 'pn' }, 'You pick where it goes next. The agent will work inside it.'));
      setTimeout(() => name.focus(), 0); return;
    }
    const a = active();
    box.append(...[pitem('Choose a folder to work in…', a.cwd ? tildePath(a.cwd) : 'Now: your home folder', false, async () => { closePop(); const p = await window.cd.chooseFolder(); if (p) useFolder(p); }),
      pitem('Create a new folder…', 'Make an empty folder for it to work in', false, () => plusMenu('folder')),
      a.cwd ? pitem('Use your home folder', 'Stop using a specific folder', false, () => { closePop(); useFolder(''); }) : null,
      h('div', { class: 'pdiv' }),
      pitem('Add a file…', 'The agent can read it', false, () => pickAttach('file')),
      pitem('Add an image…', 'PNG, JPEG, GIF or WebP under 5 MB', false, () => pickAttach('image'))].filter(Boolean));
  });
}
$('#btn-plus').onclick = () => { if (!pop.hidden && popOpen && popOpen.anchor === $('#btn-plus')) closePop(); else plusMenu(); };
$('#hint-cwd').onclick = () => { if (!pop.hidden && popOpen && popOpen.anchor === $('#hint-cwd')) closePop(); else openPop($('#hint-cwd'), (box) => { const a = active();
  box.append(...[pitem('Choose a folder to work in…', a.cwd ? tildePath(a.cwd) : 'Now: your home folder', false, async () => { closePop(); const p = await window.cd.chooseFolder(); if (p) useFolder(p); }),
    pitem('Create a new folder…', 'Make an empty folder for it to work in', false, () => { plusMenu('folder'); }), a.cwd ? pitem('Use your home folder', '', false, () => { closePop(); useFolder(''); }) : null,
    ...(a.cwd && a.cwd.trim() ? [['finder', 'Show in Finder'], ['terminal', 'Open in Terminal'], ['editor', 'Open in your code editor']].map(([k, l]) => pitem(l, '', false, async () => { closePop(); const r = await window.cd.folderOpen(S.activeId, k); if (r && r.error) toast(r.error); })) : [])].filter(Boolean)); }); };

let moreModels = false;
$('#pick-model').onclick = () => { if (!pop.hidden && popOpen && popOpen.anchor === $('#pick-model')) return closePop();
  openPop($('#pick-model'), (box) => {
    const a = active();
    MODELS_MAIN.forEach(([v, l]) => box.append(pitem(v ? l : 'Default model', v ? '' : 'Whatever your Claude Code is set to', (a.model || '') === v, () => { closePop(); patchActive({ model: v }); })));
    box.append(h('div', { class: 'pdiv' }), h('button', { class: 'pi link', onclick: () => { moreModels = !moreModels; rebuildPop(); } }, h('b', {}, moreModels ? 'Hide specific options' : 'Specific options…')));
    if (moreModels) {
      MODELS_SPECIFIC.forEach(([v, l, d]) => box.append(pitem(l, d, a.model === v, () => { closePop(); patchActive({ model: v }); })));
      const own = h('input', { type: 'text', placeholder: 'Exact model id', spellcheck: 'false' });
      const use = () => { const v = own.value.trim(); if (v) { closePop(); patchActive({ model: v }); } };
      own.onkeydown = (e) => { if (e.key === 'Enter') use(); };
      box.append(h('div', { class: 'pform' }, own, h('button', { class: 'pill ghost', onclick: use }, 'Use')));
    }
  }); };
$('#pick-effort').onclick = () => { if (!pop.hidden && popOpen && popOpen.anchor === $('#pick-effort')) return closePop();
  openPop($('#pick-effort'), (box) => {
    const a = active();
    box.append(h('div', { class: 'ph' }, 'Thinking level'));
    EFFORT_LEVELS.forEach(([v, l]) => box.append(pitem(l, EFFORT_INFO[v], (a.effort || '') === v, () => { closePop(); patchActive({ effort: v }); })));
  }); };

// paste or drop images and files onto the bar
input.addEventListener('paste', (e) => { const fs = [...(e.clipboardData ? e.clipboardData.files : [])].filter((f) => f.type.startsWith('image/')); if (fs.length) { e.preventDefault(); fs.forEach(addImage); } });
const compEl = $('#composer');
compEl.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); compEl.classList.add('drop'); } });
compEl.addEventListener('dragleave', () => compEl.classList.remove('drop'));
compEl.addEventListener('drop', (e) => {
  e.preventDefault(); compEl.classList.remove('drop');
  const att = attOf(active().id);
  for (const f of [...e.dataTransfer.files]) {
    if (f.type.startsWith('image/')) addImage(f);
    else { const p = window.cd.pathFor(f); if (p && !att.files.some((x) => x.path === p)) att.files.push({ name: f.name, path: p }); }
  }
  renderAttached();
});
$('#btn-stop').onclick = () => window.cd.stop(S.activeId);
$('#btn-clear').onclick = async () => { await window.cd.clear(S.activeId); selectAgent(S.activeId, true); };
$('#btn-edit').onclick = () => openSettings('agents', S.activeId);

let slashItems = [], slashSel = 0;
function slashFor(value) {
  if (!/^\/[\w:.-]*$/.test(value)) return [];
  const q = value.slice(1).toLowerCase();
  const own = active().commands.map((c) => ({ name: c.name, desc: c.prompt, tag: 'command' }));
  const built = BUILTIN.map(([name, desc]) => ({ name, desc, tag: 'app' }));
  // skills are not listed here: Claude uses them on its own, and /plugin shows what is installed
  return [...built, ...own].filter((c) => c.name.toLowerCase().includes(q)).sort((x, y) => (x.name.toLowerCase().startsWith(q) ? 0 : 1) - (y.name.toLowerCase().startsWith(q) ? 0 : 1));
}
function showSlash() {
  slashItems = slashFor(input.value); const box = $('#slash');
  if (!slashItems.length) return hideSlash();
  slashSel = Math.min(slashSel, slashItems.length - 1);
  box.hidden = false; box.textContent = '';
  slashItems.forEach((c, i) => box.append(h('div', { class: 'it' + (i === slashSel ? ' sel' : ''), onmousedown: (e) => { e.preventDefault(); pickSlash(i); } }, h('b', {}, '/' + c.name), h('span', {}, c.desc))));
}
const hideSlash = () => { $('#slash').hidden = true; slashItems = []; };
function pickSlash(i) { input.value = '/' + slashItems[i].name + ' '; hideSlash(); autosize(); focusInput(); }
input.addEventListener('input', () => { autosize(); slashSel = 0; showSlash(); });
input.addEventListener('keydown', (e) => {
  if (!$('#slash').hidden && slashItems.length) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); slashSel = (slashSel + (e.key === 'ArrowDown' ? 1 : -1) + slashItems.length) % slashItems.length; return showSlash(); }
    if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && input.value.trim() !== '/' + slashItems[slashSel].name)) { e.preventDefault(); return pickSlash(slashSel); }
    if (e.key === 'Escape') { e.preventDefault(); return hideSlash(); }
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (typeof voiceActive === 'function' && voiceActive()) voiceStop().then(send); else send(); }
});

// ---------- palette ----------
let palSel = 0, palItems = [];
function openPalette() {
  $('#palette').hidden = false; const i = $('#pal-input'); i.value = ''; palSel = Math.max(0, S.agents.findIndex((a) => a.id === S.activeId)); drawPalette(); i.focus();
}
function drawPalette() {
  const q = $('#pal-input').value.toLowerCase().trim(); const list = $('#pal-list'); list.textContent = '';
  palItems = S.agents.map((a, i) => ({ a, i })).filter(({ a }) => !q || a.name.toLowerCase().includes(q));
  palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
  palItems.forEach(({ a, i }, n) => list.append(h('div', { class: 'pal-it' + (n === palSel ? ' sel' : ''), onmousedown: () => pickPalette(n) }, avatar(a), a.name, h('span', { class: 'k' }, i < 9 ? '⌘' + (i + 1) : ''))));
}
function pickPalette(n) { const it = palItems[n]; closePalette(); if (it) selectAgent(it.a.id); }
const closePalette = () => { $('#palette').hidden = true; focusInput(); };
$('#pal-input').addEventListener('input', () => { palSel = 0; drawPalette(); });
$('#pal-input').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return closePalette();
  if (e.key === 'Enter') return pickPalette(palSel);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); palSel = (palSel + (e.key === 'ArrowDown' ? 1 : -1) + palItems.length) % palItems.length; drawPalette(); }
});
$('#palette').addEventListener('mousedown', (e) => { if (e.target.id === 'palette') closePalette(); });

// ---------- settings ----------
const settingsEl = $('#settings');
function openSettings(tab = S.tab, agentId) {
  S.tab = tab;
  if (tab === 'agents') S.editing = agentId ? JSON.parse(JSON.stringify(agentById(agentId))) : null;
  settingsEl.classList.add('shown'); document.body.classList.add('settings-open'); settingsEl.setAttribute('aria-hidden', 'false'); renderSettings();
}
function closeSettings() { if (!document.body.classList.contains('settings-open')) return; document.body.classList.remove('settings-open'); settingsEl.classList.remove('shown'); settingsEl.setAttribute('aria-hidden', 'true'); S.editing = null; focusInput(); }
$('#btn-settings').onclick = () => openSettings('agents');
$('#set-close').onclick = closeSettings;
$('#btn-add').onclick = addAgent;
function addAgent() {
  S.tab = 'agents';
  S.editing = { id: null, name: '', icon: '', color: COLORS[S.agents.length % COLORS.length], instructions: '', model: '', cwd: '', mode: 'default', allow: [], disabledServers: [], commands: [] };
  settingsEl.classList.add('shown'); document.body.classList.add('settings-open'); renderSettings(); setTimeout(() => $('#f-name') && $('#f-name').focus(), 520);
}
$$('.set-nav [data-tab]').forEach((b) => b.addEventListener('click', () => { S.tab = b.dataset.tab; S.editing = null; renderSettings(); }));

function renderSettings() {
  $$('.set-nav [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === S.tab));
  const body = $('#set-body'); body.textContent = '';
  const view = { agents: S.editing ? agentEditor : agentList, chats: chatsTab, addons: addonsTab, account, safety, appearance, keys, advanced }[S.tab]();
  body.append(view);
}

function agentList() {
  const box = h('div', {}, h('h2', {}, 'Agents'), h('p', { class: 'lead' }, 'Each agent has its own brief, folder, tools and conversation. Drag to reorder.'));
  const card = h('div', { class: 'card', id: 'alist' });
  S.agents.forEach((a) => card.append(h('div', { class: 'agent-row', draggable: 'true', 'data-id': a.id }, avatar(a), h('span', { class: 'nm' }, a.name),
    h('button', { class: 'pill ghost', onclick: () => { S.editing = JSON.parse(JSON.stringify(a)); renderSettings(); } }, 'Edit'),
    h('button', { class: 'pill ghost', onclick: async () => { await window.cd.duplicateAgent(a.id); toast('Duplicated'); } }, 'Duplicate'),
    h('button', { class: 'pill ghost', onclick: () => deleteAgent(a) }, 'Delete'))));
  box.append(card, h('button', { class: 'pill', onclick: addAgent }, '+ Add agent'));
  setTimeout(() => enableDrag(card, '.agent-row', 'data-id'), 0);
  return box;
}

function seg(options, value, onpick) {
  const el = h('div', { class: 'seg' });
  options.forEach(([v, label]) => el.append(h('button', { class: v === value ? 'on' : '', onclick: () => { $$('button', el).forEach((b) => b.classList.remove('on')); el.children[options.findIndex((o) => o[0] === v)].classList.add('on'); onpick(v); } }, label)));
  return el;
}

const MODELS_MAIN = [['', 'Default (your Claude Code default)'], ['claude-sonnet-5-5', 'Sonnet 5.5'], ['claude-opus-5-5', 'Opus 5.5'], ['claude-fable-5-2', 'Fable 5.2']];
const MODELS_SPECIFIC = [['claude-haiku-5-5', 'Haiku 5.5', 'Fastest and cheapest'], ['claude-sonnet-5-5[1m]', 'Sonnet 5.5, 1M context', 'Reads very long documents'], ['claude-opus-5-5[1m]', 'Opus 5.5, 1M context', 'Most capable with long input'],
  ['sonnet', 'Latest Sonnet', 'Updates automatically'], ['opus', 'Latest Opus', 'Updates automatically'], ['haiku', 'Latest Haiku', 'Updates automatically']];
const EFFORT_LEVELS = [['', 'Default'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['xhigh', 'Extra high'], ['max', 'Max']];
const EFFORT_INFO = { '': 'Uses your Claude Code default.', low: 'Quick answers with little thinking. Cheapest and fastest.', medium: 'A balance of speed and care.', high: 'Thinks carefully before answering. Good for most hard work.', xhigh: 'Thinks very hard. Slower and uses more of your plan.', max: 'The deepest thinking available. Slowest and uses the most of your plan.' };

function agentEditor() {
  const e = S.editing, isNew = !e.id;
  const swWrap = h('div', { class: 'swatches' }), icWrap = h('div', { class: 'icons' });
  const drawSw = () => { swWrap.textContent = ''; COLORS.forEach((c) => swWrap.append(h('button', { class: 'sw' + (c === e.color ? ' on' : ''), style: `background:${c}`, onclick: () => { e.color = c; drawSw(); drawPrev(); } }))); };
  const drawIc = () => { icWrap.textContent = ''; ICONS.forEach((i) => icWrap.append(h('button', { class: 'ic' + (i === e.icon ? ' on' : ''), onclick: () => { e.icon = i; drawIc(); drawPrev(); } }, i || 'Aa'))); };
  const prev = h('div', {}); const drawPrev = () => { prev.textContent = ''; prev.append(avatar({ ...e, name: e.name || '?' })); };
  drawSw(); drawIc(); drawPrev();

  // the three main models, plus a "Specific options" button for exact versions and ids
  const MAIN = MODELS_MAIN, SPECIFIC = MODELS_SPECIFIC;
  const modelSel = h('select', { id: 'f-model' });
  const specific = h('div', { class: 'specific', hidden: true });
  const drawModel = () => {
    modelSel.textContent = '';
    const opts = MAIN.slice(); if (e.model && !MAIN.some(([v]) => v === e.model)) opts.push([e.model, (SPECIFIC.find(([v]) => v === e.model) || [0, e.model])[1]]);
    opts.forEach(([v, l]) => modelSel.append(h('option', { value: v }, l))); modelSel.value = e.model || '';
    specific.textContent = '';
    SPECIFIC.forEach(([v, l, d]) => specific.append(h('button', { class: 'opt' + (e.model === v ? ' on' : ''), onclick: () => { e.model = v; drawModel(); } }, h('b', {}, l), h('span', {}, d))));
    const own = h('input', { type: 'text', placeholder: 'Exact model id, e.g. claude-opus-5-5', spellcheck: 'false' });
    specific.append(h('div', { class: 'own' }, own, h('button', { class: 'pill ghost', onclick: () => { const v = own.value.trim().replace(/[^\w.\[\]:-]/g, ''); if (!v) return; e.model = v; drawModel(); } }, 'Use this id')));
  };
  modelSel.onchange = () => { e.model = modelSel.value; drawModel(); };
  drawModel();
  const moreBtn = h('button', { class: 'linkbtn', style: 'margin-top:8px', onclick: () => { specific.hidden = !specific.hidden; moreBtn.textContent = specific.hidden ? 'Specific options…' : 'Hide specific options'; } }, 'Specific options…');
  const EFFORT = EFFORT_LEVELS;
  const effortNote = h('p', { class: 'note', style: 'margin:6px 0 0' });
  const EFFORT_TEXT = EFFORT_INFO;
  const showEffort = () => { effortNote.textContent = EFFORT_TEXT[e.effort || '']; };
  const effortSeg = seg(EFFORT, e.effort || '', (v) => { e.effort = v; showEffort(); }); showEffort();

  const modeSel = h('select', { onchange: (ev) => { e.mode = ev.target.value; } }, [['default', 'Ask me before it changes anything (recommended)'], ['acceptEdits', 'Accept file changes automatically, ask about everything else'], ['plan', 'Plan only: it can look around but changes nothing']].map(([v, l]) => h('option', { value: v }, l)));
  modeSel.value = e.mode || 'default';
  const rulesBox = h('div', {});
  const drawRules = () => {
    rulesBox.textContent = '';
    if (!(e.allow || []).length) rulesBox.append(h('p', { class: 'note', style: 'margin:0' }, 'Nothing yet. When Claude asks for permission, choose “Always allow” and it will be listed here.'));
    (e.allow || []).forEach((r) => rulesBox.append(h('div', { class: 'row2' }, h('div', { class: 'l' }, 'Allowed: ' + r.label), h('button', { class: 'pill ghost', onclick: async () => { e.allow = await window.cd.removeRule(e.id, r.id); drawRules(); } }, 'Remove'))));
  };
  drawRules();
  const connBox = h('div', {});
  const drawConn = () => {
    connBox.textContent = '';
    if (!S.mcp) return connBox.append(h('p', { class: 'note', style: 'margin:0' }, 'Loading your connectors…'));
    if (!S.mcp.servers.length) return connBox.append(h('p', { class: 'note', style: 'margin:0' }, 'No connectors found. Add some in Settings → Connectors.'));
    S.mcp.servers.forEach((sv) => {
      const on = !(e.disabledServers || []).includes(sv.name);
      connBox.append(h('div', { class: 'row2' }, h('span', { class: 'sd ' + sv.state }), h('div', { class: 'l' }, sv.name.replace(/^claude\.ai /, ''), h('small', {}, sv.source === 'account' ? 'Account connector' : sv.source === 'plugin' ? 'From a plugin' : 'Added by you')),
        h('input', { type: 'checkbox', class: 'switch', checked: on, onchange: (ev) => { const set = new Set(e.disabledServers || []); if (ev.target.checked) set.delete(sv.name); else set.add(sv.name); e.disabledServers = [...set]; } })));
    });
  };
  if (S.mcp) drawConn(); else { drawConn(); loadMcp().then(drawConn); }

  const cmdBox = h('div', {});
  const drawCmds = () => {
    cmdBox.textContent = '';
    e.commands.forEach((c, i) => cmdBox.append(h('div', { class: 'cmd-row' },
      h('input', { type: 'text', placeholder: 'name', value: c.name, oninput: (ev) => { c.name = ev.target.value.replace(/^\/+/, '').replace(/[^\w-]/g, ''); } }),
      h('textarea', { placeholder: 'The prompt it sends. Use $ARGUMENTS where typed text should go.', value: c.prompt, oninput: (ev) => { c.prompt = ev.target.value; } }),
      h('button', { class: 'x', title: 'Remove', onclick: () => { e.commands.splice(i, 1); drawCmds(); } }, '✕'))));
    cmdBox.append(h('button', { class: 'pill ghost', onclick: () => { e.commands.push({ name: '', prompt: '' }); drawCmds(); } }, '+ Add command'));
  };
  drawCmds();

  const cwd = h('input', { type: 'text', id: 'f-cwd', placeholder: '~ (your home folder)', value: e.cwd, oninput: (ev) => { e.cwd = ev.target.value; } });
  const instr = h('textarea', { class: 'big', id: 'f-instr', placeholder: 'Example:\nYou are a friendly study buddy for high-school chemistry. Explain things simply, use everyday examples, and quiz me after each topic. Never just give homework answers; help me work them out.', value: e.instructions, oninput: (ev) => { e.instructions = ev.target.value; } });

  const save = async () => {
    if (!e.name.trim()) { toast('Give the agent a name.'); return $('#f-name').focus(); }
    const r = await window.cd.saveAgent(e);
    if (r && r.id) { S.editing = null; toast(isNew ? 'Agent added' : 'Saved'); await refreshAgents(); if (isNew) { closeSettings(); selectAgent(r.id); } else { renderSettings(); if (r.id === S.activeId) renderTop(); } }
  };
  return h('div', {},
    h('h2', {}, isNew ? 'Add agent' : 'Edit agent'), h('p', { class: 'lead' }, 'Set up who this agent is and how it behaves. You chat with it afterwards in the message box.'),
    h('div', { class: 'card' },
      h('div', { class: 'row2' }, prev, h('label', { class: 'f', style: 'flex:1;margin:0' }, h('span', {}, 'Name'), h('input', { type: 'text', id: 'f-name', maxlength: '40', placeholder: 'e.g. Research', value: e.name, oninput: (ev) => { e.name = ev.target.value; drawPrev(); } }))),
      h('label', { class: 'f' }, h('span', {}, 'Colour'), swWrap), h('label', { class: 'f', style: 'margin:0' }, h('span', {}, 'Icon'), icWrap)),
    h('div', { class: 'card' }, h('h3', {}, 'Instructions'),
      h('p', { class: 'note', style: 'margin:-4px 0 10px;line-height:1.5' }, 'This is not a message to send. These are the agent’s guidelines: its role, tone and rules, like a job description. It follows them in every conversation, and you can change them any time. To ask it something, use the message box in the chat.'),
      h('label', { class: 'f', style: 'margin:0' }, h('span', {}, 'How should this agent behave?'), instr)),
    h('div', { class: 'card' }, h('h3', {}, 'Model and folder'),
      h('label', { class: 'f' }, h('span', {}, 'Model'), modelSel), moreBtn, specific,
      h('div', { style: 'margin:16px 0 14px' }, h('div', { class: 'note', style: 'margin:0 0 6px' }, 'Thinking level'), effortSeg, effortNote),
      h('label', { class: 'f', style: 'margin:0' }, h('span', {}, 'Working directory'), h('div', { style: 'display:flex;gap:8px' }, cwd, h('button', { class: 'pill ghost', onclick: async () => { const p = await window.cd.chooseFolder(); if (p) { e.cwd = p; cwd.value = p; } } }, 'Choose…')))),
    h('div', { class: 'card' }, h('h3', {}, 'Permissions'), h('p', { class: 'note', style: 'margin-top:-4px' }, 'This agent can use everything Claude Code can. Terminal commands are checked by a safety reviewer, and you are only asked about ones that look risky. Other changes show a card with Allow once, Always allow or Deny.'),
      h('label', { class: 'f' }, h('span', {}, 'How careful should it be?'), modeSel), h('h3', { style: 'font-size:.9em;margin:14px 0 6px' }, 'Remembered permissions'), rulesBox),
    h('div', { class: 'card' }, h('h3', {}, 'Connectors for this agent'), h('p', { class: 'note', style: 'margin-top:-4px' }, 'Turn off any connector this agent should not use.'), connBox),
    h('div', { class: 'card' }, h('h3', {}, 'Add-ons'), h('p', { class: 'note', style: 'margin-top:-4px' }, isNew ? 'As soon as you add this agent, Claude Agents reads its instructions and recommends the best add-ons (skills, plugins, connected apps) for it.' : 'Get fresh recommendations based on this agent’s current instructions, or browse everything.'),
      h('div', { class: 'actions', style: 'margin:0' }, !isNew ? h('button', { class: 'pill ghost', onclick: async () => { await window.cd.saveAgent(e); await refreshAgents(); window.cd.recsRun(e.id); closeSettings(); selectAgent(e.id, true); } }, 'Recommend add-ons') : null, h('button', { class: 'pill ghost', onclick: () => { closeSettings(); openAddons('', 'discover'); } }, 'Browse add-ons'))),
    h('div', { class: 'card' }, h('h3', {}, 'Slash commands'), h('p', { class: 'note', style: 'margin-top:-4px' }, 'A short name plus a prompt. Type / in this agent’s input to use them.'), cmdBox),
    h('div', { class: 'actions' }, h('button', { class: 'pill', onclick: save }, isNew ? 'Add agent' : 'Save'),
      h('button', { class: 'pill ghost', onclick: () => { S.editing = null; renderSettings(); } }, 'Cancel'),
      !isNew ? h('button', { class: 'pill ghost', onclick: async () => { await window.cd.duplicateAgent(e.id); S.editing = null; await refreshAgents(); renderSettings(); toast('Duplicated'); } }, 'Duplicate') : null,
      !isNew ? h('button', { class: 'pill danger', style: 'margin-left:auto', onclick: () => deleteAgent(e) }, 'Delete…') : null));
}

function appearance() {
  const s = S.settings;
  const grid = h('div', { class: 'themes' });
  THEMES.forEach((t) => grid.append(h('button', { class: 'theme' + (s.theme === t.id ? ' on' : ''), style: `--tb:${t.bg};--tf:${t.fg};--ta:${t.accent}`, onclick: () => { setSetting({ theme: t.id }); renderSettings(); } },
    h('div', { class: 'bar' }), h('div', { class: 'ln' }), h('div', { class: 'ln', style: 'width:70%' }), h('b', {}, t.name))));
  const custom = h('input', { type: 'text', placeholder: 'e.g. Avenir Next', value: s.customFont || '', style: s.font === 'custom' ? 'margin-top:8px' : 'display:none;margin-top:8px', oninput: (e) => setSetting({ customFont: e.target.value }) });
  return h('div', {}, h('h2', {}, 'Appearance'), h('p', { class: 'lead' }, 'Changes apply instantly. “Match my Mac” follows your system light or dark mode.'),
    h('div', { class: 'card' }, h('h3', {}, 'Theme'), grid),
    h('div', { class: 'card' }, h('h3', {}, 'Text'),
      h('div', { class: 'row2' }, h('div', { class: 'l' }, 'Font'), seg([['system', 'System'], ['mono', 'Mono'], ['serif', 'Serif'], ['custom', 'Custom']], s.font, (v) => { setSetting({ font: v }); custom.style.display = v === 'custom' ? '' : 'none'; })), custom,
      h('label', { class: 'f', style: 'margin:12px 0 0' }, h('span', {}, `Size: ${s.fontSize}px`), h('input', { type: 'range', min: '12', max: '20', step: '1', value: s.fontSize, oninput: (e) => { setSetting({ fontSize: +e.target.value }); e.target.previousSibling.textContent = `Size: ${e.target.value}px`; } }))),
    h('div', { class: 'card' }, h('h3', {}, 'Layout'),
      h('div', { class: 'row2' }, h('div', { class: 'l' }, 'Density', h('small', {}, 'Spacing between messages and in the agent list.')), seg([['compact', 'Compact'], ['comfortable', 'Comfortable'], ['roomy', 'Roomy']], s.density, (v) => setSetting({ density: v }))),
      h('div', { class: 'row2' }, h('div', { class: 'l' }, 'Animations', h('small', {}, 'Reduced removes motion.')), seg([['full', 'Full'], ['reduced', 'Reduced']], s.motion, (v) => setSetting({ motion: v })))));
}

function keys() {
  const s = S.settings;
  const rec = h('input', { type: 'text', readonly: true, value: s.hotkey || '', placeholder: 'Click, then press the keys', style: 'max-width:280px' });
  rec.addEventListener('keydown', async (e) => {
    e.preventDefault();
    if (e.key === 'Escape') return rec.blur();
    if (e.key === 'Backspace') { rec.value = ''; await window.cd.setSettings({ hotkey: '' }); S.settings.hotkey = ''; return toast('Global shortcut removed'); }
    const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Command'].filter(Boolean);
    const map = { Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Return', Tab: 'Tab', Backquote: '`', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/' };
    let key = map[e.code] || (/^Key(.)$/.exec(e.code) || [])[1] || (/^Digit(\d)$/.exec(e.code) || [])[1] || (/^F\d+$/.test(e.code) ? e.code : null);
    if (!key || !mods.length) return;
    const acc = [...mods, key].join('+');
    const r = await window.cd.setSettings({ hotkey: acc });
    if (r && r.ok === false) return toast(r.error);
    S.settings.hotkey = acc; rec.value = acc; toast('Shortcut set'); rec.blur();
  });
  const rows = [['⌘K', 'Switch agent'], ['⌘1 – ⌘9', 'Jump to an agent'], ['⌥⌘↑ / ⌥⌘↓', 'Previous / next agent'], ['⌘L', 'Focus the input'], ['⌘.', 'Stop answering'], ['⌘N', 'Add agent'], ['⇧⌘N', 'New conversation'], ['⌘E', 'Edit this agent'], ['⌘,', 'Settings'], ['⌘B', 'Show or hide sidebar'], ['⇧⌘T', 'Next theme'], ['⌘+ / ⌘−', 'Text size'], ['Esc', 'Close settings or menus']];
  return h('div', {}, h('h2', {}, 'Keyboard'), h('p', { class: 'lead' }, 'Everything works from the keyboard.'),
    h('div', { class: 'card' }, h('h3', {}, 'Open Claude Agents from anywhere'), rec, h('p', { class: 'note' }, 'Click the box and press a combination with at least one modifier. Backspace clears it.')),
    h('div', { class: 'card' }, h('h3', {}, 'In the app'), rows.map(([k, d]) => h('div', { class: 'row2' }, h('span', { class: 'kbd' }, k), h('div', { class: 'l' }, d)))));
}

async function loadMcp() { S.mcp = await window.cd.mcpList(); return S.mcp; }

function connectors() {
  const wrap = h('div', {});
  const list = h('div', { class: 'card' }, h('p', { class: 'note', style: 'margin:0' }, 'Checking your connectors… this can take a few seconds.'));
  const draw = () => {
    list.textContent = '';
    if (!S.mcp) return list.append(h('p', { class: 'note', style: 'margin:0' }, 'Checking your connectors… this can take a few seconds.'));
    if (S.mcp.error && !S.mcp.servers.length) list.append(h('p', { class: 'err' }, S.mcp.error));
    if (!S.mcp.servers.length && !S.mcp.error) list.append(h('p', { class: 'note', style: 'margin:0' }, 'No connectors yet. Add one below, or connect apps in claude.ai → Settings → Connectors.'));
    S.mcp.servers.forEach((sv) => list.append(h('div', { class: 'row2' }, h('span', { class: 'sd ' + sv.state }),
      h('div', { class: 'l' }, sv.name.replace(/^claude\.ai /, ''), h('small', {}, (sv.source === 'account' ? 'Account connector · ' : sv.source === 'plugin' ? 'Plugin · ' : 'Added by you · ') + (sv.state === 'auth' ? 'needs you to sign in (claude.ai → Settings → Connectors, or run claude and type /mcp)' : sv.status))),
      sv.source === 'yours' ? h('button', { class: 'pill ghost', onclick: async () => { const r = await window.cd.mcpRemove(sv.name); toast(r.ok ? 'Removed' : r.error); await loadMcp(); draw(); } }, 'Remove') : null)));
  };
  draw(); loadMcp().then(draw);
  // add form
  const f = { kind: 'http' };
  const form = h('div', { class: 'card' }); const drawForm = () => {
    form.textContent = '';
    const inp = (key, label, ph, area) => h('label', { class: 'f' }, h('span', {}, label), h(area ? 'textarea' : 'input', { type: 'text', placeholder: ph, value: f[key] || '', style: area ? 'min-height:64px' : '', oninput: (ev) => { f[key] = ev.target.value; } }));
    form.append(h('h3', {}, 'Add a connector'), h('p', { class: 'note', style: 'margin-top:-4px' }, 'Adds an MCP server to Claude Code for your user account, so the terminal version can use it too.'),
      h('div', { style: 'margin-bottom:14px' }, seg([['http', 'Web address'], ['stdio', 'Program on this Mac']], f.kind, (v) => { f.kind = v; drawForm(); })),
      inp('name', 'Name', 'e.g. notion'),
      ...(f.kind === 'http' ? [inp('url', 'Address (https://…)', 'https://mcp.example.com/mcp'), inp('headers', 'Headers (optional, one per line: Name: value)', 'Authorization: Bearer …', true)]
        : [inp('command', 'Command', 'npx -y @modelcontextprotocol/server-filesystem'), inp('args', 'Arguments (optional)', '/Users/me/Documents'), inp('env', 'Environment variables (optional, KEY=value per line)', 'API_KEY=…', true)]),
      h('p', { class: 'note' }, 'Secrets you type here are saved by Claude Code in its own settings file, not by this app.'),
      h('button', { class: 'pill', onclick: async () => { const r = await window.cd.mcpAdd({ ...f }); if (!r.ok) return toast(r.error || 'Could not add it'); toast('Added'); Object.keys(f).forEach((k) => k !== 'kind' && delete f[k]); S.mcp = null; drawForm(); draw(); await loadMcp(); draw(); } }, 'Add connector'));
  };
  drawForm();
  wrap.append(h('h2', {}, 'Connectors'), h('p', { class: 'lead' }, 'Connect Claude to other apps and services (Gmail, Figma, GitHub…). Connectors from your Claude account and Claude Code show up here automatically. Each agent can turn individual ones off in its settings, and every use asks first.'),
    h('div', { class: 'actions', style: 'margin:0 0 12px' }, h('button', { class: 'pill ghost', onclick: async () => { S.mcp = null; draw(); await loadMcp(); draw(); } }, 'Refresh')), list, form);
  return wrap;
}

function skillsTab() {
  const a = active();
  const wrap = h('div', {}, h('h2', {}, 'Skills & commands'), h('p', { class: 'lead' }, `Skills are saved instructions Claude can use, like a recipe for a task. These are available to ${a ? a.name : 'this agent'}. Type / in the message box to use one, or just ask; Claude picks them when they fit.`));
  const q = h('input', { type: 'text', placeholder: 'Search skills…', style: 'margin-bottom:14px' });
  const list = h('div', {});
  const draw = () => {
    list.textContent = '';
    const term = q.value.toLowerCase();
    const items = S.skills.filter((k) => !term || (k.name + ' ' + k.description).toLowerCase().includes(term));
    const groups = {};
    items.forEach((k) => (groups[k.source] = groups[k.source] || []).push(k));
    if (!items.length) list.append(h('p', { class: 'note' }, S.skills.length ? 'No matches.' : 'No skills found yet. Put a folder with a SKILL.md file in ~/.claude/skills (for all agents) or in an agent’s working folder under .claude/skills.'));
    Object.entries(groups).forEach(([src, ks]) => list.append(h('div', { class: 'card' }, h('h3', {}, src === 'You' ? 'Your skills' : src === 'This folder' ? 'This agent’s folder' : src), ks.map((k) => h('div', { class: 'row2' },
      h('div', { class: 'l' }, '/' + k.name, h('small', {}, k.description || (k.kind === 'command' ? 'Custom command' : ''))),
      h('button', { class: 'pill ghost', onclick: () => { closeSettings(); closeAddons(); input.value = '/' + k.name + ' '; autosize(); focusInput(); } }, 'Use'))))));
  };
  q.oninput = draw; draw();
  window.cd.skills(S.activeId).then((l) => { S.skills = l; draw(); });
  wrap.append(q, list);
  return wrap;
}

const toggleRow = (label, hint, checked, on) => h('div', { class: 'row2' }, h('div', { class: 'l' }, label, h('small', {}, hint)), h('input', { type: 'checkbox', class: 'switch', checked, onchange: (e) => on(e.target.checked) }));
const fmtBytes = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
const fmtReset = (t) => { if (!t) return ''; const m = Math.max(0, Math.round((t * 1000 - Date.now()) / 60000)); if (m < 1) return 'resets now'; if (m < 60) return 'resets in ' + m + ' min'; const hh = Math.floor(m / 60); if (hh < 36) return 'resets in ' + hh + ' h ' + (m % 60) + ' min'; return 'resets in ' + Math.round(hh / 24) + ' days'; };

function usageBars(big) {
  const u = S.usage; const box = h('div', {});
  [['five_hour', big ? 'Every 5 hours' : '5-hour'], ['seven_day', big ? 'Every week' : 'Weekly']].forEach(([k, label]) => {
    const w = u && u[k]; if (!w) return;
    const pct = Math.min(100, Math.round(w.utilization * 100));
    box.append(h('div', { class: 'ubar' + (big ? ' lg' : '') + (pct >= 90 ? ' bad' : pct >= 75 ? ' warn' : ''), title: fmtReset(w.resetsAt) }, h('span', {}, label), h('div', { class: 'tr' }, h('i', { style: 'width:' + pct + '%' })), h('b', {}, pct + '%')));
    if (big) box.append(h('div', { class: 'note', style: 'margin:2px 0 0 100px' }, fmtReset(w.resetsAt)));
  });
  return box;
}
function renderUsage() {
  const el = $('#usage'); const local = S.settings.provider !== 'claude';
  if (local || !S.usage || !(S.usage.five_hour || S.usage.seven_day)) { el.hidden = true; return; }
  el.hidden = false; el.textContent = ''; el.append(h('div', { class: 'ut' }, 'PLAN USAGE'), usageBars(false));
  el.title = 'Click for details';
}
$('#usage').onclick = () => openSettings('account');
window.cd.on('usage', (u) => { S.usage = u; renderUsage(); if (document.body.classList.contains('settings-open') && S.tab === 'account') renderSettings(); });

function account() {
  const s = S.settings;
  const status = h('div', { class: 'note' }, 'Checking Claude Code…');
  window.cd.check().then((r) => { S.env = r; status.textContent = !r.installed ? 'Claude Code isn’t installed yet. Press Open setup to install it.' : r.loggedIn ? `Claude Code ${r.version} · signed in${r.method ? ' with ' + r.method : ''}` : 'Claude Code is installed, but you’re not signed in. Press Open setup to sign in.'; });
  const local = s.provider === 'ollama'; const apik = s.provider === 'apikey';
  return h('div', {}, h('h2', {}, 'Account & usage'), h('p', { class: 'lead' }, 'Claude Agents runs the Claude Code on your Mac, signed in with your own account.'),
    h('div', { class: 'card' }, h('h3', {}, 'Your plan usage'),
      local ? h('p', { class: 'note', style: 'margin:0' }, 'You are using a free model on this Mac, so there are no plan limits to track.')
      : (S.usage && (S.usage.five_hour || S.usage.seven_day)) ? [h('p', { class: 'note', style: 'margin:-4px 0 0' }, 'How much of your Claude plan you have used. Claude Code reports this after each message, so it is as of your last message' + (S.usage.at ? ' (' + new Date(S.usage.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + ')' : '') + '.'), usageBars(true),
        h('p', { class: 'note', style: 'margin:14px 0 0' }, 'When a bar fills up, Claude pauses until it resets. Longer chats, higher thinking levels and bigger models use more.')]
      : h('p', { class: 'note', style: 'margin:0' }, 'Send a message to any agent and your usage will show up here and in the sidebar.')),
    h('div', { class: 'card' }, h('h3', {}, 'Claude Code'), status, h('div', { class: 'actions' }, h('button', { class: 'pill ghost', onclick: () => { closeSettings(); openSetup(); } }, 'Open setup'), h('button', { class: 'pill ghost', onclick: () => recheck(false) }, 'Check again'))),
    h('div', { class: 'card' }, h('h3', {}, 'Where answers come from'),
      seg([['claude', 'Claude account'], ['apikey', 'API key'], ['ollama', 'Free, on this Mac']], local ? 'ollama' : apik ? 'apikey' : 'claude', async (v) => {
        if (v === 'apikey') { if (!(S.env && S.env.key && S.env.key.has)) { closeSettings(); openSetup('key'); return; } await setSetting({ provider: 'apikey' }); S.env = await window.cd.check(); renderBanner(); renderUsage(); renderBar(); renderSettings(); return; }
        if (v === 'ollama') { if (!s.ollamaModel) { closeSettings(); await openLocal(); return; } await setSetting({ provider: 'ollama' }); S.env = await window.cd.check(); renderBanner(); renderUsage(); renderSettings(); }
        else { await useClaudeAccount(); renderUsage(); if (!ready()) { closeSettings(); openSetup(); } else renderSettings(); }
      }),
      h('p', { class: 'note', style: 'margin:10px 0 0' }, local ? `Using ${String(s.ollamaModel || '').replace(/^cd-/, '')} on this Mac. Free and private, but less capable than Claude.` : apik ? 'Using your API key. Costs go on the account the key belongs to, and there is no plan meter.' : 'Uses your Claude account through Claude Code.'),
      local ? h('div', { class: 'actions' }, h('button', { class: 'pill ghost', onclick: () => { closeSettings(); openLocal(); } }, 'Change model')) : null,
      apik ? h('div', { class: 'actions' }, h('button', { class: 'pill ghost', onclick: () => { closeSettings(); S.setup.replace = true; openSetup('key'); } }, 'Change key'), h('button', { class: 'pill ghost', onclick: async () => { await removeKey(); renderSettings(); } }, 'Remove key')) : null));
}

function safety() {
  const s = S.settings;
  const rules = h('div', {});
  const withRules = S.agents.filter((a) => (a.allow || []).length);
  if (!withRules.length) rules.append(h('p', { class: 'note', style: 'margin:0' }, 'Nothing yet. When an agent asks for permission, choose “Always allow” and it will be listed here.'));
  withRules.forEach((a) => {
    rules.append(h('h3', { style: 'font-size:.9em;margin:10px 0 4px' }, a.name));
    a.allow.forEach((r) => rules.append(h('div', { class: 'row2' }, h('div', { class: 'l' }, 'Allowed: ' + r.label), h('button', { class: 'pill ghost', onclick: async () => { await window.cd.removeRule(a.id, r.id); await refreshAgents(); renderSettings(); } }, 'Remove'))));
  });
  return h('div', {}, h('h2', {}, 'Safety & permissions'), h('p', { class: 'lead' }, 'You stay in control. Agents can only do what is described here.'),
    h('div', { class: 'card' }, toggleRow('Safety check for terminal commands', 'A second model reviews each command an agent wants to run and only asks you about ones that could harm your computer. It follows the same instructions as the agent. Turn off to be asked about every command.', s.safetyCheck !== false, (v) => setSetting({ safetyCheck: v }))),
    h('div', { class: 'card' }, h('h3', {}, 'How often should agents ask?'),
      seg([['less', 'Ask less'], ['careful', 'Ask more']], s.autonomy === 'careful' ? 'careful' : 'less', async (v) => { await setSetting({ autonomy: v }); renderSettings(); }),
      h('p', { class: 'note', style: 'margin:10px 0 0;line-height:1.55' }, s.autonomy === 'careful' ? 'Agents also ask before opening any web page or using any connected app.' : 'Agents also open ordinary public web pages and use connected apps in read-only ways (searching, looking things up) without asking. Anything that sends, creates, changes or deletes still asks first, and so does anything risky.')),
    h('div', { class: 'card' }, h('h3', {}, 'What happens without asking'),
      h('p', { class: 'note', style: 'margin:-4px 0 0;line-height:1.55' }, 'Agents can read files, search, search the web, keep task lists, use skills, and change files inside a folder you chose for that agent. They never touch secret places like your SSH keys, passwords, keychains or browser data without asking.')),
    h('div', { class: 'card' }, h('h3', {}, 'What always asks first'),
      h('p', { class: 'note', style: 'margin:-4px 0 0;line-height:1.55' }, 'Risky terminal commands, connected apps that send or change things (and, with “Ask more”, any web page or connected app), and changing files outside the agent’s folder. You choose Allow once, Always allow or Deny. Claude Agents never uses “bypass permissions” or “skip permissions” modes, and never opens at login.')),
    h('div', { class: 'card' }, h('h3', {}, 'Things you chose “Always allow” for'), rules));
}

function chatsTab() {
  const s = S.settings; const stat = h('div', { class: 'stor' }, h('div', {}, h('b', {}, '…'), h('span', {}, 'Loading')));
  window.cd.storageInfo().then((i) => { stat.textContent = ''; stat.append(h('div', {}, h('b', {}, String(i.chats)), h('span', {}, i.chats === 1 ? 'saved chat' : 'saved chats')), h('div', {}, h('b', {}, fmtBytes(i.bytes + i.other)), h('span', {}, 'space used')), h('div', {}, h('b', {}, String(i.archived)), h('span', {}, 'archived'))); });
  return h('div', {}, h('h2', {}, 'Chats & storage'), h('p', { class: 'lead' }, 'Every chat is saved automatically, so you can come back to it any time.'),
    h('div', { class: 'card' }, h('h3', {}, 'Your saved chats'), stat,
      h('p', { class: 'note', style: 'margin:8px 0 0;line-height:1.55' }, 'Each chat is its own small compressed file, and bulky command output is trimmed from finished chats, so history stays tiny. Press “Chats” at the top of any agent to search, pin, rename, archive or export them.')),
    h('div', { class: 'card' }, h('h3', {}, 'Where they are kept'),
      h('p', { class: 'note', style: 'margin:-4px 0 8px;line-height:1.55' }, 'In a private app folder (Library › Application Support › Claude Agents) that Finder hides by default, so it never clutters your files.'),
      h('div', { class: 'actions', style: 'margin:0' }, h('button', { class: 'pill ghost', onclick: () => window.cd.reveal() }, 'Show in Finder'),
        h('button', { class: 'pill ghost', onclick: async () => { const r = await window.cd.backup(); if (r && r.error) toast('Backup failed: ' + r.error); else if (r) toast('Backup saved'); } }, 'Make a backup copy…'))),
    h('div', { class: 'card' }, toggleRow('Keep long chats going', 'When a chat reaches about 400,000 tokens it is summarized automatically so it can continue. Applies to the next message.', s.autoCompact !== false, (v) => setSetting({ autoCompact: v }))));
}

function advanced() {
  const s = S.settings;
  return h('div', {}, h('h2', {}, 'Advanced'), h('p', { class: 'lead' }, 'Most people never need these.'),
    h('div', { class: 'card' }, toggleRow('Use my Claude Code setup', 'Your own skills, plugins, connectors and saved permissions from Claude Code. Turn off to use only what is in each agent’s own folder. Applies to the next message.', s.useClaudeSetup !== false, (v) => setSetting({ useClaudeSetup: v }))),
    voiceCard(),
    h('div', { class: 'card' }, h('h3', {}, 'Welcome tour'), h('div', { class: 'actions', style: 'margin:0' }, h('button', { class: 'pill ghost', onclick: () => { closeSettings(); openWelcome(); } }, 'Show the welcome tour again'))),
    h('div', { class: 'card' }, h('h3', {}, 'Scripting'), toggleRow('Local control socket', 'Lets scripts on this Mac switch agents and send prompts (see scripts/cdctl.js). Private to your user account; takes effect on next launch. Actions still ask via cards.', !!s.control, (v) => setSetting({ control: v })), h('div', { class: 'mono' }, S.info.sock)),
    h('div', { class: 'card' }, h('h3', {}, 'Data folder'), h('div', { class: 'mono' }, S.info.file.replace(/\/data\.json$/, ''))));
}

function renderBanner() {
  const b = $('#banner'); const e = S.env;
  if (!e || (e.installed && (e.loggedIn || keyOn())) || !$('#setup').hidden) { b.hidden = true; return; }
  b.hidden = false; b.textContent = '';
  b.append(h('div', {}, e.installed ? 'You’re not signed in to Claude yet.' : 'Claude Code isn’t installed yet. Claude Agents needs it to talk to Claude.'),
    h('button', { class: 'pill', onclick: () => openSetup(e.installed ? 'main' : 'choose') }, e.installed ? 'Sign in' : 'Set up'));
}

// ---------- add-ons: find, install, recommendations ----------
S.installing = new Set();
const installsText = (n) => (n >= 1000 ? Math.round(n / 100) / 10 + 'k' : n) + ' installs';
const prettyName = (n) => String(n).replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
async function installAddon(it, after) {
  if (S.installing.has(it.id)) return;
  S.installing.add(it.id); after();
  const r = await window.cd.addonInstall(it.id);
  S.installing.delete(it.id);
  if (r.ok) { it.installed = true; toast(`${prettyName(it.name)} added. It works from your next message.`); window.cd.skills(S.activeId).then((l) => { S.skills = l; }); }
  else toast(r.error || 'Could not add it.');
  after();
}
function addonRow(it, after, opts = {}) {
  const busy = S.installing.has(it.id);
  const btn = it.installed
    ? (opts.removable ? h('button', { class: 'pill ghost', onclick: async (ev) => {
        const b = ev.currentTarget;
        if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Sure?'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = 'Remove'; } }, 3000); return; }
        b.disabled = true; b.textContent = 'Removing…';
        const r = await window.cd.addonUninstall(it.id); toast(r.ok ? 'Removed' : (r.error || 'Could not remove it.')); if (r.ok) it.removed = true; after();
      } }, 'Remove') : h('span', { class: 'ok' }, '✓ Added'))
    : h('button', { class: 'pill', disabled: busy, onclick: () => installAddon(it, after) }, busy ? [h('span', { class: 'spin' }), 'Adding'] : 'Add');
  return h('div', { class: 'rec' }, h('div', { class: 'l' }, h('b', {}, prettyName(it.name)), h('small', {}, it.why || it.desc || ''), h('em', {}, [it.installs ? installsText(it.installs) : '', it.market ? ' ' + it.market.replace(/-/g, ' ') : ''].join('  ').trim())), btn);
}

// the card shown at the top of an agent's chat: thinking, then the picks
function renderRecs() {
  const box = $('#recs'); if (!box) return; box.textContent = '';
  const a = active(); const r = a && a.recs;
  if (!r || r.dismissed) return;
  const redraw = () => renderRecs();
  if (r.status === 'thinking') {
    return box.append(h('div', { class: 'recs-card thinking-card' }, h('h3', {}, `Finding the best add-ons for ${a.name}…`),
      h('p', { class: 'sub' }, 'Reading its instructions and looking through thousands of skills and plugins.'), h('div', { class: 'ghost-row' }), h('div', { class: 'ghost-row s' })));
  }
  if (r.status === 'error') return box.append(h('div', { class: 'recs-card' }, h('h3', {}, 'Couldn’t look for add-ons just now'), h('p', { class: 'sub' }, r.error || 'Check your connection and try again.'),
    h('div', { class: 'recs-foot' }, h('button', { class: 'pill', onclick: () => window.cd.recsRun(a.id) }, 'Try again'), h('button', { class: 'pill ghost', onclick: () => window.cd.recsDismiss(a.id) }, 'Not now'))));
  if (!r.items.length) return;
  const todo = r.items.filter((i) => !i.installed);
  const card = h('div', { class: 'recs-card' }, h('h3', {}, `Recommended for ${a.name}`),
    h('p', { class: 'sub' }, 'Add-ons give an agent new abilities. These match what you told it to do. You can skip any of them.'));
  r.items.forEach((it, i) => { const row = addonRow(it, redraw); row.style.animationDelay = i * 70 + 'ms'; card.append(row); });
  card.append(h('div', { class: 'recs-foot' },
    todo.length > 1 ? h('button', { class: 'pill', onclick: async () => { for (const it of todo) await installAddon(it, redraw); } }, 'Add all') : null,
    h('button', { class: 'pill ghost', onclick: () => openAddons('', 'discover') }, 'Browse more'),
    h('button', { class: 'pill ghost', onclick: () => window.cd.recsDismiss(a.id) }, todo.length ? 'No thanks' : 'Done')));
  box.append(card);
}

// the add-ons browser, used both as a pop-up (/plugin) and inside Settings
function addonsPanel({ query = '', tab = 'discover' } = {}) {
  const st = { tab, q: query, seq: 0 };
  const root = h('div', {});
  const tabs = h('div', { class: 'ap-tabs' });
  const search = h('input', { type: 'text', class: 'ap-search', placeholder: 'Search add-ons: try “pdf”, “github”, “design”, “spreadsheet”…', value: query, spellcheck: 'false' });
  const body = h('div', { class: 'ap-list' });
  const draw = () => {
    tabs.textContent = '';
    tabs.append(seg([['discover', 'Discover'], ['installed', 'Installed'], ['connectors', 'Connected apps']], st.tab, (v) => { st.tab = v; draw(); }));
    search.style.display = st.tab === 'connectors' ? 'none' : '';
    body.textContent = '';
    const my = ++st.seq;
    if (st.tab === 'connectors') { const c = connectors(); c.querySelectorAll('h2,.lead').forEach((n) => n.remove()); body.append(h('p', { class: 'ap-note' }, 'Apps and services Claude can use, like Gmail or Figma. Everything here asks before it does anything.'), c); return; }
    body.append(h('p', { class: 'ap-empty' }, h('span', { class: 'spin' }), 'Loading…'));
    const rows = (items, opts) => {
      body.textContent = '';
      items = items.filter((i) => !i.removed);
      if (!items.length) return body.append(h('p', { class: 'ap-empty' }, st.tab === 'installed' ? (st.q ? 'No installed add-ons match that.' : 'Nothing added yet. Try the Discover tab.') : 'No matches. Try a different word, like what you want to do.'));
      items.forEach((it) => body.append(addonRow(it, () => { rows(items, opts); }, opts)));
    };
    if (st.tab === 'discover') {
      window.cd.addonSearch({ q: st.q }).then((r) => {
        if (my !== st.seq) return;
        if (r.error && !r.items.length) { body.textContent = ''; return body.append(h('p', { class: 'err' }, r.error)); }
        body.textContent = '';
        body.append(h('p', { class: 'ap-note' }, st.q ? `${r.items.length} best matches` : `Popular right now · ${r.total.toLocaleString()} available. Add-ons bundle skills, connectors and commands.`));
        const holder = h('div', {}); body.append(holder);
        const items = r.items; const paint = () => { holder.textContent = ''; items.forEach((it) => holder.append(addonRow(it, paint))); if (!items.length) holder.append(h('p', { class: 'ap-empty' }, 'No matches. Try a different word, like what you want to do.')); };
        paint();
      });
    } else {
      window.cd.addonInstalled().then((r) => {
        if (my !== st.seq) return;
        const term = st.q.toLowerCase();
        const items = r.items.filter((i) => !term || (i.name + ' ' + i.desc).toLowerCase().includes(term));
        rows(items, { removable: true });
        const sk = skillsTab(); sk.querySelectorAll('h2,.lead').forEach((n) => n.remove());
        body.append(h('h3', { style: 'margin:22px 0 4px' }, 'Skills this agent can use'), h('p', { class: 'ap-note' }, 'Type / in the message box to use one, or just ask. Claude picks them when they fit.'), sk);
      });
    }
  };
  let t = 0; search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = search.value; draw(); }, 180); });
  root.append(h('p', { class: 'ap-note', style: 'margin-top:0' }, 'Add-ons teach an agent new things. They come from Claude’s official directories, and anything they do still asks you first.'), tabs, search, body);
  draw();
  root._focus = () => search.focus();
  return root;
}
function openAddons(query = '', tab = 'discover') {
  const ov = $('#addons'); const card = ov.querySelector('.addons-card'); card.textContent = '';
  const panel = addonsPanel({ query, tab });
  card.append(h('div', { class: 'addons-head' }, h('h2', {}, 'Add-ons'), h('button', { class: 'pill ghost', onclick: closeAddons }, 'Close')), panel);
  ov.hidden = false; setTimeout(() => panel._focus && panel._focus(), 60);
}
function closeAddons() { $('#addons').hidden = true; focusInput(); }
$('#addons').addEventListener('mousedown', (e) => { if (e.target.id === 'addons') closeAddons(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#addons').hidden) { e.preventDefault(); closeAddons(); } });
function addonsTab() { return h('div', {}, h('h2', {}, 'Add-ons'), addonsPanel({})); }


// ---------- first-run setup: install Claude Code, sign in ----------
S.setup = { key: '', base: '', model: '', adv: false, show: false, replace: false, log: [], url: '', busy: '', error: '', cmd: '', console: false, relogin: false, view: 'main', ol: null, pick: 'qwen3:8b', pct: null, pstatus: '' };
const localOn = () => !!(S.env && S.env.provider === 'ollama' && S.env.ollamaModel);
const keyOn = () => !!(S.env && S.env.provider === 'apikey' && S.env.key && S.env.key.has);
const ready = () => !!(S.env && S.env.installed && (S.env.loggedIn || localOn() || keyOn()));
async function recheck(quiet) {
  S.env = await window.cd.check(); renderBanner();
  if (!$('#setup').hidden) renderSetup();
  if (!quiet) toast(ready() ? 'All set' : S.env.installed ? 'Not signed in yet' : 'Claude Code still isn’t installed');
  return S.env;
}
async function openSetup(view) {
  if (typeof view !== 'string') view = null; // used directly as a click handler too
  if (!S.setup.cmd) S.setup.cmd = await window.cd.setupCmd();
  if (view) S.setup.view = view; else if (!S.setup.busy) S.setup.view = ready() ? 'main' : 'choose';
  $('#setup').hidden = false; renderSetup();
}
const closeSetup = () => { $('#setup').hidden = true; S.setup.error = ''; S.setup.relogin = false; renderBanner(); focusInput(); };
window.cd.on('setup', (ev) => {
  if (ev.k === 'needed') { if (ev.relogin) S.setup.relogin = true; recheck(true).then(() => { if (!ready() || S.setup.relogin) openSetup('main'); }); }
  else if (ev.k === 'log') { S.setup.log = [...S.setup.log, ev.text].slice(-6); if (!$('#setup').hidden) renderSetup(); }
  else if (ev.k === 'pull') { S.setup.pct = ev.pct; S.setup.pstatus = ev.status; if (!$('#setup').hidden) renderSetup(); }
  else if (ev.k === 'url') { S.setup.url = ev.url; if (!$('#setup').hidden) renderSetup(); }
});
async function doInstall() {
  S.setup.busy = 'install'; S.setup.error = ''; S.setup.log = []; renderSetup();
  const r = await window.cd.setupInstall();
  S.setup.busy = ''; S.env = r.env || S.env; if (!r.ok) S.setup.error = r.error; renderBanner(); renderSetup();
  if (r.ok && S.setup.view === 'main' && S.env && S.env.installed && !S.env.loggedIn) doLogin();
}
async function doLogin() {
  S.setup.busy = 'login'; S.setup.error = ''; S.setup.url = ''; renderSetup();
  const r = await window.cd.setupLogin({ console: S.setup.console, force: S.setup.relogin });
  S.setup.busy = ''; S.env = r.env || S.env; if (!r.ok && r.error !== 'Cancelled.') S.setup.error = r.error;
  if (r.ok) S.setup.relogin = false;
  renderBanner(); renderSetup();
  if (ready()) { window.cd.skills(S.activeId).then((l) => { S.skills = l; }); }
}

const MODELS = [
  ['qwen3:8b', 'Small and quick', 'About 5 GB. Fine for most Macs with 16 GB of memory.'],
  ['gpt-oss:20b', 'Smarter', 'About 14 GB. Best with 24 GB of memory or more.'],
  ['qwen3-coder:30b', 'Best for coding', 'About 19 GB. Best with 32 GB of memory or more.'],
];
async function openLocal() { S.setup.view = 'local'; S.setup.error = ''; S.setup.ol = await window.cd.ollamaStatus(); $('#setup').hidden = false; renderSetup(); }
async function olInstall() {
  S.setup.busy = 'olinstall'; S.setup.error = ''; S.setup.log = []; renderSetup();
  const r = await window.cd.ollamaInstall();
  S.setup.busy = ''; S.setup.ol = r.status; if (!r.ok) S.setup.error = r.error; renderSetup();
}
async function olPull(model) {
  S.setup.busy = 'olpull'; S.setup.error = ''; S.setup.pct = null; S.setup.pstatus = 'Starting…'; renderSetup();
  const r = await window.cd.ollamaPull(model);
  S.setup.busy = '';
  if (r.ok) { S.env = await window.cd.check(); S.settings.provider = 'ollama'; S.settings.ollamaModel = r.model; renderBanner(); }
  else if (r.error !== 'Cancelled.') S.setup.error = r.error;
  S.setup.ol = await window.cd.ollamaStatus(); renderSetup();
}
const useClaudeAccount = async () => { await setSetting({ provider: 'claude' }); S.env = await window.cd.check(); S.setup.view = 'main'; renderBanner(); if ($('#setup').hidden) toast('Using your Claude account'); else renderSetup(); };
function renderLocal(card) {
  const st = S.setup; const ol = st.ol || { installed: false, running: false, models: [], brew: false };
  const using = localOn(); const needCC = !(S.env && S.env.installed); const off = needCC ? 1 : 0;
  const step = (n, done, active, title, body) => h('div', { class: 'step ' + (done ? 'done' : active ? 'active' : 'todo') }, h('div', { class: 'n' }, done ? '✓' : String(n + off)), h('div', { class: 'b' }, h('h3', {}, title), body));
  const s1 = step(1, ol.installed, !needCC && !ol.installed, 'Install Ollama', ol.installed ? h('p', { class: 'ok' }, ol.running ? 'Installed and running' : 'Installed') : [
    h('p', {}, 'Ollama is a free app that runs AI models on your Mac. Your chats stay on this computer.'),
    h('div', { class: 'srow' }, ol.brew
      ? h('button', { class: 'pill lg', disabled: !!st.busy, onclick: olInstall }, st.busy === 'olinstall' ? [h('span', { class: 'spin' }), 'Installing…'] : 'Install Ollama')
      : h('button', { class: 'pill lg', onclick: () => window.cd.openExternal('https://ollama.com/download') }, 'Download Ollama'),
      h('button', { class: 'pill ghost', onclick: async () => { st.ol = await window.cd.ollamaStatus(); renderSetup(); toast(st.ol.installed ? 'Found it' : 'Not found yet'); } }, 'Check again')),
    st.busy === 'olinstall' && st.log.length ? h('div', { class: 'log' }, st.log.join('\n')) : null,
    !ol.brew ? h('p', { style: 'margin:10px 0 0' }, 'Download it, drag it to Applications, open it once, then press Check again.') : null]);
  const pulling = st.busy === 'olpull';
  const s2 = step(2, using && !pulling, !needCC && ol.installed && !using, 'Choose a model', !ol.installed ? h('p', {}, 'Comes next, once Ollama is installed.') : using && !pulling ? h('p', { class: 'ok' }, 'Using ' + S.env.ollamaModel.replace(/^cd-/, '')) : [
    h('p', {}, 'Models are smaller than Claude, so hard multi-step jobs may be less reliable. Pick one to download (one time).'),
    ...MODELS.map(([id, name, note]) => h('label', { class: 'pickrow' }, h('input', { type: 'radio', name: 'olm', checked: st.pick === id, disabled: pulling, onchange: () => { st.pick = id; } }), h('span', {}, h('b', {}, name), ' · ' + id, h('small', {}, note)))),
    pulling ? h('div', { style: 'margin-top:10px' }, h('div', { class: 'bar' }, h('i', { style: 'width:' + (st.pct == null ? 8 : st.pct) + '%' })), h('p', { style: 'margin:6px 0 0' }, (st.pstatus || 'Working…') + (st.pct != null ? ` · ${st.pct}%` : '')),
      h('div', { class: 'srow', style: 'margin-top:10px' }, h('button', { class: 'pill ghost', onclick: () => window.cd.ollamaCancel() }, 'Cancel')))
      : h('div', { class: 'srow', style: 'margin-top:10px' }, h('button', { class: 'pill lg', onclick: () => olPull(st.pick) }, 'Download and use')),
    st.error ? h('p', { class: 'oops' }, st.error) : null]);
  const s3 = step(3, false, !needCC && using, using ? 'You’re all set' : 'Start chatting', using ? [h('p', {}, 'Claude Agents will answer using this model on your Mac. Switch back any time in Settings > General.'), h('div', { class: 'srow' }, h('button', { class: 'pill lg', onclick: closeSetup }, 'Start chatting'))] : h('p', {}, 'Finish the steps above first.'));
  card.append(h('div', { class: 'logo' }, '✦'), h('h1', {}, 'Use a free model on your Mac'),
    h('p', { class: 'intro' }, 'No account and no payment. The first download takes a few minutes. Claude Agents is built on Claude Code, so that gets installed too if it is not already.'),
    ...(needCC ? [ccStep(1)] : []), s1, s2, s3,
    h('div', { class: 'setup-foot' }, h('button', { class: 'linkbtn', onclick: () => { if (st.busy) return; st.view = 'choose'; renderSetup(); } }, '← Back'), h('button', { class: 'linkbtn', onclick: closeSetup }, 'Not now')));
}
function ccStep(n) {
  const e = S.env || {}; const st = S.setup; const installed = !!e.installed;
  return h('div', { class: 'step ' + (installed ? 'done' : 'active') }, h('div', { class: 'n' }, installed ? '✓' : String(n)), h('div', { class: 'b' }, h('h3', {}, 'Install Claude Code'),
    installed ? h('p', { class: 'ok' }, `Installed${e.version ? ' · ' + e.version : ''}`) : [
      h('p', {}, 'Claude Code is a free tool from Anthropic that Claude Agents is built on. Installing takes about a minute. It goes in your home folder and does not ask for your password.'),
      h('div', { class: 'srow' }, h('button', { class: 'pill lg', disabled: !!st.busy, onclick: doInstall }, st.busy === 'install' ? [h('span', { class: 'spin' }), 'Installing…'] : 'Install Claude Code')),
      st.busy === 'install' && st.log.length ? h('div', { class: 'log' }, st.log.join('\n')) : null,
      st.error && !installed ? h('p', { class: 'oops' }, st.error) : null,
      h('details', {}, h('summary', {}, 'Prefer to do it yourself?'), h('p', { style: 'margin:8px 0 0' }, 'Open Terminal, paste this line, press Return, then come back and press Check again.'),
        h('div', { class: 'cmd' }, h('code', {}, st.cmd), h('button', { class: 'pill ghost', onclick: () => { navigator.clipboard.writeText(st.cmd); toast('Copied'); } }, 'Copy')))]));
}
function renderChoose(card) {
  const pick = (n, title, tag, tagCls, lines, btn, go) => h('button', { class: 'choice', onclick: go }, h('span', { class: 'tag ' + tagCls }, tag), h('b', {}, title), lines.map((l) => h('span', { class: 'ln' }, l)), h('span', { class: 'go' }, btn));
  card.append(h('div', { class: 'logo' }, '✦'), h('h1', {}, 'How do you want to sign in?'),
    h('p', { class: 'intro' }, 'Pick the one that matches what you have. You can change it later in Settings.'),
    h('div', { class: 'choices' },
      pick(1, 'My Claude account', 'Most people', '', ['Sign in with the account you use on claude.ai.', 'You need a paid plan (Pro, Max, Team or Enterprise).'], 'Sign in →', () => { S.setup.view = 'main'; renderSetup(); }),
      pick(2, 'An API key', 'Pay per use', 'key', ['Paste a key instead of signing in.', 'Works with Anthropic keys, tokens, and keys from other services or your company.'], 'Use a key →', () => { S.setup.view = 'key'; S.setup.error = ''; renderSetup(); }),
      pick(3, 'A free model on this Mac', 'Free', 'free', ['No account, no payment, works offline.', 'Less capable than Claude. Best with 16 GB of memory or more.'], 'Set up free →', openLocal)),
    h('p', { class: 'hint' }, 'Not sure? If you pay for Claude, pick the first one. If a developer or your company gave you a key, pick the second.'),
    h('div', { class: 'setup-foot' }, h('button', { class: 'linkbtn', onclick: () => recheck(false) }, 'Check again'), h('button', { class: 'linkbtn', onclick: closeSetup }, 'Not now')));
}
async function saveKey() {
  const st = S.setup; if (st.busy) return;
  st.busy = 'key'; st.error = ''; renderSetup();
  const r = await window.cd.apikeySave({ key: st.key, base: st.base, model: st.model });
  st.busy = '';
  if (r.ok) { st.key = ''; st.replace = false; S.settings.provider = 'apikey'; S.settings.apiKeyBase = r.base; S.settings.apiKeyModel = r.model; S.env = r.env; renderBanner(); renderUsage(); renderBar(); }
  else st.error = r.error;
  renderSetup();
}
async function removeKey() {
  const r = await window.cd.apikeyRemove(); S.settings.provider = 'claude'; S.env = r.env; S.setup.view = 'choose'; renderBanner(); renderUsage(); renderBar(); renderSetup(); toast('Key removed');
}
function renderKey(card) {
  const st = S.setup; const e = S.env || {}; const needCC = !e.installed; const have = keyOn() && !st.replace;
  const kindName = { api: 'Anthropic API key', token: 'Claude Code token', gateway: 'key for another service' }[(e.key || {}).kind] || 'key';
  const step = (n, done, active, title, body) => h('div', { class: 'step ' + (done ? 'done' : active ? 'active' : 'todo') }, h('div', { class: 'n' }, done ? '✓' : String(n)), h('div', { class: 'b' }, h('h3', {}, title), body));
  const off = needCC ? 1 : 0;
  const keyIn = h('input', { type: st.show ? 'text' : 'password', class: 'keyin', placeholder: 'Paste your key here', spellcheck: 'false', autocomplete: 'off', value: st.key, disabled: st.busy === 'key',
    oninput: (ev) => { st.key = ev.target.value; }, onkeydown: (ev) => { if (ev.key === 'Enter') saveKey(); } });
  const s1 = step(1 + off, have, !needCC && !have, 'Paste your key', have ? [
    h('p', { class: 'ok' }, `Saved: ${kindName} ending ${e.key.hint.replace('…', '')}${e.key.base ? ' · ' + e.key.base.replace(/^https?:\/\//, '') : ''}`),
    h('p', {}, 'It is stored encrypted in your Mac’s Keychain and never shown again.'),
    h('div', { class: 'srow' }, h('button', { class: 'pill ghost', onclick: () => { st.replace = true; renderSetup(); } }, 'Use a different key'), h('button', { class: 'pill ghost', onclick: removeKey }, 'Remove key'))] : needCC ? h('p', {}, 'Comes next, once Claude Code is installed.') : [
    h('p', {}, 'A key is a long line of letters and numbers, usually starting with “sk-”. Anthropic keys come from ', h('button', { class: 'linkbtn', onclick: () => window.cd.openExternal('https://console.anthropic.com/settings/keys') }, 'console.anthropic.com'), ' (you pay per use there). If another service or your company gave you a key, paste that one.'),
    h('div', { class: 'keyrow' }, keyIn, h('button', { class: 'pill ghost', onclick: () => { st.show = !st.show; renderSetup(); const i = $('#setup .keyin'); if (i) { i.focus(); } } }, st.show ? 'Hide' : 'Show')),
    h('details', { open: st.adv || !!(st.base || st.model), ontoggle: (ev) => { st.adv = ev.target.open; } }, h('summary', {}, 'Using another service or company server? (optional)'),
      h('p', { style: 'margin:8px 0 6px' }, 'Only fill these in if you were given a web address. Otherwise leave them empty.'),
      h('label', { class: 'fld' }, h('span', {}, 'Web address'), h('input', { type: 'text', placeholder: 'https://…', spellcheck: 'false', value: st.base, oninput: (ev) => { st.base = ev.target.value; } })),
      h('label', { class: 'fld' }, h('span', {}, 'Model name'), h('input', { type: 'text', placeholder: 'Leave empty to use Claude’s own names', spellcheck: 'false', value: st.model, oninput: (ev) => { st.model = ev.target.value; } }))),
    h('div', { class: 'srow', style: 'margin-top:12px' }, h('button', { class: 'pill lg', disabled: !!st.busy, onclick: saveKey }, st.busy === 'key' ? [h('span', { class: 'spin' }), 'Checking your key…'] : 'Save and check')),
    st.error ? h('p', { class: 'oops' }, st.error) : null,
    h('p', { class: 'note', style: 'margin:10px 0 0' }, 'Claude Agents sends a tiny test message to make sure the key works. Nothing is saved unless it does.')]);
  const s2 = step(2 + off, false, !needCC && have, have ? 'You’re all set' : 'Start chatting', have ? [h('p', {}, 'Claude Agents will use your key. Anything that changes files or runs commands still asks you first. Costs go on the account the key belongs to.'), h('div', { class: 'srow' }, h('button', { class: 'pill lg', onclick: closeSetup }, 'Start chatting'))] : h('p', {}, 'Finish the step above first.'));
  card.append(h('div', { class: 'logo' }, '✦'), h('h1', {}, 'Use an API key'),
    h('p', { class: 'intro' }, needCC ? 'Two quick steps. Claude Agents is built on Claude Code, so it is installed first.' : 'One quick step.'),
    ...(needCC ? [ccStep(1)] : []), s1, s2,
    h('div', { class: 'setup-foot' }, h('button', { class: 'linkbtn', onclick: () => { if (st.busy) return; st.view = 'choose'; renderSetup(); } }, '← Back'), h('button', { class: 'linkbtn', onclick: closeSetup }, have ? 'Close' : 'Not now')));
}
function renderSetup() {
  const card = $('#setup .setup-card'); card.textContent = '';
  if (S.setup.view === 'choose') return renderChoose(card);
  if (S.setup.view === 'local') return renderLocal(card);
  if (S.setup.view === 'key') return renderKey(card);
  const e = S.env || {}; const st = S.setup;
  const installed = !!e.installed, signedIn = !!(e.installed && (e.loggedIn || localOn() || keyOn())) && !st.relogin;
  const active = !installed ? 1 : !signedIn ? 2 : 3;
  const num = (n, done) => h('div', { class: 'n' }, done ? '✓' : String(n));
  const cls = (n, done) => 'step ' + (done ? 'done' : active === n ? 'active' : 'todo');
  const spin = (t) => h('span', {}, h('span', { class: 'spin' }), t);

  const s1 = ccStep(1);

  const s2body = [];
  if (!installed) s2body.push(h('p', {}, 'Comes next, once Claude Code is installed.'));
  else if (signedIn) s2body.push(h('p', { class: 'ok' }, `Signed in${e.method ? ' with ' + e.method : ''}`));
  else if (st.busy === 'login') {
    s2body.push(h('p', {}, 'A page just opened in your web browser. Sign in there, then come back here. This window continues by itself.'),
      h('div', { class: 'srow' }, spin('Waiting for you to finish in the browser…'), h('button', { class: 'pill ghost', onclick: () => window.cd.setupCancel() }, 'Cancel')));
    if (st.url) s2body.push(h('div', { class: 'srow', style: 'margin-top:10px' }, h('button', { class: 'pill ghost', onclick: () => window.cd.openExternal(st.url) }, 'Open the page again'), h('button', { class: 'pill ghost', onclick: () => { navigator.clipboard.writeText(st.url); toast('Link copied'); } }, 'Copy link')));
    s2body.push(h('details', {}, h('summary', {}, 'The browser asked for a code?'), h('input', { type: 'text', placeholder: 'Paste the code here and press Return', spellcheck: 'false', onkeydown: (ev) => { if (ev.key === 'Enter' && ev.target.value.trim()) { window.cd.setupCode(ev.target.value); ev.target.value = ''; toast('Code sent'); } } })));
  } else {
    s2body.push(h('p', {}, 'Press the button. Your web browser opens so you can sign in with the account you use on claude.ai. You need a paid plan (Pro, Max, Team or Enterprise).'),
      h('div', { class: 'srow' }, h('button', { class: 'pill lg', onclick: doLogin }, 'Sign in with Claude')),
      st.error ? h('p', { class: 'oops' }, st.error) : null,
      h('p', { style: 'margin:12px 0 0' }, 'No paid plan? ', h('button', { class: 'linkbtn', onclick: () => { st.view = 'key'; st.error = ''; renderSetup(); } }, 'Use an API key'), ' or ', h('button', { class: 'linkbtn', onclick: openLocal }, 'a free model on this Mac'), '.'),
      h('details', {}, h('summary', {}, 'Have an Anthropic Console account?'), h('div', { class: 'srow', style: 'margin-top:8px' }, h('button', { class: 'pill ghost', onclick: () => { st.console = true; doLogin(); } }, 'Sign in with Console'), h('span', {}, 'Billed per use instead of a Claude plan.'))));
  }
  const s2 = h('div', { class: cls(2, signedIn) }, num(2, signedIn), h('div', { class: 'b' }, h('h3', {}, 'Sign in with Claude'), s2body));

  const s3 = h('div', { class: cls(3, false) }, num(3, false), h('div', { class: 'b' }, h('h3', {}, signedIn ? 'You’re all set' : 'Start chatting'),
    signedIn ? [h('p', {}, 'Make an agent, give it instructions, and Claude Agents will suggest add-ons that fit. Anything that changes files or runs commands asks you first.'), h('div', { class: 'srow' }, h('button', { class: 'pill lg', onclick: closeSetup }, 'Start chatting'))] : h('p', {}, 'Finish the steps above first.')));

  card.append(h('div', { class: 'logo' }, '✦'), h('h1', {}, signedIn ? 'Ready to go' : 'Let’s get Claude Agents ready'),
    h('p', { class: 'intro' }, 'Two quick steps. You sign in on the Claude website, so Claude Agents never sees your password.'),
    s1, s2, s3,
    h('div', { class: 'setup-foot' }, h('span', {}, !signedIn && !st.busy ? [h('button', { class: 'linkbtn', onclick: () => { st.view = 'choose'; renderSetup(); } }, '← Change how I use it'), '  ·  '] : null, h('button', { class: 'linkbtn', onclick: () => recheck(false) }, 'Check again')), signedIn ? h('span') : h('button', { class: 'linkbtn', onclick: closeSetup }, 'Not now')));
}
window.addEventListener('focus', () => { if (!$('#setup').hidden && !S.setup.busy) recheck(true); });

// ---------- commands from the menu ----------
const idx = () => S.agents.findIndex((a) => a.id === S.activeId);
const COMMANDS = {
  agent: (id) => selectAgent(id), settings: () => openSettings('agents'), addAgent, palette: openPalette, focus: () => { closeSettings(); focusInput(); },
  next: () => selectAgent(S.agents[(idx() + 1) % S.agents.length].id), prev: () => selectAgent(S.agents[(idx() - 1 + S.agents.length) % S.agents.length].id),
  stop: () => window.cd.stop(S.activeId), editAgent: () => openSettings('agents', S.activeId), clear: async () => { await window.cd.clear(S.activeId); selectAgent(S.activeId, true); },
  sidebar: () => { setSetting({ sidebarCollapsed: !S.settings.sidebarCollapsed }); }, theme: cycleTheme,
  font: (d) => setSetting({ fontSize: Math.max(12, Math.min(20, S.settings.fontSize + d)) }),
};
window.cd.on('cmd', ({ name, arg }) => { if (COMMANDS[name]) COMMANDS[name](arg); });
window.cd.on('shown', () => { if (!document.body.classList.contains('settings-open')) focusInput(); });
window.cd.on('system', (dark) => { S.systemDark = dark; applySettings(); });
window.cd.on('ev', onEvent);
window.cd.on('agents', (list) => { S.agents = list; renderSidebar(); if (active()) { renderTop(); renderRecs(); } });
async function refreshAgents() { const r = await window.cd.init(); S.agents = r.agents; S.usage = r.usage; renderSidebar(); }

$('#btn-collapse').onclick = () => setSetting({ sidebarCollapsed: true });
$('#btn-expand').onclick = () => setSetting({ sidebarCollapsed: false });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('settings-open') && $('#modal').hidden && !$('#palette').hidden === false) closeSettings(); });
new ResizeObserver(() => { const n = innerWidth < 860; if (n !== S.narrow) { S.narrow = n; applySettings(); } }).observe(document.body);

// ---------- start ----------
(async function start() {
  const r = await window.cd.init();
  S.agents = r.agents; S.settings = r.settings; S.info = r; S.usage = r.usage || null; renderUsage(); S.systemDark = await window.cd.systemDark();
  S.narrow = innerWidth < 860;
  applySettings();
  window.cd.check().then((e) => { S.env = e; renderBanner(); if (!ready() && S.settings.welcomed !== false) openSetup(); });
  const first = r.activeId && agentById(r.activeId) ? r.activeId : (r.settings.activeId && agentById(r.settings.activeId) ? r.settings.activeId : S.agents[0].id);
  renderSidebar();
  await selectAgent(first, true);
})();

// drag the edge of the sidebar to resize it
(function () {
  const grip = $('#side-grip'); if (!grip) return;
  grip.addEventListener('dblclick', () => setSetting({ sidebarWidth: 252 }));
  grip.addEventListener('mousedown', (e) => {
    e.preventDefault(); const sb = $('#sidebar'); const x0 = e.clientX, w0 = sb.getBoundingClientRect().width;
    document.body.classList.add('resizing');
    const move = (ev) => { S.settings.sidebarWidth = Math.max(200, Math.min(460, Math.round(w0 + ev.clientX - x0))); applySettings(); };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.body.classList.remove('resizing'); window.cd.setSettings({ sidebarWidth: S.settings.sidebarWidth }); };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  });
})();
