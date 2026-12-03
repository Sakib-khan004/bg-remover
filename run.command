#!/bin/zsh

cd "$(dirname "$0")"

if ! command -v npm >/dev/null 2>&1; then
  echo "npm is not installed. Please install Node.js first."
  read "?Press Enter to close..."
  exit 1
fi

npm run dev -- --host 127.0.0.1 --open
