#!/bin/bash
# Publishes a release: builds both Mac versions, uploads them to GitHub, and updates the Homebrew tap.
# One-time setup:  brew install gh && gh auth login        (you sign in; this script never sees your password)
# Then:            bash scripts/release.sh 1.0.0
set -euo pipefail
cd "$(dirname "$0")/.."
VER="${1:?usage: scripts/release.sh VERSION   (for example 1.0.0)}"
command -v gh >/dev/null || { echo "Install the GitHub command line first:  brew install gh && gh auth login" >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Sign in first:  gh auth login" >&2; exit 1; }
USER_NAME="$(gh api user --jq .login)"
REPO="$USER_NAME/claude-agents"; TAP="$USER_NAME/homebrew-tap"
SP="$(mktemp -d)"; trap 'rm -rf "$SP"' EXIT

# 1. both builds (Apple Silicon from the local Electron, Intel from a downloaded Intel Electron). SKIP_BUILD=1 reuses what is in dist/.
if [[ -z "${SKIP_BUILD:-}" ]]; then
ELECTRON_VER="$(node -p "require('./node_modules/electron/package.json').version")"
bash scripts/build.sh --zip --dmg
mkdir -p "$SP/x64" && (cd "$SP/x64" && echo '{"name":"x","version":"1.0.0","private":true}' > package.json \
  && npm_config_arch=x64 npm install "electron@$ELECTRON_VER" --no-audit --no-fund >/dev/null \
  && npm_config_arch=x64 electron_config_arch=x64 node node_modules/electron/install.js)
ELECTRON_APP="$SP/x64/node_modules/electron/dist/Electron.app" bash scripts/build.sh --zip --dmg
fi

# 2. the repository and the release
sed -i '' "s/YOUR-GITHUB-USERNAME/$USER_NAME/g" install.sh README.md
git rev-parse --git-dir >/dev/null 2>&1 || git init -b main
# commits are public: use GitHub's private no-reply address, never your real email
git config user.name "$USER_NAME"; git config user.email "$(gh api user --jq '(.id|tostring)+"+"+.login')@users.noreply.github.com"
git add -A; git diff --cached --quiet || git commit -qm "Claude Agents $VER"
gh repo view "$REPO" >/dev/null 2>&1 || gh repo create "$REPO" --public --source=. --remote=origin --push \
  --description "Run several named, customizable AI agents on your Mac, on top of Claude Code."
git push -u origin main 2>/dev/null || true
gh release create "v$VER" dist/Claude-Agents-*.zip dist/Claude-Agents-*.dmg --repo "$REPO" --title "Claude Agents $VER" --generate-notes

# 3. the Homebrew tap (brew install --cask USER/tap/claude-agents)
ARM_SHA="$(shasum -a 256 dist/Claude-Agents-arm64.zip | cut -d' ' -f1)"; X64_SHA="$(shasum -a 256 dist/Claude-Agents-x86_64.zip | cut -d' ' -f1)"
gh repo view "$TAP" >/dev/null 2>&1 || gh repo create "$TAP" --public --description "Homebrew tap for Claude Agents"
rm -rf "$SP/tap"; gh repo clone "$TAP" "$SP/tap" -- -q; mkdir -p "$SP/tap/Casks"
sed -e "s/GITHUB_USER/$USER_NAME/g" -e "s/^  version .*/  version \"$VER\"/" -e "s/REPLACE_ARM64_SHA256/$ARM_SHA/" -e "s/REPLACE_X86_64_SHA256/$X64_SHA/" \
  packaging/homebrew/Casks/claude-agents.rb > "$SP/tap/Casks/claude-agents.rb"
(cd "$SP/tap" && git add -A && git commit -qm "claude-agents $VER" && git push -q)
echo; echo "Done. People can now install with:"
echo "  brew install --cask $USER_NAME/tap/claude-agents"
echo "  curl -fsSL https://raw.githubusercontent.com/$REPO/main/install.sh | bash"
