#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
for arg in "$@"; do
  case "$arg" in
    --platform|--platform=*|-p|-p*|--profile|--profile=*|-e|-e*)
      echo "Platform and profile overrides are not supported by this script." >&2
      exit 1
      ;;
    --help|-h)
      cd "$ROOT/src"
      exec npx eas-cli@latest build --help
      ;;
  esac
done

cd "$ROOT/src"
exec node "$ROOT/scripts/app-env.mjs" .prod.vars --platform ios \
  --require EXPO_PUBLIC_API_URL,EXPO_PUBLIC_API_KEY \
  npx eas-cli@latest build --platform ios --profile production --local "$@"
