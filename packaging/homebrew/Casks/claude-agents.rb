cask "claude-agents" do
  arch arm: "arm64", intel: "x86_64"

  version "1.0.0"
  sha256 arm:   "REPLACE_ARM64_SHA256",
         intel: "REPLACE_X86_64_SHA256"

  url "https://github.com/GITHUB_USER/claude-agents/releases/download/v#{version}/Claude-Agents-#{arch}.zip"
  name "Claude Agents"
  desc "Run several named, customizable AI agents on top of Claude Code"
  homepage "https://github.com/GITHUB_USER/claude-agents"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: ">= :ventura"

  app "Claude Agents.app"

  # The app is signed ad hoc (no paid Apple certificate). Clearing the "downloaded from the internet" flag
  # lets it open normally, with no Gatekeeper warning.
  postflight do
    system_command "/usr/bin/xattr",
                   args: ["-dr", "com.apple.quarantine", "#{appdir}/Claude Agents.app"]
  end

  zap trash: [
    "~/Library/Application Support/Claude Agents",
    "~/Library/Preferences/app.claudeagents.mac.plist",
    "~/Library/Saved Application State/app.claudeagents.mac.savedState",
  ]
end
