const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, globalShortcut, dialog, shell, Notification, nativeTheme } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const store = require('./store');
const { Runner } = require('./claude');
const { startControl, SOCK } = require('./control');
const mcp = require('./mcp');
const skills = require('./skills');
const addons = require('./addons');
const { recommend } = require('./recommend');
const setup = require('./setup');
const voice = require('./voice');
const templates = require('./templates');
const ollama = require('./ollama');
const apikey = require('./apikey');
const files = require('./files');
const { checkClaude: rawCheck } = require('./util');
const checkClaude = async () => ({ ...(await rawCheck()), provider: store.get().settings.provider, ollamaModel: store.get().settings.ollamaModel, key: apikey.status(store.get().settings) });

app.setName('Claude Agents');
app.setPath('userData', path.join(store.DIR, 'Electron'));
// never launched at login; this app only starts when you open it
try { app.setLoginItemSettings({ openAtLogin: false }); } catch {}

const background = process.argv.includes('--background');
let win = null, tray = null, control = null, quitting = false;
const runners = new Map();
let activeId = null;

// a stray error in one place should never take the whole app down; it is written to a small log instead
const logErr = (e) => { try { fs.appendFileSync(path.join(app.getPath('userData'), 'errors.log'), new Date().toISOString() + ' ' + String((e && e.stack) || e).slice(0, 2000) + '\n'); } catch {} };
process.on('uncaughtException', logErr); process.on('unhandledRejection', logErr);
app.setAboutPanelOptions({ applicationName: 'Claude Agents', applicationVersion: app.getVersion(), copyright: 'Unofficial. Not affiliated with or endorsed by Anthropic. MIT licensed.', credits: 'Runs on your own Claude Code. Nothing is sent anywhere except through Claude Code.' });
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.on('second-instance', () => showWindow());

// ---------- renderer plumbing ----------
const toWin = (channel, payload) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); };
const emitAgent = (id, ev) => toWin('ev', { agentId: id, ...ev });
const pushAgents = () => toWin('agents', store.get().agents.map(store.meta));

function runnerFor(id) {
  let r = runners.get(id);
  const a = store.agent(id);
  if (!a) return null;
  if (!r) {
    r = new Runner(a, {
      emit: emitAgent,
      needsYou: (agent) => {
        if (!win || !win.isFocused()) {
          try { new Notification({ title: agent.name, body: 'Needs your OK before it can continue.', silent: true }).show(); } catch {}
          app.dock && app.dock.bounce('informational');
        }
      },
      done: (agent, info) => onDone(agent, info),
      useSetup: () => store.get().settings.useClaudeSetup !== false,
      autoCompact: () => store.get().settings.autoCompact !== false,
      usage: (info) => noteUsage(info),
      settings: () => store.get().settings,
      rulesChanged: () => pushAgents(),
      needsSetup: () => toWin('setup', { k: 'needed', relogin: true }),
    });
    runners.set(id, r);
  }
  return r;
}

function onDone(agent, { seconds, reply, source, error }) {
  const brief = reply || (error ? 'Something went wrong.' : 'Done.');
  if (!win || !win.isFocused()) {
    try { new Notification({ title: agent.name, body: brief.slice(0, 140), silent: true }).show(); } catch {}
  }
  emitAgent(agent.id, { k: 'unread', unread: !(win && win.isFocused() && activeId === agent.id) });
  store.flush(); pushAgents(); // the chat's title and count are up to date
}

