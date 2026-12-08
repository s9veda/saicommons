This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

The Expo project is `src/`: `src/index.ts` registers `src/web/App.tsx` as the shared web, iOS, and Android app. Native projects are in `src/ios` and `src/android`. The app uses shared profile, sign-in, and management components from `packages/drawer`. The Cloudflare Worker API is `src/api` and uses Turso.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `src/package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npm start                   # start Expo
npm run web                 # start the web app
npm run ios                 # build and run iOS locally
npm run android             # build and run Android locally
./scripts/launch-api.sh     # start the API Worker
npm run typecheck           # check the API
npm run typecheck:app       # check the app
npm run typecheck:drawer    # check the shared drawer
node --test scripts/scripts.test.mjs  # test launch and deployment scripts
```

Run commands from the repository root. App scripts load the appropriate settings
from `env/.dev.vars` and optional platform overrides; use them instead of
invoking Expo directly. There is currently no lint script. Run relevant
typechecks and tests for code changes. See `README.md` for setup, other tests,
and production build and deployment commands.

For Expo package installation, run `npx expo install <package>` from `src/`
instead of adding packages directly, so Expo resolves SDK-compatible versions.

## Navigation

The app does not use Expo Router. `src/web/App.tsx` renders the home and
authentication states and opens the shared `ProfileDrawer`; drawer components
in `packages/drawer/src/` handle profile and management views. Follow these
patterns unless a navigation migration is explicitly requested.

## Building with EAS

Use `scripts/build-ios.sh` and `scripts/build-android.sh` for EAS production
builds, and the corresponding `scripts/deploy-*.sh` scripts to submit them.
The build scripts upload platform-specific public app configuration before
starting the build. See `README.md` for credentials and configuration.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, use a development build, such as a local build via `npm run ios` or `npm run android`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
