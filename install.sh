#!/bin/bash
# Installs Claude Agents on a Mac:   curl -fsSL https://raw.githubusercontent.com/GuyDoesAI/claude-agents/main/install.sh | bash
# Downloading with curl (instead of a browser) means macOS does not flag the app as "from the internet",
# so it opens normally with no warning. The app is signed ad hoc and is never started at login.
set -euo pipefail
REPO="${CLAUDE_AGENTS_REPO:-GuyDoesAI/claude-agents}"
say() { printf '%s\n' "$*"; }
fail() { printf 'Could not install: %s\n' "$*" >&2; exit 1; }
[[ "$(uname -s)" == "Darwin" ]] || fail "Claude Agents is a Mac app."
ARCH="$(uname -m)"; [[ "$ARCH" == "arm64" || "$ARCH" == "x86_64" ]] || fail "unknown chip: $ARCH"
URL="${CLAUDE_AGENTS_URL:-https://github.com/$REPO/releases/latest/download/Claude-Agents-$ARCH.zip}"
DEST="${CLAUDE_AGENTS_DEST:-/Applications}"
if [[ ! -w "$DEST" ]]; then DEST="$HOME/Applications"; mkdir -p "$DEST"; fi
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
say "Downloading Claude Agents ($ARCH)…"
curl -fL --progress-bar "$URL" -o "$TMP/app.zip" || fail "the download failed. Check your internet connection."
ditto -x -k "$TMP/app.zip" "$TMP/x" || fail "the download was not a valid app."
APP="$TMP/x/Claude Agents.app"; [[ -d "$APP" ]] || fail "the download did not contain Claude Agents.app."
xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true
codesign --verify --deep "$APP" 2>/dev/null || fail "the app's signature did not check out, so it was not installed."
if pgrep -f "Claude Agents.app/Contents/MacOS/Claude Agents" >/dev/null; then say "Closing the running Claude Agents…"; osascript -e 'tell application "Claude Agents" to quit' 2>/dev/null || true; sleep 2; fi
if [[ -e "$DEST/Claude Agents.app" ]]; then mv "$DEST/Claude Agents.app" "$TMP/Claude Agents.previous.app"; fi
ditto "$APP" "$DEST/Claude Agents.app"
say "Installed: $DEST/Claude Agents.app"
say "Open it from Launchpad or Applications. Your chats and settings are kept when you update."
