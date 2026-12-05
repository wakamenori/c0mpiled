#!/usr/bin/env bash
set -euo pipefail

# Copies local native pstack (poteto-mode) into gitignored build context before `wrangler deploy`.
SRC="${PSTACK_ROOT:-$HOME/.gemini/pstack}"
DEST="$(cd "$(dirname "$0")/.." && pwd)/.pstack"

if [ ! -d "$SRC/skills/poteto-mode" ]; then
  echo "ERROR: pstack not found at $SRC (set PSTACK_ROOT to your pstack directory)" >&2
  exit 1
fi

rm -rf "$DEST"
mkdir -p "$DEST"
cp -R "$SRC/." "$DEST/"
echo "Synced native pstack from $SRC -> $DEST"