// "/summarize some text" -> the saved prompt, with the text added
function resolvePrompt(agent, text) {
  const m = /^\/([\w-]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!m) return { prompt: text, shown: null };
  const cmd = agent.commands.find((c) => c.name.replace(/^\//, '').toLowerCase() === m[1].toLowerCase());
  if (!cmd) return { prompt: text, shown: null };
  const rest = (m[2] || '').trim();
  const prompt = cmd.prompt.includes('$ARGUMENTS') ? cmd.prompt.replace(/\$ARGUMENTS/g, rest) : (rest ? `${cmd.prompt}\n\n${rest}` : cmd.prompt);
  return { prompt, shown: text.trim() };
}

function sendPrompt(agentId, text, source = 'user', attach = null) {
  const a = store.agent(agentId);
  if (!a) return { error: 'No such agent.' };
  text = String(text || '').trim();
  if (!text && attach && (attach.images.length || attach.files.length)) text = 'Please take a look at what I attached.';
  if (!text) return { error: 'Nothing to send.' };
  if (!require('./util').findClaude()) { toWin('setup', { k: 'needed' }); return { error: 'Claude Code isn’t installed yet. Press Set up and Claude Agents will install it for you.', setup: true }; }
  const { prompt, shown } = resolvePrompt(a, text);
  return runnerFor(agentId).send(prompt, source, shown, attach);
}

// attachments from the window: images (base64, checked) and file paths that exist
const IMG = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
function cleanAttach(a) {
  const out = { images: [], files: [] };
  if (!a || typeof a !== 'object') return out;
  for (const i of (Array.isArray(a.images) ? a.images : []).slice(0, 5)) {
    if (i && Object.values(IMG).includes(i.media) && typeof i.data === 'string' && /^[A-Za-z0-9+/=]+$/.test(i.data) && i.data.length < 7_200_000) out.images.push({ name: String(i.name || 'image').slice(0, 80), media: i.media, data: i.data });
  }
  for (const f of (Array.isArray(a.files) ? a.files : []).slice(0, 10)) {
    try { if (f && typeof f.path === 'string' && path.isAbsolute(f.path) && fs.statSync(f.path).isFile()) out.files.push({ name: path.basename(f.path), path: f.path }); } catch {}
  }
  return out;
}

// ---------- window ----------
const bgFor = (t) => (t === 'light' || (t === 'system' && !nativeTheme.shouldUseDarkColors) ? '#FAF8F4' : '#1C1F26');

function createWindow() {
  const s = store.get().settings;
  const b = s.bounds || {};
  win = new BrowserWindow({
    width: b.width || 1120, height: b.height || 760, x: b.x, y: b.y, minWidth: 720, minHeight: 480,
    show: false, titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 },
    backgroundColor: bgFor(s.theme), title: 'Claude Agents',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  });
  win.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); openExternal(url); } });
  let t;
  const keep = () => { clearTimeout(t); t = setTimeout(() => { if (win && !win.isDestroyed() && !win.isMinimized()) { store.get().settings.bounds = win.getBounds(); store.save(); } }, 600); };
  win.on('resize', keep); win.on('move', keep);
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); fadeOut(); } });
  win.on('focus', () => emitAgent(activeId, { k: 'unread', unread: false }));
}

// the window glides in and out instead of popping
let fading = null;
function fade(from, to, ms, done) {
  clearInterval(fading);
  const start = Date.now();
  win.setOpacity(from);
  fading = setInterval(() => {
    if (!win || win.isDestroyed()) return clearInterval(fading);
    const p = Math.min(1, (Date.now() - start) / ms);
    const e = 1 - Math.pow(1 - p, 3);
    win.setOpacity(from + (to - from) * e);
    if (p >= 1) { clearInterval(fading); if (done) done(); }
  }, 16);
}
function fadeOut() {
  if (!win || !win.isVisible()) return;
  fade(1, 0, 140, () => { win.hide(); win.setOpacity(1); });
}
function showWindow() {
  if (!win || win.isDestroyed()) createWindow();
  if (win.isMinimized()) win.restore();
  const wasHidden = !win.isVisible();
  if (wasHidden) { win.setOpacity(0); }
  win.show(); win.focus(); app.focus({ steal: true });
  if (wasHidden) fade(0, 1, 220);
  toWin('shown');
}
function toggleWindow() { if (win && win.isVisible() && win.isFocused()) fadeOut(); else showWindow(); }

