#!/bin/bash
# Builds "Claude Agents.app" from an Electron runtime, then (with --install) copies it to /Applications.
# Runtime lookup: $ELECTRON_APP, then ./node_modules/electron (run `npm install` once). Does not register a login item.
set -euo pipefail
cd "$(dirname "$0")/.."
SRC="$PWD"
ELECTRON="${ELECTRON_APP:-$SRC/node_modules/electron/dist/Electron.app}"
[[ -d "$ELECTRON" ]] || { echo "Electron runtime not found at $ELECTRON. Run 'npm install' first (or set ELECTRON_APP)." >&2; exit 1; }
OUT="$(mktemp -d)"
STAGE=""
trap 'rm -rf "$OUT" "$STAGE"' EXIT # the build is large; never leave copies behind
APP="$OUT/Claude Agents.app"
ditto "$ELECTRON" "$APP"
C="$APP/Contents"
mv "$C/MacOS/Electron" "$C/MacOS/Claude Agents"
rm -rf "$C/Resources/default_app.asar"
mkdir -p "$C/Resources/app"
cp -R package.json src ui builtin "$C/Resources/app/"
mkdir -p "$C/Resources/app/assets"
cp assets/menubarTemplate.png assets/menubarTemplate@2x.png "$C/Resources/app/assets/"
bash scripts/build-native.sh >&2 || true
[[ -f native/build/dictate ]] && cp native/build/dictate "$C/Resources/dictate"
cp assets/ClaudeAgents.icns "$C/Resources/ClaudeAgents.icns"
rm -f "$C/Resources/electron.icns"
P="$C/Info.plist"
set_plist() { /usr/libexec/PlistBuddy -c "Set :$1 $2" "$P" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$P"; }
set_plist CFBundleName "Claude Agents"
set_plist CFBundleDisplayName "Claude Agents"
set_plist CFBundleExecutable "Claude Agents"
set_plist CFBundleIdentifier "app.claudeagents.mac"
set_plist CFBundleIconFile "ClaudeAgents.icns"
VER=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' package.json | head -1)
set_plist CFBundleShortVersionString "${VER:-1.0.0}"
set_plist CFBundleVersion "${VER:-1.0.0}"
set_plist LSApplicationCategoryType "public.app-category.developer-tools"
set_plist NSHumanReadableCopyright "Claude Agents contributors. Unofficial: not affiliated with or endorsed by Anthropic."
set_plist NSMicrophoneUsageDescription "Claude Agents uses the microphone only while you are dictating a message."
set_plist NSSpeechRecognitionUsageDescription "Claude Agents turns your speech into text for the message you are dictating. It uses on-device recognition when your Mac has it."
# drop Electron's own usage-description and update-feed leftovers that mention Electron
/usr/libexec/PlistBuddy -c "Delete :ElectronAsarIntegrity" "$P" 2>/dev/null || true
xattr -cr "$APP"
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"
echo "Built $APP"
WANT=" $* "
if [[ "$WANT" == *" --install "* ]]; then
  if pgrep -f "Claude Agents.app/Contents/MacOS/Claude Agents" >/dev/null; then echo "Quit Claude Agents first." >&2; exit 1; fi
  TARGET="/Applications/Claude Agents.app"
  PREV="${TMPDIR:-/tmp}/Claude Agents.previous.app"; rm -rf "$PREV"
  if [[ -e "$TARGET" ]]; then mv "$TARGET" "$PREV"; fi
  ditto "$APP" "$TARGET"
  echo "Installed $TARGET"
fi
ARCH=$(lipo -archs "$C/MacOS/Claude Agents" | awk '{print $1}')
if [[ "$WANT" == *" --zip "* ]]; then
  mkdir -p dist
  rm -f "$SRC/dist/Claude-Agents-$ARCH.zip"
  ditto -c -k --sequesterRsrc --keepParent "$APP" "$SRC/dist/Claude-Agents-$ARCH.zip"
  echo "Made $SRC/dist/Claude-Agents-$ARCH.zip"
fi
if [[ "$WANT" == *" --dmg "* ]]; then
  mkdir -p dist
  DMG="$SRC/dist/Claude-Agents-$ARCH.dmg"
  STAGE="$(mktemp -d)"
  ditto "$APP" "$STAGE/Claude Agents.app"
  ln -s /Applications "$STAGE/Applications"
  rm -f "$DMG"
  hdiutil create -volname "Claude Agents" -srcfolder "$STAGE" -ov -format UDZO "$DMG" >/dev/null
  echo "Made $DMG"
fi
