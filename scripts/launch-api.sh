#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ ! -f .dev.vars || ! -r .dev.vars ]]; then
  echo "A readable .dev.vars is required at the repository root. Copy .dev.vars.example to .dev.vars and configure it." >&2
  exit 1
fi

exec npx wrangler dev --config src/api/wrangler.jsonc --env-file "$ROOT/.dev.vars" "$@"
