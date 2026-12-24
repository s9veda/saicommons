#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -z "${ANDROID_HOME:-}" ] && [ -d "$HOME/Library/Android/sdk" ]; then
  export ANDROID_HOME="$HOME/Library/Android/sdk"
fi
if [ -z "${JAVA_HOME:-}" ] && [ -d "/Applications/Android Studio.app/Contents/jbr/Contents/Home" ]; then
  export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
fi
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
exec node "$ROOT/scripts/app-env.mjs" .prod.vars --platform android \
  --require EXPO_PUBLIC_API_URL,EXPO_PUBLIC_API_KEY \
  npx eas-cli@latest build --platform android --profile production --local "$@"
