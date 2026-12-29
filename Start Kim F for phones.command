#!/bin/zsh
# Double-click to start Kim F on this Mac so that phones on the same Wi-Fi can open it too. The first start takes a few minutes.
cd "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then echo "Node.js 22 or newer is needed. Get it from https://nodejs.org, then double-click this file again."; read -r "?Press Return to close."; exit 1; fi
[ -d node_modules ] || npm ci || { read -r "?The installation did not finish. Press Return to close."; exit 1; }
node scripts/start.mjs --open --wifi || read -r "?Kim F stopped with a problem. Press Return to close."