function openExternal(url) { if (/^https?:\/\//i.test(url)) shell.openExternal(url); }

// ---------- menu, tray, shortcuts ----------
function buildMenu() {
  const cmd = (name, arg) => () => { showWindow(); toWin('cmd', { name, arg }); };
  const agentItems = store.get().agents.slice(0, 9).map((a, i) => ({ label: a.name, accelerator: `CommandOrControl+${i + 1}`, click: cmd('agent', a.id) }));
  const template = [
    { label: 'Claude Agents', submenu: [
      { label: 'About Claude Agents', role: 'about' }, { type: 'separator' },
      { label: 'Settings…', accelerator: 'CommandOrControl+,', click: cmd('settings') }, { type: 'separator' },
      { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' } ] },
    { label: 'File', submenu: [
      { label: 'Add Agent…', accelerator: 'CommandOrControl+N', click: cmd('addAgent') },
      { label: 'New Conversation', accelerator: 'CommandOrControl+Shift+N', click: cmd('clear') },
      { type: 'separator' }, { role: 'close' } ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'Agents', submenu: [
      { label: 'Switch Agent…', accelerator: 'CommandOrControl+K', click: cmd('palette') },
      { label: 'Next Agent', accelerator: 'CommandOrControl+Alt+Down', click: cmd('next') },
      { label: 'Previous Agent', accelerator: 'CommandOrControl+Alt+Up', click: cmd('prev') },
      { label: 'Focus Input', accelerator: 'CommandOrControl+L', click: cmd('focus') },
      { label: 'Stop Answering', accelerator: 'CommandOrControl+.', click: cmd('stop') },
      { label: 'Edit This Agent…', accelerator: 'CommandOrControl+E', click: cmd('editAgent') },
      { type: 'separator' }, ...agentItems ] },
    { label: 'View', submenu: [
      { label: 'Toggle Sidebar', accelerator: 'CommandOrControl+B', click: cmd('sidebar') },
      { label: 'Next Theme', accelerator: 'CommandOrControl+Shift+T', click: cmd('theme') },
      { label: 'Bigger Text', accelerator: 'CommandOrControl+Plus', click: cmd('font', 1) },
      { label: 'Smaller Text', accelerator: 'CommandOrControl+-', click: cmd('font', -1) },
      { type: 'separator' }, { role: 'togglefullscreen' } ] },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function buildTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'menubarTemplate.png'));
  img.setTemplateImage(true);
  if (!tray) { tray = new Tray(img); tray.setToolTip('Claude Agents'); tray.on('click', toggleWindow); }
  const items = store.get().agents.map((a) => ({ label: `${a.icon || '●'}  ${a.name}`, click: () => { showWindow(); toWin('cmd', { name: 'agent', arg: a.id }); } }));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Claude Agents', click: showWindow }, { type: 'separator' }, ...items, { type: 'separator' },
    { label: 'Settings…', click: () => { showWindow(); toWin('cmd', { name: 'settings' }); } },
    { label: 'Quit Claude Agents', click: () => app.quit() }]));
}

function registerHotkey() {
  globalShortcut.unregisterAll();
  const key = store.get().settings.hotkey;
  if (!key) return { ok: true };
  try {
    const ok = globalShortcut.register(key, toggleWindow);
    return ok ? { ok: true } : { ok: false, error: 'That shortcut is taken by another app.' };
  } catch (e) { return { ok: false, error: 'That is not a valid shortcut.' }; }
}

// ---------- agent lookup for the control socket ----------
function findAgent(name) {
  const plain = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  // "my research agent" -> "research"; but an agent literally named "Assistant" must still be reachable
  const strip = (s) => plain(s).replace(/\b(my|the|agent|assistant)\b/g, '').replace(/\s+/g, ' ').trim() || plain(s);
  const agents = store.get().agents;
  const raw = plain(name), want = strip(name);
  if (!want) return null;
  return agents.find((a) => plain(a.name) === raw) || agents.find((a) => strip(a.name) === want) || agents.find((a) => strip(a.name).startsWith(want))
    || agents.find((a) => strip(a.name).includes(want) || want.includes(strip(a.name))) || null;
}
function needAgent(name) {
  const a = findAgent(name);
  if (!a) throw new Error(`There is no agent called "${name}". Agents: ${store.get().agents.map((x) => x.name).join(', ')}`);
  return a;
}

const controlApi = {
  quit: () => { setTimeout(() => app.quit(), 200); return { quitting: true }; },
  ping: () => ({ app: 'Claude Agents', version: app.getVersion(), agents: store.get().agents.length }),
  agents: () => ({ agents: store.get().agents.map((a) => ({ name: a.name, busy: !!(runners.get(a.id) && runners.get(a.id).busy) })) }),
  open: () => { showWindow(); return { shown: true }; },
  switch: ({ agent }) => { const a = needAgent(agent); showWindow(); toWin('cmd', { name: 'agent', arg: a.id }); activeId = a.id; return { agent: a.name }; },
  ask: ({ agent, prompt }) => {
    const a = needAgent(agent);
    showWindow(); toWin('cmd', { name: 'agent', arg: a.id }); activeId = a.id;
    const r = sendPrompt(a.id, prompt, 'control');
    if (r.error) throw new Error(r.error);
    return { agent: a.name, sent: true };
  },
  stop: ({ agent }) => { const a = needAgent(agent); const r = runners.get(a.id); if (r) r.stop(); return { agent: a.name }; },
  status: () => ({ agents: store.get().agents.map((a) => ({ name: a.name, busy: !!(runners.get(a.id) && runners.get(a.id).busy), waiting: runners.get(a.id) ? runners.get(a.id).perms.size : 0 })) }),
};

// debug-only helpers for testing the real window; they do not exist unless started with --debug
if (process.argv.includes('--cd-test')) {
  controlApi.snapshot = async ({ name }) => {
    const img = await win.webContents.capturePage();
    const dir = path.join(store.DIR, 'snapshots'); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, String(name || 'shot').replace(/[^\w-]/g, '') + '.png');
    fs.writeFileSync(file, img.toPNG()); return { file };
  };
  controlApi.eval = async ({ js }) => ({ value: await win.webContents.executeJavaScript(String(js), true) });
}

// ---------- add-ons and recommendations ----------
const recTokens = new Map();
async function startRecs(id) {
  const a = store.agent(id); if (!a) return;
  if (String(a.instructions || '').trim().length < 12) { a.recs = null; store.save(); pushAgents(); return { ok: false }; }
  const token = Symbol(); recTokens.set(id, token);
  a.recs = { status: 'thinking', items: [], dismissed: false, at: Date.now() };
  pushAgents();
  let res;
  try { res = await recommend({ name: a.name, instructions: a.instructions }, store.get().settings); } catch (e) { res = { status: 'error', error: 'Could not find suggestions right now.', items: [] }; }
  const cur = store.agent(id);
  if (!cur || recTokens.get(id) !== token) return { ok: true };
  cur.recs = { ...res, dismissed: false, at: Date.now() };
  store.save(); pushAgents();
  return { ok: true };
}
// a plugin was installed or removed: new skills/connectors appear in the next conversation
function afterAddonChange(id, added) {
  for (const a of store.get().agents) if (a.recs && a.recs.items) for (const it of a.recs.items) if (it.id === id) it.installed = added;
  for (const r of runners.values()) if (!r.busy) r.restart();
  store.save(); pushAgents();
}

// plan usage as reported by Claude Code (5-hour and weekly windows)
function noteUsage(info) {
  if (['ollama', 'apikey'].includes(store.get().settings.provider)) return;
  const w = {};
  const src = (info && info.unifiedWindows) || {};
  for (const k of ['five_hour', 'seven_day']) if (src[k] && typeof src[k].utilization === 'number') w[k] = { utilization: src[k].utilization, resetsAt: src[k].resetsAt || 0, status: String(src[k].status || '') };
  if (!Object.keys(w).length && info && typeof info.utilization === 'number' && info.rateLimitType) w[info.rateLimitType] = { utilization: info.utilization, resetsAt: info.resetsAt || 0, status: String(info.status || '') };
  if (!Object.keys(w).length) return;
  const d = store.get(); d.usage = { ...(d.usage || {}), ...w, at: Date.now() };
  store.save(); toWin('usage', d.usage);
}

// ---------- IPC ----------
const files_name = (n) => String(n || 'file.txt').replace(/\\/g, '/').split('/').pop().replace(/[\0:*?"<>|]/g, '_').slice(0, 120) || 'file.txt';
function ipc() {
  const h = (name, fn) => ipcMain.handle(name, (_e, ...args) => fn(...args));
  h('init', () => ({ agents: store.get().agents.map(store.meta), settings: store.get().settings, usage: store.get().usage || null, activeId, file: store.FILE, sock: SOCK,
    claude: !!require('./util').findClaude(), voice: voice.available() }));
  h('agent:load', (id) => { const a = store.agent(id); const r = runners.get(id); activeId = id;
    return a ? { messages: a.messages, ...(r ? r.status() : { busy: false, perms: [] }) } : null; });
  h('send', async (id, text, attach) => {
    const st = store.get().settings;
    if (st.provider === 'ollama' && !(await ollama.ensureRunning())) return { error: 'Ollama isn’t running and wouldn’t start. Open the Ollama app, or switch back to your Claude account in Settings > General.' };
    return sendPrompt(id, text, 'user', cleanAttach(attach));
  });
  h('stop', (id) => { const r = runners.get(id); if (r) r.stop(); });
  h('perm', (id, reqId, allow, opts) => { const r = runners.get(id); if (r) r.decide(reqId, !!allow, opts && typeof opts === 'object' ? { always: !!opts.always, answers: opts.answers } : {}); });
  h('rules:remove', (id, ruleId) => { const a = store.agent(id); if (!a) return; a.allow = a.allow.filter((r) => r.id !== ruleId); store.save(); pushAgents(); return a.allow; });
  h('clear', (id) => {
    const a = store.agent(id); if (!a) return;
    const r = runners.get(id); if (r) { r.stopProcess(); r.busy = false; r.turn = null; }
    store.newChat(a); pushAgents();
    return true;
  });
  // ---- saved chats ----
  const idle = (id) => { const r = runners.get(id); return !(r && r.busy); };
  h('chats:list', (id) => { const a = store.agent(id); return a ? store.listChats(a) : []; });
  h('chats:open', (id, chatId) => {
    const a = store.agent(id); if (!a) return { error: 'No such agent.' };
    if (!idle(id)) return { error: 'This agent is still answering. Stop it first, or wait.' };
    const r = runners.get(id); if (r) r.stopProcess();
    if (!store.openChat(a, String(chatId))) return { error: 'That chat is gone.' };
    pushAgents(); return { ok: true };
  });
  h('chats:patch', (id, chatId, patch) => { const a = store.agent(id); if (!a || !patch) return false; const ok = store.patchChat(a, String(chatId), { title: patch.title, pinned: patch.pinned, archived: patch.archived }); pushAgents(); return ok; });
  h('chats:delete', (id, chatId) => {
    const a = store.agent(id); if (!a) return false;
    if (String(chatId) === a.chatId && !idle(id)) return false;
    const was = a.chatId; const r = runners.get(id); if (r && was === String(chatId)) r.stopProcess();
    const ok = store.deleteChat(a, String(chatId)); pushAgents(); return ok;
  });
  h('chats:search', (q) => store.search(q));
  h('chats:export', async (id, chatId) => {
    const a = store.agent(id); if (!a) return { error: 'No such agent.' };
    const m = store.exportMarkdown(a, String(chatId)); if (!m) return { error: 'That chat is gone.' };
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(os.homedir(), 'Documents', m.name + '.md'), filters: [{ name: 'Markdown', extensions: ['md'] }] });
    if (r.canceled || !r.filePath) return { canceled: true };
    try { fs.writeFileSync(r.filePath, m.text); } catch (e) { return { error: 'Couldn’t save: ' + e.message }; }
    return { ok: true, path: r.filePath };
  });
  h('storage:info', () => store.storageInfo());
  h('agent:save', (data) => {
    const all = store.get().agents;
    let a = all.find((x) => x.id === data.id);
    const clean = {
      name: String(data.name || 'Agent').slice(0, 40), icon: String(data.icon || '').slice(0, 4), color: /^#[0-9a-f]{6}$/i.test(data.color) ? data.color : '#E5B582',
      instructions: String(data.instructions || '').slice(0, 20000), model: String(data.model || '').replace(/[^\w.\[\]:-]/g, '').slice(0, 80), effort: ['low', 'medium', 'high', 'xhigh', 'max'].includes(data.effort) ? data.effort : '', cwd: String(data.cwd || '').slice(0, 500),
      mode: ['default', 'acceptEdits', 'plan'].includes(data.mode) ? data.mode : 'default',
      disabledServers: (data.disabledServers || []).map(String).filter((n) => /^[\w.:-]{1,60}$/.test(n)),
      commands: (data.commands || []).map((c) => ({ name: String(c.name || '').replace(/^\/+/, '').replace(/[^\w-]/g, '').slice(0, 30), prompt: String(c.prompt || '').slice(0, 4000) })).filter((c) => c.name && c.prompt),
    };
    const created = !a;
    if (!a) { a = store.newAgent(clean); all.push(a); }
    else {
      const changed = ['instructions', 'model', 'effort', 'cwd', 'name'].some((k) => a[k] !== clean[k]) || a.mode !== clean.mode || JSON.stringify(a.disabledServers) !== JSON.stringify(clean.disabledServers);
      Object.assign(a, clean);
      // a new brief, model, mode or connector choice takes effect on the next message (the conversation continues)
      const r = runners.get(a.id);
      if (changed && r && !r.busy) r.restart();
    }
    store.save(); pushAgents(); buildTray(); buildMenu();
    if (created) startRecs(a.id);
    return store.meta(a);
  });
  h('agent:duplicate', (id) => {
    const a = store.agent(id); if (!a) return;
    const copy = store.newAgent({ ...JSON.parse(JSON.stringify({ ...a, messages: [], sessionId: null })), id: store.uid(), name: a.name + ' copy', createdAt: Date.now(), chats: [], chatId: null });
    const all = store.get().agents; all.splice(all.indexOf(a) + 1, 0, copy);
    store.save(); pushAgents(); buildTray(); buildMenu();
    return store.meta(copy);
  });
  h('agent:delete', (id) => {
    const all = store.get().agents;
    const i = all.findIndex((x) => x.id === id);
    if (i < 0 || all.length <= 1) return { error: 'Keep at least one agent.' };
    const r = runners.get(id); if (r) { r.stopProcess(); runners.delete(id); }
    all.splice(i, 1); store.removeAgentChats(id);
    store.save(); pushAgents(); buildTray(); buildMenu();
    return { ok: true };
  });
  h('agent:reorder', (ids) => {
    const all = store.get().agents;
    store.get().agents = ids.map((id) => all.find((a) => a.id === id)).filter(Boolean).concat(all.filter((a) => !ids.includes(a.id)));
    store.save(); pushAgents(); buildTray(); buildMenu();
  });
  h('settings:set', (patch) => {
    const s = store.get().settings;
    const hotkeyChanged = patch.hotkey !== undefined && patch.hotkey !== s.hotkey;
    for (const [k, v] of Object.entries(patch)) s[k] = v;
    store.save();
    if (patch.theme && win) win.setBackgroundColor(bgFor(patch.theme));
    if (['useClaudeSetup', 'autoCompact', 'provider', 'ollamaModel', 'safetyCheck', 'apiKeyBase', 'apiKeyModel'].some((k) => patch[k] !== undefined)) for (const r of runners.values()) if (!r.busy) r.restart();
    return hotkeyChanged ? registerHotkey() : { ok: true };
  });
  h('attach:pick', async (kind) => {
    const image = kind === 'image';
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], defaultPath: os.homedir(), filters: image ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }] : undefined });
    if (r.canceled) return { items: [] };
    const items = []; let skipped = 0;
    for (const f of r.filePaths.slice(0, 10)) {
      try {
        const st = fs.statSync(f);
        if (image) {
          const media = IMG[path.extname(f).toLowerCase()];
          if (!media || st.size > 5 * 1024 * 1024) { skipped++; continue; }
          items.push({ name: path.basename(f), media, data: fs.readFileSync(f).toString('base64') });
        } else items.push({ name: path.basename(f), path: f });
      } catch { skipped++; }
    }
    return { items, skipped };
  });
  // quick changes from the message bar: model, thinking level, working folder
  h('agent:patch', (id, patch) => {
    const a = store.agent(id); if (!a || !patch || typeof patch !== 'object') return null;
    const before = JSON.stringify([a.model, a.effort, a.cwd]);
    if (patch.model !== undefined) a.model = String(patch.model).replace(/[^\w.\[\]:-]/g, '').slice(0, 80);
    if (patch.effort !== undefined) a.effort = ['low', 'medium', 'high', 'xhigh', 'max'].includes(patch.effort) ? patch.effort : '';
    if (patch.cwd !== undefined) a.cwd = String(patch.cwd || '').slice(0, 500);
    if (JSON.stringify([a.model, a.effort, a.cwd]) !== before) { const r = runners.get(id); if (r && !r.busy) r.restart(); }
    store.save(); pushAgents();
    return store.meta(a);
  });
  // makes a new folder (asks where) for an agent to work in
  h('folder:create', async (name) => {
    const clean = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/^\.+/, '').trim().slice(0, 60);
    if (!clean) return { error: 'Give the folder a name.' };
    const r = await dialog.showOpenDialog(win, { title: 'Where should “' + clean + '” go?', buttonLabel: 'Create here', properties: ['openDirectory', 'createDirectory'], defaultPath: path.join(os.homedir(), 'Documents') });
    if (r.canceled) return { canceled: true };
    const dir = path.join(r.filePaths[0], clean);
    if (fs.existsSync(dir)) return { error: 'A folder named “' + clean + '” already exists there.' };
    try { fs.mkdirSync(dir); } catch (e) { return { error: 'Couldn’t create the folder: ' + e.message }; }
    return { path: dir };
  });
  h('chooseFolder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: os.homedir() });
    return r.canceled ? null : r.filePaths[0];
  });
  h('addons:search', (o) => addons.search(o || {}));
  h('addons:installed', () => addons.installed());
  h('addons:install', async (id) => { const r = await addons.install(String(id)); if (r.ok) afterAddonChange(String(id), true); return r; });
  h('addons:uninstall', async (id) => { const r = await addons.uninstall(String(id)); if (r.ok) afterAddonChange(String(id), false); return r; });
  h('recs:run', (id) => startRecs(id));
  h('recs:dismiss', (id) => { const a = store.agent(id); if (a && a.recs) { a.recs.dismissed = true; store.save(); pushAgents(); } });
  h('mcp:list', () => mcp.list());
  h('mcp:add', (spec) => mcp.add(spec || {}));
  h('mcp:remove', (name) => mcp.remove(String(name)));
  h('skills:list', (id) => { const a = store.agent(id); return skills.list(a && a.cwd ? a.cwd.replace(/^~(?=\/|$)/, os.homedir()) : os.homedir()); });
  h('env:check', () => checkClaude());
  h('code:save', async (o) => {
    const name = files_name(o && o.name); const a = store.agent(o && o.id);
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(a ? files.workdir(a) : os.homedir(), name) });
    if (r.canceled || !r.filePath) return { canceled: true };
    try { fs.writeFileSync(r.filePath, String(o.content == null ? '' : o.content)); } catch (e) { return { error: 'Couldn’t save: ' + e.message }; }
    return { ok: true, path: r.filePath };
  });
  h('code:saveMany', async (o) => {
    const a = store.agent(o && o.id); const list = Array.isArray(o && o.files) ? o.files.filter((f) => f && typeof f.name === 'string') : [];
    if (!list.length) return { error: 'Nothing to save.' };
    const r = await dialog.showOpenDialog(win, { title: 'Save ' + list.length + ' files to…', buttonLabel: 'Save here', properties: ['openDirectory', 'createDirectory'], defaultPath: a ? files.workdir(a) : os.homedir() });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    try { const done = files.writeMany(r.filePaths[0], list); return { ok: true, dir: r.filePaths[0], count: done.length, first: done[0] }; } catch (e) { return { error: 'Couldn’t save: ' + e.message }; }
  });
  h('file:read', (id, p) => files.read(store.agent(id), p));
  h('file:open', async (id, p) => { const a = store.agent(id); if (!files.allowed(a, p) || !fs.existsSync(p)) return { error: 'Can’t open that file.' }; const e = await shell.openPath(p); return e ? { error: e } : { ok: true }; });
  h('file:reveal', (id, p) => { const a = store.agent(id); if (!files.allowed(a, p) || !fs.existsSync(p)) return { error: 'That file is gone.' }; shell.showItemInFolder(p); return { ok: true }; });
  h('file:copyOut', async (id, paths) => {
    const a = store.agent(id); if (!a || !Array.isArray(paths)) return { error: 'Nothing to copy.' };
    const r = await dialog.showOpenDialog(win, { title: 'Save a copy of ' + paths.length + ' file' + (paths.length === 1 ? '' : 's') + ' to…', buttonLabel: 'Copy here', properties: ['openDirectory', 'createDirectory'], defaultPath: path.join(os.homedir(), 'Documents') });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    try { const done = files.copyMany(r.filePaths[0], a, paths.map(String)); return done.length ? { ok: true, dir: r.filePaths[0], count: done.length } : { error: 'Those files could not be copied.' }; } catch (e) { return { error: e.message }; }
  });
  h('folder:open', (id, kind) => { const a = store.agent(id); return a ? files.openFolder(a, ['finder', 'terminal', 'editor'].includes(kind) ? kind : 'finder', shell) : { error: 'No such agent.' }; });
  h('apikey:status', () => apikey.status(store.get().settings));
  h('apikey:save', async (o) => {
    const r = await apikey.save(o || {}, store.get().settings);
    if (r.ok) { const s = store.get().settings; s.provider = 'apikey'; s.apiKeyBase = r.base; s.apiKeyModel = r.model; store.save(); for (const x of runners.values()) if (!x.busy) x.restart(); }
    return { ...r, env: r.ok ? await checkClaude() : undefined };
  });
  h('apikey:remove', async () => {
    apikey.remove(); const s = store.get().settings; if (s.provider === 'apikey') s.provider = 'claude'; store.save();
    for (const x of runners.values()) if (!x.busy) x.restart(); return { ok: true, env: await checkClaude() };
  });
  h('ollama:status', () => ollama.status());
  h('ollama:install', async () => { const r = await ollama.install((ev) => toWin('setup', ev)); return { ...r, status: await ollama.status() }; });
  h('ollama:pull', async (model) => {
    const r = await ollama.pull(String(model), (ev) => toWin('setup', ev));
    if (r.ok) { const s = store.get().settings; s.provider = 'ollama'; s.ollamaModel = r.model; store.save(); for (const x of runners.values()) if (!x.busy) x.restart(); }
    return r;
  });
  h('ollama:cancel', () => ollama.cancel());
  // the agent templates gallery
  h('templates:list', () => ({ items: templates.TEMPLATES, categories: templates.CATEGORIES }));
  h('templates:add', (tid) => {
    const t = templates.TEMPLATES.find((x) => x.id === tid); if (!t) return { error: 'Unknown template.' };
    const all = store.get().agents;
    const n = all.filter((x) => x.name === t.name || x.name.startsWith(t.name + ' (')).length;
    const a = store.newAgent({ name: n ? `${t.name} (${n + 1})` : t.name, icon: t.icon, color: t.color, instructions: t.instructions, bundle: t.bundle || '',
      commands: JSON.parse(JSON.stringify(t.commands)), starters: JSON.parse(JSON.stringify(t.starters)) });
    all.push(a); store.save(); pushAgents(); buildTray(); buildMenu();
    return { ok: true, id: a.id };
  });
  // voice input
  h('voice:start', (o) => voice.start({ lang: store.get().settings.voiceLang || '', hints: ['Claude', 'Claude Code', ...store.get().agents.map((x) => x.name), ...((o && o.hints) || [])] }, (ev) => toWin('voice', ev)));
  h('voice:stop', () => voice.stop());
  h('voice:cancel', () => voice.cancel());
  h('voice:status', () => voice.status());
  h('voice:locales', () => voice.locales());
  h('voice:settings', (which) => voice.openSettings(which));
  h('voice:selftest', async (text) => { // speaks a sentence with the Mac's own voice, then reads it back through the recognizer
    const f = path.join(os.tmpdir(), 'cd-voice-test-' + Date.now() + '.aiff');
    await new Promise((r) => require('child_process').execFile('/usr/bin/say', ['-o', f, String(text)], r));
    const res = await voice.transcribeFile(f, store.get().settings.voiceLang || '');
    try { fs.unlinkSync(f); } catch {}
    return res;
  });
  h('setup:install', async () => { const r = await setup.install((ev) => toWin('setup', ev)); const env = await checkClaude(); return { ...r, env }; });
  h('setup:login', async (opts) => { const r = await setup.login((ev) => toWin('setup', ev), opts || {}); const env = await checkClaude(); if (r.ok) for (const x of runners.values()) if (!x.busy) x.restart(); return { ...r, env }; });
  h('setup:code', (t) => setup.code(String(t || '')));
  h('setup:cancel', () => setup.cancel());
  h('setup:cmd', () => setup.installCmd());
  h('openExternal', (url) => openExternal(url));
  h('reveal', () => shell.showItemInFolder(store.FILE));
  // a backup is a normal folder with everything (agents, settings and every chat), saved where you choose
  h('backup', async () => {
    store.flush();
    const r = await dialog.showOpenDialog(win, { title: 'Where should the backup go?', buttonLabel: 'Save backup here', properties: ['openDirectory', 'createDirectory'], defaultPath: path.join(os.homedir(), 'Documents') });
    if (r.canceled) return null;
    const dest = path.join(r.filePaths[0], 'Claude Agents backup ' + new Date().toISOString().slice(0, 10));
    try {
      fs.mkdirSync(dest, { recursive: true });
      fs.copyFileSync(store.FILE, path.join(dest, 'data.json'));
      fs.cpSync(path.join(store.DIR, 'chats'), path.join(dest, 'chats'), { recursive: true });
    } catch (e) { return { error: e.message }; }
    return { path: dest };
  });
  h('themeBg', (theme) => { if (win) win.setBackgroundColor(bgFor(theme)); });
  nativeTheme.on('updated', () => toWin('system', nativeTheme.shouldUseDarkColors));
  h('systemDark', () => nativeTheme.shouldUseDarkColors);
}

// ---------- start ----------
// Chromium would otherwise ask for "Claude Agents Safe Storage" in Keychain to encrypt cookies this app does not use.
app.commandLine.appendSwitch('use-mock-keychain');
app.whenReady().then(() => {
  store.load();
  const agents = store.get().agents;
  activeId = store.get().settings.activeId && store.agent(store.get().settings.activeId) ? store.get().settings.activeId : agents[0].id;
  ipc();
  buildMenu();
  buildTray();
  registerHotkey();
  createWindow();
  if (store.get().settings.control) control = startControl(controlApi);
  win.once('ready-to-show', () => { if (!background) showWindow(); });
});

app.on('activate', () => showWindow());
app.on('before-quit', () => {
  quitting = true;
  store.get().settings.activeId = activeId;
  for (const r of runners.values()) r.stopProcess();
  store.flush();
  if (control) control.close();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => {});
