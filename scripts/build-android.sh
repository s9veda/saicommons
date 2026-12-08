#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
for arg in "$@"; do
  case "$arg" in
    --platform|--platform=*|-p|-p*|--profile|--profile=*|-e|-e*|--local)
      echo "Platform, profile, and local build overrides are not supported by this script." >&2
      exit 1
      ;;
    --help|-h)
      cd "$ROOT/src"
      exec npx eas-cli@latest build --help
      ;;
  esac
done
node "$ROOT/scripts/app-env.mjs" .prod.vars --platform android node "$ROOT/scripts/upload-native-config.mjs" android
cd "$ROOT/src"
exec npx eas-cli@latest build --platform android --profile production "$@"
