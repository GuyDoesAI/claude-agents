#!/bin/bash
# Compiles the dictation helper (needs Xcode or the Command Line Tools). Output: native/build/dictate, for Apple silicon and Intel.
# If swiftc is missing the app still builds; the microphone button is simply hidden.
set -euo pipefail
cd "$(dirname "$0")/../native"
mkdir -p build
command -v swiftc >/dev/null || { echo "swiftc not found; skipping the dictation helper" >&2; rm -f build/dictate; exit 0; }
for A in arm64 x86_64; do
  swiftc -O -swift-version 5 -target "$A-apple-macos13.0" dictate.swift -o "build/dictate-$A" \
    -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker dictate-Info.plist
done
lipo -create build/dictate-arm64 build/dictate-x86_64 -output build/dictate
rm -f build/dictate-arm64 build/dictate-x86_64
codesign --force --sign - --identifier app.claudeagents.mac.dictate build/dictate
echo "Built native/build/dictate"
