#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
"$ROOT/scripts/build-web.sh"
cd "$ROOT"
exec npx wrangler deploy --config src/web/wrangler.jsonc "$@"
