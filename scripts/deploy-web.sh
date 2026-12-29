#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
"$ROOT/scripts/build-web.sh"
cd "$ROOT"
cd "$ROOT/src/web"
exec npx cf deploy "$@"
