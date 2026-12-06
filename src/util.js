const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Claude has to sign in with your own login: keys and session settings this app happened
// to be started with (from a terminal, or another Claude) must never reach it.
function cleanEnv(env = process.env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (/^ANTHROPIC_/.test(k) || /^CLAUDE/.test(k) || /^ELECTRON_/.test(k)) continue;
    out[k] = v;
  }
  out.PATH = [path.join(os.homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':');
  out.LANG = out.LANG || 'en_US.UTF-8';
  return out;
}

// Finds the `claude` command wherever the official installer, npm, Homebrew, nvm or Volta put it.
let found = null, missUntil = 0;
function findClaude() {
  const override = process.env.CD_CLAUDE; // for testing and unusual setups
  if (override) return fs.existsSync(override) ? override : null;
  if (found && fs.existsSync(found)) return found;
  found = null;
  const home = os.homedir();
  const list = ['.local/bin/claude', '.claude/local/claude', '.npm-global/bin/claude', '.volta/bin/claude', '.bun/bin/claude', '.yarn/bin/claude'].map((p) => path.join(home, p))
    .concat(['/opt/homebrew/bin/claude', '/usr/local/bin/claude', '/usr/bin/claude']);
  try { const root = path.join(home, '.nvm/versions/node'); for (const v of fs.readdirSync(root)) list.push(path.join(root, v, 'bin/claude')); } catch {}
  for (const p of list) if (fs.existsSync(p)) return (found = p);
  if (Date.now() < missUntil) return null;
  // last resort: ask the user's own shell, which knows their PATH
  try {
    const out = require('node:child_process').execFileSync(process.env.SHELL || '/bin/zsh', ['-lc', 'command -v claude'], { timeout: 4000, env: { HOME: home, USER: os.userInfo().username, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' }, stdio: ['ignore', 'pipe', 'ignore'] });
    const p = String(out).trim().split('\n').pop();
    if (p && p.startsWith('/') && fs.existsSync(p)) return (found = p);
  } catch {}
  missUntil = Date.now() + 10000;
  return null;
}
const forgetClaude = () => { found = null; missUntil = 0; };

// A plain-language description of what a tool wants to do, for Allow cards.
function describe(tool, input = {}) {
  const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + '\n…' : s; };
  const mcp = /^mcp__([^_].*?)__(.+)$/.exec(tool);
  switch (tool) {
    case 'Bash': return { title: 'Run a command on your Mac', explain: 'Commands can change or delete files and settings. Allow it only if it looks right.', detail: clip(input.command, 2000), note: input.description || '' };
    case 'Write': return { title: 'Create or replace a file', explain: 'If the file exists, its contents will be replaced.', detail: clip(input.file_path, 400) + '\n\n' + clip(input.content, 1800) };
    case 'Edit': return { title: 'Change a file', explain: 'Replaces part of a file with new text.', detail: clip(input.file_path, 400) + '\n\n− ' + clip(input.old_string, 700) + '\n+ ' + clip(input.new_string, 700) };
    case 'NotebookEdit': return { title: 'Change a notebook', explain: 'Edits a cell in a Jupyter notebook.', detail: clip(input.notebook_path, 400) + '\n\n' + clip(input.new_source, 1200) };
    case 'WebFetch': return { title: 'Open a web page', explain: 'Downloads the page so Claude can read it. Page text can try to give Claude instructions; Claude is told to ignore those.', detail: clip(input.url, 600) + (input.prompt ? '\n\n' + clip(input.prompt, 400) : '') };
    case 'WebSearch': return { title: 'Search the web', explain: 'Sends this search to a search engine.', detail: clip(input.query, 600) };
    case 'Read': return { title: 'Read a file', explain: 'This file is outside the folder this agent works in.', detail: clip(input.file_path, 600) };
    case 'Skill': return { title: 'Use a skill', explain: 'Skills are saved instructions that can lead Claude to run more tools.', detail: clip(input.skill || input.command, 200) + (input.args ? '\n' + clip(input.args, 400) : '') };
    case 'Task': return { title: 'Start a helper agent', explain: 'Claude wants to hand part of the work to a helper.', detail: clip(input.description || input.prompt, 800) };
    case 'ExitPlanMode': return { kind: 'plan', title: 'Approve this plan?', explain: 'Claude was only planning. If you approve, it can start making changes (you will still be asked about each action).', detail: clip(input.plan, 6000) };
    case 'AskUserQuestion': return { kind: 'question', title: 'Claude has a question', explain: '', detail: '', questions: Array.isArray(input.questions) ? input.questions : [] };
  }
  if (mcp) return { title: `Use a connector: ${mcp[2].replace(/_/g, ' ')}`, explain: `From ${mcp[1].replace(/^claude_ai_/, '').replace(/_/g, ' ')}. Connectors can read or change data in another service.`, detail: clip(JSON.stringify(input, null, 1), 1500) };
  return { title: `Use ${tool}`, explain: '', detail: clip(JSON.stringify(input, null, 1), 1500) };
}

// one line for the tool chip in the conversation
function summary(tool, input = {}) {
  const one = (s) => String(s ?? '').replace(/\s+/g, ' ').slice(0, 110);
  if (tool === 'Skill') return one(input.skill || input.command);
  if (tool === 'Bash') return one(input.description || 'Ran a command'); // the command itself is inside, one click away
  return one(input.command || input.file_path || input.notebook_path || input.url || input.query || input.pattern || input.path || '');
}

// is `claude` installed and signed in?  resolves { installed, loggedIn, method, version }
function checkClaude() {
  const { execFile } = require('node:child_process');
  const bin = findClaude();
  if (!bin) return Promise.resolve({ installed: false });
  return new Promise((resolve) => {
    execFile(bin, ['auth', 'status'], { env: cleanEnv(), timeout: 15000 }, (err, out) => {
      let info = {};
      try { info = JSON.parse(out); } catch {}
      execFile(bin, ['--version'], { env: cleanEnv(), timeout: 8000 }, (_e, v) => resolve({ installed: true, loggedIn: !!info.loggedIn, method: info.authMethod || '', version: String(v || '').trim() }));
    });
  });
}

module.exports = { cleanEnv, findClaude, forgetClaude, describe, summary, checkClaude };
