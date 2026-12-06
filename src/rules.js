// "Always allow" rules, remembered per agent. They are deliberately narrow: a command prefix,
// a folder, a website, or one tool. Anything that looks like it chains commands is only ever
// allowed as that exact command.
const path = require('node:path');
const os = require('node:os');

const RISKY = new Set(['rm', 'sudo', 'su', 'sh', 'bash', 'zsh', 'fish', 'dash', 'eval', 'exec', 'python', 'python3', 'node', 'perl', 'ruby',
  'php', 'curl', 'wget', 'ssh', 'scp', 'sftp', 'dd', 'chmod', 'chown', 'kill', 'killall', 'pkill', 'mv', 'cp', 'osascript', 'open', 'env',
  'xargs', 'find', 'awk', 'sed', 'tee', 'nc', 'ncat', 'launchctl', 'defaults', 'security', 'diskutil', 'hdiutil', 'npx', 'bunx', 'deno', 'bun']);
const TWO_WORD = new Set(['git', 'npm', 'pnpm', 'yarn', 'docker', 'kubectl', 'cargo', 'go', 'brew', 'pip', 'pip3', 'gh', 'make', 'swift', 'xcodebuild', 'terraform']);
const CHAINING = /[;&|<>`$\n\\(){}]/;

const tilde = (p) => (p.startsWith(os.homedir()) ? '~' + p.slice(os.homedir().length) : p);
const fileOf = (input) => input.file_path || input.notebook_path || input.path || '';
const GROUP = { Write: 'edit', Edit: 'edit', NotebookEdit: 'edit', Read: 'read', Glob: 'read', Grep: 'read' };

function dirFor(file, cwd) {
  const abs = path.resolve(cwd, file);
  const base = cwd && (abs === cwd || abs.startsWith(cwd + path.sep)) ? cwd : path.dirname(abs);
  return base;
}

// the narrowest rule that covers this request, with a plain-language label
function suggest(tool, input = {}, cwd = os.homedir()) {
  cwd = path.resolve(cwd || os.homedir());
  if (tool === 'Bash') {
    const cmd = String(input.command || '').trim();
    if (!cmd) return null;
    const words = cmd.split(/\s+/);
    if (CHAINING.test(cmd) || RISKY.has(path.basename(words[0]))) return { rule: { kind: 'bash-exact', value: cmd }, label: 'Always allow this exact command' };
    const prefix = TWO_WORD.has(words[0]) && words[1] && !words[1].startsWith('-') ? words.slice(0, 2).join(' ') : words[0];
    return { rule: { kind: 'bash-prefix', value: prefix }, label: `Always allow “${prefix} …” commands` };
  }
  if (GROUP[tool]) {
    const f = fileOf(input);
    if (!f) return { rule: { kind: 'tool', value: tool }, label: `Always allow ${tool}` };
    const dir = dirFor(f, cwd);
    return { rule: { kind: GROUP[tool] + '-dir', value: dir }, label: `Always allow ${GROUP[tool] === 'edit' ? 'file changes' : 'reading'} in ${tilde(dir)}` };
  }
  if (tool === 'WebFetch') {
    try { const h = new URL(input.url).hostname; return { rule: { kind: 'host', value: h }, label: `Always allow opening pages on ${h}` }; } catch { return null; }
  }
  if (tool === 'WebSearch') return { rule: { kind: 'tool', value: tool }, label: 'Always allow web searches' };
  if (tool === 'Skill') return { rule: { kind: 'skill', value: String(input.skill || input.command || '') }, label: `Always allow the “${input.skill || 'this'}” skill` };
  if (tool.startsWith('mcp__')) {
    const [, server, name] = tool.split('__');
    return { rule: { kind: 'tool', value: tool }, label: `Always allow “${name || tool}” from ${(server || '').replace(/^claude_ai_/, '').replace(/_/g, ' ')}` };
  }
  if (tool === 'AskUserQuestion' || tool === 'ExitPlanMode') return null;
  return { rule: { kind: 'tool', value: tool }, label: `Always allow ${tool}` };
}

function matches(rule, tool, input = {}, cwd = os.homedir()) {
  cwd = path.resolve(cwd || os.homedir());
  const inside = (dir, file) => { const abs = path.resolve(cwd, file); return abs === dir || abs.startsWith(dir + path.sep); };
  switch (rule.kind) {
    case 'tool': return rule.value === tool;
    case 'bash-exact': return tool === 'Bash' && String(input.command || '').trim() === rule.value;
    case 'bash-prefix': {
      if (tool !== 'Bash') return false;
      const cmd = String(input.command || '').trim();
      return !CHAINING.test(cmd) && (cmd === rule.value || cmd.startsWith(rule.value + ' '));
    }
    case 'edit-dir': return GROUP[tool] === 'edit' && !!fileOf(input) && inside(rule.value, fileOf(input));
    case 'read-dir': return GROUP[tool] === 'read' && !!fileOf(input) && inside(rule.value, fileOf(input));
    case 'host': { if (tool !== 'WebFetch') return false; try { return new URL(input.url).hostname === rule.value; } catch { return false; } }
    case 'skill': return tool === 'Skill' && String(input.skill || input.command || '') === rule.value;
    default: return false;
  }
}

const allowed = (rules, tool, input, cwd) => (rules || []).some((r) => matches(r, tool, input, cwd));

// Things that are not harmful are allowed for every agent without asking:
//  - looking at files and searching (except places that hold secrets), web searches, task lists, skills, helper agents
//  - changing files, but only inside a working folder the user picked for the agent (never the whole home folder,
//    never hidden files or .git)
// Everything else (web pages, connectors, files elsewhere, secrets) still asks. Terminal commands go through the safety check.
const fs = require('node:fs');
const SENSITIVE = /(^|\/)(\.ssh|\.aws|\.gnupg|\.kube|\.docker|\.netrc|\.npmrc|\.pypirc|\.git-credentials|\.config\/(gcloud|gh)|\.env[^/]*|id_(rsa|dsa|ecdsa|ed25519)[^/]*|[^/]*\.(pem|key|p12|pfx|keychain|keychain-db|kdbx)|credentials[^/]*|secrets?[^/]*|\.password-store)(\/|$)|\/Library\/(Keychains|Cookies|Mail|Messages|Safari|Application Support\/(Google|Firefox|BraveSoftware|Microsoft Edge|Arc|AddressBook))|\/etc\/(passwd|shadow|sudoers)|\/(private\/)?var\/db/i;
const PLAIN = new Set(['Glob', 'Grep', 'Read', 'WebSearch', 'TodoWrite', 'Skill', 'Task', 'Agent', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'TaskOutput', 'ToolSearch']);
const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };

// "Ask less": also allow looking at ordinary public web pages and connector calls that only read.
const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|.*\.lan|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|0\.0\.0\.0|\[?::1\]?|.*:.*)$/i;
const READISH = /^(get|list|search|read|fetch|find|query|describe|lookup|show|view|check|count|browse|resolve|preview|poll|status)(_|-|$)/i;
const WRITEISH = /(send|delete|remove|create|update|write|post|publish|pay|buy|purchase|submit|upload|merge|execute|exec|run|deploy|set|add|edit|modify|cancel|approve|reply|comment|invite|transfer|checkout|save|import|install|start|stop|reconnect)/i;
function lessAsk(tool, input) {
  if (tool === 'WebFetch') {
    try { const u = new URL(input.url); return /^https?:$/.test(u.protocol) && !u.username && !u.password && !PRIVATE_HOST.test(u.hostname) && u.search.length < 200; } catch { return false; }
  }
  const m = /^mcp__[^_].*?__(.+)$/.exec(tool);
  if (m) return READISH.test(m[1]) && !WRITEISH.test(m[1].replace(READISH, ''));
  return false;
}

function safeByDefault(tool, input = {}, cwd, folderChosen, level) {
  if (level !== 'careful' && lessAsk(tool, input)) return true;
  const base = path.resolve(cwd || os.homedir());
  const f = fileOf(input);
  const abs = f ? path.resolve(base, f.replace(/^~(?=\/|$)/, os.homedir())) : '';
  if (GROUP[tool] === 'read') {
    const probe = abs || base;
    return !SENSITIVE.test(probe) && !SENSITIVE.test(real(probe)) && !SENSITIVE.test(String(input.glob || ''));
  }
  if (PLAIN.has(tool)) return true;
  if (GROUP[tool] === 'edit') {
    if (!folderChosen || !abs || SENSITIVE.test(abs)) return false;
    const rb = real(base);
    if (!(abs === base || abs.startsWith(base + path.sep))) return false;
    if (path.relative(base, abs).split(path.sep).some((seg) => seg.startsWith('.'))) return false;
    const rd = real(path.dirname(abs));
    return rd === rb || rd.startsWith(rb + path.sep);
  }
  return false;
}

module.exports = { suggest, matches, allowed, safeByDefault };
