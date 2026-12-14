#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

if [ ! -d "node_modules" ]; then
  echo "Installing dependencies..."
  npm install
fi

if [ ! -f "dist/index.html" ] || [ ! -f "dist-electron/main.cjs" ]; then
  echo "Building JIRA Desktop renderer and Electron main process..."
  npm run build
fi

exec "./node_modules/.bin/electron" .
