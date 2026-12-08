#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

for arg in "$@"; do
  case "$arg" in
    --secrets-file|--secrets-file=*)
      echo "deploy-api.sh uses env/.prod.vars; do not pass --secrets-file." >&2
      exit 1
      ;;
    --dry-run|-h|--help)
      exec npx wrangler deploy --config src/api/wrangler.jsonc "$@"
      ;;
  esac
done

if [[ ! -f env/.prod.vars || ! -r env/.prod.vars ]]; then
  echo "A readable env/.prod.vars is required to deploy the API." >&2
  exit 1
fi

node -e '
  const { readFileSync } = require("node:fs");
  const { parseEnv } = require("node:util");
  const values = parseEnv(readFileSync(0, "utf8"));
  if (Object.keys(values).length === 0) {
    console.error("env/.prod.vars contains no variables.");
    process.exit(1);
  }
  process.stdout.write(JSON.stringify(values));
' < env/.prod.vars | npx wrangler deploy --config src/api/wrangler.jsonc --secrets-file /dev/stdin "$@"
