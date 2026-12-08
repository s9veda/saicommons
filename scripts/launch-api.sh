#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ ! -f env/.dev.vars || ! -r env/.dev.vars ]]; then
  echo "A readable env/.dev.vars is required. Copy env/.dev.vars.example to env/.dev.vars and configure it." >&2
  exit 1
fi

exec npx wrangler dev --config src/api/wrangler.jsonc --env-file "$ROOT/env/.dev.vars" "$@"
