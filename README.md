<h1 align="center">Claude Agents</h1>

<p align="center"><b>A team of AI helpers on your Mac. Each one has its own job, its own instructions, and its own chats.</b><br>
Writing coach, coder, researcher, tutor, game developer, video maker... or build your own in a minute.</p>

<p align="center"><img src="docs/screens/chat.png" alt="Claude Agents: a coding agent builds a small game and lists the files it made" width="860"></p>

## Install

**In your terminal** (open the Terminal app and paste):

**With Homebrew**

Don't have Homebrew yet? Install it first (skip this if you do):
```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

Then install Claude Agents:
```bash
brew install --cask GuyDoesAI/tap/claude-agents
```

**No Homebrew?** Paste this into Terminal:
```bash
curl -fsSL https://raw.githubusercontent.com/GuyDoesAI/claude-agents/main/install.sh | bash
```

Both work on Apple Silicon and Intel Macs, open with no security warning, and update the same way (run the line again). Your chats and settings are kept.

Then open **Claude Agents** from Applications. It walks you through the rest.

<details>
<summary>Prefer a normal download?</summary>

Get the `.dmg` from the [Releases page](../../releases/latest) (`arm64` for Apple Silicon, `x86_64` for Intel). The app is not signed with a paid Apple certificate, so the first time you open a browser-downloaded copy macOS says it cannot verify it. Open **System Settings > Privacy & Security**, scroll down and press **Open Anyway** (or right-click the app and choose **Open**). You only do this once. The Homebrew and Terminal lines above skip this step.
</details>

## What is it?

Claude Agents is a friendly window around [Claude Code](https://claude.com/claude-code). Instead of one chat, you keep several **agents**: each is a helper with a name, a look, instructions you write in plain words, a folder it works in, and skills built in. Pick one from the sidebar and talk to it, type or use your voice.

- **Made for everyone, strong enough for coding.** Agents can read and write files, run commands and search the web, always asking first for anything risky. Code arrives as copyable blocks with a Save button, and a "files changed" card shows exactly what an agent touched.
- **27 ready-made agents** in a gallery (coding, game development, video, writing, learning, career, life and more), each with its own skills. Add one with a click.
- **Three ways to sign in:** your Claude account, an API key (Anthropic or any compatible service), or a free model that runs on your Mac.
- **Private.** No account with us, no tracking. Your chats stay on your Mac.

<p align="center"><img src="docs/screens/templates.png" alt="The template gallery" width="48%"> <img src="docs/screens/sign-in.png" alt="Choose how to sign in" width="48%"></p>

> **Unofficial.** Claude Agents is an independent open-source project. It is not made, endorsed or supported by Anthropic. "Claude" is a trademark of Anthropic.

## What you need
- A Mac (macOS 13 or later) and an internet connection (except for the free local option).
- One of: a Claude Pro, Max, Team or Enterprise plan; an Anthropic API key (or a key and web address from another Anthropic-compatible service); or nothing at all, to use a free model on your Mac.
- Nothing to install first. On first launch the app installs Claude Code for you in one click (from Anthropic's official installer, no password needed), then you sign in or paste a key. Claude Agents never sees your password. An API key is stored in your Mac's Keychain.

## Sign-in options
1. **My Claude account.** Sign in with your browser, like on claude.ai. Needs a paid plan.
2. **An API key.** Works with Anthropic keys (`sk-ant-api…`), Claude Code tokens (`sk-ant-oat…`) and keys from other Anthropic-compatible services (add their web address under "Using another service"). Costs go on the account the key belongs to.
3. **A free model on this Mac.** Installs [Ollama](https://ollama.com) and a model you pick. Free and private, but much less capable than Claude. Best with 16 GB of memory or more.

Switch any time in Settings > General.

## Privacy
Claude Agents has no account system, no analytics and no tracking. Your chats and settings are files in `~/Library/Application Support/Claude Agents/` on your Mac. Messages go only where Claude Code sends them (Anthropic, or your key's service, or your local Ollama). It never starts at login and never uses "bypass permissions" modes.

## Using it
- **Agents** live in the sidebar. `+ Add agent` (⇧⌘N) sets a name, icon, colour, big instructions box, model and working folder. Edit (⌘E), duplicate, reorder or delete any time.
- **Permissions.** An agent can use everything Claude Code can. Reading is automatic; before it changes something you get a plain-language card: **Allow once**, **Always allow** (remembered for that agent, with a line explaining exactly what it covers) or **Deny**. Remembered rules are listed in the agent's settings and can be removed. Chained or risky commands are never covered by a broad rule. Claude Code's own safe commands (like `echo`) never prompt.
- **Voice input.** Press the mic beside the message box (or ⌘⇧D) and talk; your words appear as you speak, ↵ sends. It uses macOS's own speech recognition (on your Mac when your language supports it) through a small helper in `native/`. The first use asks for Microphone and Speech Recognition access.
- **Templates.** The sidebar's Templates button opens a gallery of ready-made agents (writing coach, language tutor, interview coach and more). The first-run welcome tour offers a few too.
- **Chats.** Pick an agent and its recent chats appear under it; click one to continue.
- **Add-ons.** Type `/plugin` (or `/plugin pdf`) in any chat, or open Settings > Add-ons, to search the plugins in Claude's official directories (thousands of them, each bundling skills, connected apps and commands) and add one with a click. Nothing is tied to your machine: it uses Claude Code's own marketplaces, so it works for anyone signed in.
- **Recommendations.** The moment you create an agent, Claude Agents reads its instructions and recommends the add-ons that fit, with a plain reason for each. Add one, add all, or skip. Use Edit > Recommend add-ons to refresh them later.
- **Connected apps.** Account connectors (Gmail, Figma…) and MCP servers show under Add-ons > Connected apps; add your own there. Each agent can switch individual ones off, and every use still asks first.
- **Look.** Light, dark or match your Mac; font, size and density in Settings > Appearance.
- Keyboard: ⌘K agent switcher, ⌘1–9, ⌘L focus input, ⌘. stop, ⌘B sidebar, ⌘, settings.

## Safety model
Claude Agents never uses "bypass permissions" or "skip permissions". Modes are limited to ask (default), accept edits and plan. Your data is one JSON file at `~/Library/Application Support/Claude Agents/data.json` (mode 0600) plus one small file per chat. No passwords are stored. An API key, if you use one, lives in your Mac's Keychain; connector secrets stay in Claude Code.

"Use my Claude Code setup" (General) controls whether your user-level skills, plugins, connectors and saved permission rules apply. Turn it off to use only each agent's own folder.

## Scripting (optional, off by default)
Settings > General > Local control socket exposes a private Unix socket; see `scripts/cdctl.js`.

## Develop
```bash
npm start
```
Push a tag like `v1.0.0` and `.github/workflows/release.yml` builds the app for both chips and attaches it to a GitHub release (the install line above downloads from there).

Voice input needs Xcode or the Command Line Tools to compile `native/dictate.swift` (`scripts/build.sh` does it for you); without them the app still builds, just without the mic button.

Vanilla JS, no framework: `src/` (main process, Claude Code runner, permission rules, skills, MCP) and `ui/` (renderer).

## License
MIT

## Coding

- Code blocks show the file name and language, with **Copy** and **Save** buttons. A reply with several files gets **Save N files…**, which writes them all into a folder you pick.
- When an agent creates or edits files in its folder, a **files changed** card lists them with Open, Show in Finder, Copy contents and a view of the changes. **Save copies…** copies them all somewhere else.
- The folder menu under the message box (📁) can show the agent's working folder in Finder, Terminal or your code editor.
- The templates gallery has 27 agents (Code, Creative, Work, Life and more). Every one ships with its own skills, which load for that agent only.
