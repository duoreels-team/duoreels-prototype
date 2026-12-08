#!/bin/bash
# Double-click to rebuild the web app (app-web/) from the Expo source.
cd "$(dirname "$0")"
echo "1/2 Installing packages (first time takes a few minutes)…"
npm install || { echo "npm install failed. Tell Claude."; read -n 1; exit 1; }
echo "2/2 Building the web app…"
if npm run build:web; then echo; echo "DONE. The web app is rebuilt in app-web/. You can close this window."; else echo; echo "Build failed. Tell Claude."; fi
