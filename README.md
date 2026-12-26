# saicommons

Shared registration/login API, centers, and user management for Sai apps. The
API is a TypeScript Cloudflare Worker backed by Turso (libSQL); email OTPs are
sent through Brevo. The Expo Admin app runs on web, iOS, and Android.

- [Design and API reference](docs/DESIGN.md)
- [Reusable profile drawer](packages/drawer/README.md)

## Account deletion

Deleting an account marks it deleted (`users.deleted_at`) and keeps its data.
Managers can restore it from the Users screen ("Deleted" filter).
Administrator accounts cannot be deleted; another administrator must remove
their access first.

Before deploying this to an existing database, run:

```sql
ALTER TABLE users ADD COLUMN deleted_at TEXT;
```

Permanent deletion (administrators only) first calls `/account-cleanup` on
`saibhajanstudio-api` and `saimantrajapam-api` through the service bindings in
`src/api/wrangler.jsonc`. Set the same long random `ACCOUNT_CLEANUP_SECRET` for
all three Workers, and deploy the two app APIs before this one. If an app cannot
be cleaned, the account is not erased. Locally, permanent deletion needs the
sibling APIs running under `wrangler dev`, or remove the `services` block.

## Repository layout

- `src/api/`: Worker and Wrangler configuration.
- `database/`: database initialization SQL.
- `src/web/`: shared Admin app UI; `src/index.ts` is its Expo entry point.
- `src/ios/`, `src/android/`: generated native projects (Continuous Native Generation; gitignored).
- `packages/drawer/`: shared profile, sign-in, feedback, and management components.
- `scripts/`: launch, build, and deployment scripts.
- `tests/`: API, database preflight, feedback, merge, and smoke tests.

## Local setup

Prerequisites: Node.js and npm, a Turso database and CLI, and an API client key.
Native builds additionally need Xcode/CocoaPods on macOS or Android Studio and
the Android SDK. The smoke test needs Node.js 22.5 or later.

From the repository root:

```sh
npm install
npm install --prefix src
cp env/.env.vars.example env/.dev.vars
```

Edit `env/.dev.vars` with the Turso URL/token, a session secret, an admin
key, client keys, and allowed browser origins. For local OTP testing, leaving
`BREVO_API_KEY` empty logs codes to the Worker console instead of sending
email; never rely on that behavior in production. Set `EXPO_PUBLIC_API_URL`
and `EXPO_PUBLIC_API_KEY` in `env/.dev.vars` to the API URL and the matching
`admin-web` client key. Allow the exact web origin (including port), for
example `http://localhost:8081`, in `ALLOWED_ORIGINS`.

If the web app says it cannot reach the server, check the browser console
and Network tab. A CORS preflight rejected with 403 means the browser origin
is not permitted by the API Worker's `ALLOWED_ORIGINS`. Expo may choose another
port when 8081 is occupied, so add the origin shown in the address bar (for
example `http://localhost:8082`); `localhost` and `127.0.0.1` are different
origins. For a deployed Worker, update its `ALLOWED_ORIGINS` secret, retaining
all existing origins. Updating the local `env/.dev.vars` does not change a remote
Worker. A network failure can also mean the API URL is incorrect or the
server is unavailable.

Initialize a **new** database, then start the Worker and web app in separate
terminals:

```sh
turso db shell YOUR_DATABASE < database/schema.sql
./scripts/launch-api.sh  # normally http://localhost:8787
```

For an existing database, do not apply the fresh schema directly; use the
preflight and upgrade procedure in the [design](docs/DESIGN.md#upgrade-and-preflight).
The preflight script reads `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` from the
process environment; it does not read `env/.dev.vars`.

```sh
./scripts/launch-web.sh
```

The app accepts approved users. Administrators can manage centers and users;
center editors can manage users in their assigned centers. Provision the first
administrator through the server-to-server
admin API using `ADMIN_API_KEY`; do not put that key in the app.

The profile drawer offers English, Spanish, Hindi, French, Italian, Russian,
Telugu, and Tamil. System language is the default; a manual selection is saved
locally on the device or browser, not in the account. Unsupported device
languages fall back to English. API error messages may still appear in English.

For native development, add separate `admin-ios` and `admin-android` entries
to `API_KEYS` and configure each build with its matching client key. Set
`EXPO_PUBLIC_API_URL` to an address reachable from the emulator or device;
`localhost` on a phone refers to the phone. Use HTTPS for deployed services.
Expo inlines `EXPO_PUBLIC_*` values into the app, so client keys are
identifiers, not secrets. Never put `ADMIN_API_KEY` or other server secrets in
an app.

## Environment variables

The local API launch script loads `env/.dev.vars` (copied from
`env/.env.vars.example`) using Wrangler's `--env-file`; Wrangler expands `$VAR` and
`${VAR}` references in this file. For deployment, `scripts/deploy-api.sh` reads the
`env/.prod.vars` and uploads its entries as Worker secrets. Never
commit actual secrets.

If upgrading an existing checkout, move the root `.dev.vars*` and `.prod.vars*`
files into `env/`, preserving their names and checking for existing files before
moving them. Scripts do not fall back to the old root locations.

| Worker variable | Purpose |
| --- | --- |
| `SESSION_SECRET` | Required long random secret for signing sessions and hashing OTPs. Changing it invalidates existing sessions and outstanding OTPs. |
| `API_KEYS` | Comma-separated `client=key` pairs for app clients. Use a distinct key for each client; clients send the key value in `X-API-Key`. Without a valid entry, client requests are rejected. |
| `ADMIN_API_KEY` | Server-to-server secret for administrative operations. Keep it separate from `SESSION_SECRET` and out of apps. |
| `ALLOWED_ORIGINS` | Comma-separated browser origins or supported wildcard patterns, including scheme and port. Empty means requests with an `Origin` are rejected; requests without one are not restricted by this setting. |
| `TURSO_DATABASE_URL` | Required Turso database URL, for example `libsql://...`. |
| `TURSO_AUTH_TOKEN` | Required Turso authentication token; scope it to the database. |
| `BREVO_API_KEY` | Brevo email API key. If empty, OTPs are logged instead of emailed, including in production; always configure it for production. |
| `BREVO_SENDER_EMAIL` | Sender email; use a sender verified with Brevo. Defaults to `noreply@example.org` when unset. |
| `BREVO_SENDER_NAME` | Email sender name and brand; defaults to `Sai Commons` when unset. |
| `OTP_EMAIL_PER_MINUTE` | Maximum OTP requests per email in a rolling minute; default `1`. |
| `OTP_EMAIL_PER_HOUR` | Maximum OTP requests per email in a rolling hour; default `5`. |
| `OTP_IP_PER_HOUR` | Maximum OTP requests per client IP in a rolling hour; default `20`. |
| `OTP_TTL_MINUTES` | OTP lifetime in minutes; default `10`. |
| `OTP_MAX_ATTEMPTS` | Maximum verification attempts per code; default `5`. |
| `APP_REVIEW_EMAIL` | Optional app-store review account email; may match Sai Bhajan Studio's review account. |
| `APP_REVIEW_PASSWORD` | Secret review password, at least 12 characters; may match Sai Bhajan Studio's review password. |
| `REVIEW_LOGIN_CENTER_ID` | ID of the dedicated demo center the review account edits. |
| `REVIEW_LOGIN_CLIENTS` | Comma-separated `API_KEYS` client IDs permitted to use review login, such as `admin-android,admin-ios`. |

OTP settings must be positive integers; invalid values cause OTP requests and
verification to fail until corrected. Limits apply jointly to sign-in and
sign-up and do not change Brevo's own account limits. A code's lifetime is
fixed when issued; changes to the attempt limit apply to outstanding codes.
Restart the local API after changing `env/.dev.vars`, or deploy the API after
changing `env/.prod.vars`. Review-login limits are separate.

`ALLOWED_ORIGINS` supports wildcard ports such as `http://localhost:*` (any
port, including the default) and wildcard subdomains such as
`https://*.s9veda.org` (the bare domain and one subdomain level, not nested
subdomains). A wildcard subdomain may also specify a port or `:*`. Schemes and
non-wildcard ports must match. Invalid wildcard patterns do not match and are
logged when evaluated; a standalone `*` is not supported. Use these patterns
only for domains you trust: CORS is not authentication and does not replace
API authorization.

App launch commands load `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_API_KEY`, and the
optional `EXPO_PUBLIC_ENABLE_SELF_REGISTRATION` from `env/.dev.vars`; production
builds load them from `env/.prod.vars`. Expo dotenv loading is disabled for these commands
so other env files cannot override the selected configuration. The remaining
entries are not passed to Expo from the vars file. Use the provided npm scripts
instead of invoking Expo directly.

For platform-specific local app settings, optionally create `env/.dev.vars.web`,
`env/.dev.vars.ios`, or `env/.dev.vars.android`. Values in the
selected file override `env/.dev.vars`; omitted values retain their shared defaults.
For example, `env/.dev.vars.android` might contain:

```dotenv
EXPO_PUBLIC_API_URL=http://10.0.2.2:8787
EXPO_PUBLIC_API_KEY=replace-admin-android
```

Add the corresponding client key to the API's `API_KEYS`. These files affect
only the matching platform launch commands, not the local API, production
builds, or the platform-neutral `start` command. Run a separate Expo process
for each platform when using different settings, and restart it after changes.
The override files are gitignored; do not put server secrets in app settings.

For production builds, `env/.prod.vars.web`, `env/.prod.vars.ios`, and
`env/.prod.vars.android` work the same way, overriding only their corresponding
app's public settings. The API deployment continues to use `env/.prod.vars` alone.

The web privacy policy is served without requiring sign-in. Its source is
`src/public/privacy.html`; the app links to `/privacy.html` (Cloudflare
redirects that to `/privacy`). Update it when data handling or service
providers change.

### App-store review access

Review login is disabled until all four review settings are configured on the
API Worker. Use the same `APP_REVIEW_EMAIL` and `APP_REVIEW_PASSWORD` values as
Sai Bhajan Studio; do not commit or put the password in the app. Set them as
Worker secrets with `npx wrangler secret put NAME --config src/api/wrangler.jsonc`
(replace `NAME` with each setting name). Configure `REVIEW_LOGIN_CLIENTS` with
the actual Admin client IDs already present in `API_KEYS`, including the web
client ID if web review access is needed. The client ID is the name on the
left side of the `API_KEYS` entry, not necessarily the web Worker name.

Create a dedicated demo center containing only synthetic data, and create the
review account with the configured email as an editor of **only** that center.
It must not be an administrator or belong to any other center. Editors can
view users associated with their center, so never associate real user records
with the demo center. Enter the same email and password in Play Console or App
Store Connect, and instruct reviewers to select **App store review access**.
If that email already belongs to a non-demo account in Sai Commons, do not
reassign that account or add its real data to the demo center; use an isolated
review database instead.

Review sign-in is rate-limited and cannot edit or delete its own account.
Changing or removing any review setting invalidates existing review sessions.
Normal OTP sign-in remains unchanged. Deploy the API and rebuild the native app
or web app after configuring this feature; setting local `env/.dev.vars` does not
configure a deployed Worker. Alternatively, add the review settings to the
root `env/.prod.vars` and deploy using `scripts/deploy-api.sh`.

| Expo variable | Purpose |
| --- | --- |
| `EXPO_PUBLIC_API_URL` | API base URL without `/v1`. It must be reachable from the device; native requires a URL. Empty on web uses the current origin. Use HTTPS for deployed services. |
| `EXPO_PUBLIC_API_KEY` | Key **value** from the matching Worker's `API_KEYS` entry, such as `admin-web`; required for requests. Use the appropriate key for each platform. |
| `EXPO_PUBLIC_ENABLE_SELF_REGISTRATION` | Set to `true` to show account creation in the admin app; otherwise it is disabled. |

Expo embeds `EXPO_PUBLIC_*` values in the app, so they are not secrets. Never
put Worker secrets, including `ADMIN_API_KEY`, in `EXPO_PUBLIC_*` variables.

### Testing self-registration

Set `EXPO_PUBLIC_ENABLE_SELF_REGISTRATION=true` in `env/.dev.vars` and restart the
app. Open the profile drawer, use **Sign up**, enter a name and email,
select a center, and verify the emailed code. The account is then pending
approval. An administrator or an editor for all of its centers can approve it
in **Users**. They can also reject a previously approved non-admin user,
ending existing sessions; a rejected user can later be approved again.
Approved viewers can sign in but cannot manage centers or users.
If the email already belongs to an account, verification reports
that it already exists and directs the user to sign in instead.

Use an isolated test database when testing: local and deployed APIs may point
to the same database. The flag only hides or shows the app UI; it does not
disable the API registration endpoints. For a web export, set the flag in
`env/.prod.vars` or `env/.prod.vars.web` before building. For EAS builds, set it in
`env/.prod.vars` or the appropriate native platform override. Omit it or set it to
`false` to disable the UI.

## Scripts

Paths below are relative to the repository root; the scripts also work when
invoked by absolute path from another working directory.

| Script | Purpose |
| --- | --- |
| `scripts/launch-api.sh` | Start the local API Worker using `env/.dev.vars` |
| `scripts/launch-web.sh` | Start the web development server |
| `scripts/launch-ios.sh` | Build and run the iOS app locally |
| `scripts/launch-android.sh` | Build and run the Android app locally |
| `scripts/build-web.sh` | Export web to `src/dist` |
| `scripts/build-ios.sh`, `scripts/build-android.sh` | Build with the EAS production profile |
| `scripts/build-ios-local.sh` | Build iOS locally with the EAS production profile (no EAS build quota) |
| `scripts/build-android-local.sh` | Build Android locally with the EAS production profile (no EAS build quota) |
| `scripts/deploy-web.sh` | Build and deploy to Cloudflare Worker `saicommons-web` |
| `scripts/deploy-ios.sh`, `scripts/deploy-android.sh` | Submit a build with EAS |
| `scripts/deploy-api.sh` | Deploy the API Worker with secrets from `env/.prod.vars` |
| `scripts/database-preflight.mjs` | Read-only integrity checks; with `--apply`, atomically install the user-integrity migration |

Arguments are forwarded to the underlying command; for example,
`./scripts/launch-web.sh --port 8082`. For web deployment, arguments go to
Wrangler after the build succeeds. `npm run web`, `npm run ios`, and
`npm run android` also run the app from `src/`; `npm start` starts Expo.
The native launch scripts build and run the native app, rather than launching
Expo Go.

EAS cloud builds and submissions require an Expo account, project setup and
platform credentials. Each native build script merges `env/.prod.vars` with its
optional platform override and uploads only the three public app settings to
the EAS production environment as a project-scoped, platform-specific secret.
The EAS build hook selects that platform's settings for bundling. Native URLs
and client keys must be nonempty; use the corresponding client key from the
API's `API_KEYS`. These values are still public in the finished app despite
the EAS secret visibility. Never put Worker secrets in app settings. The
upload updates the shared EAS project configuration: avoid concurrent builds
for the same platform with different settings, and retry after an upload
failure. Direct EAS builds require the appropriate secret to have already
been uploaded. Native submit scripts submit an existing build and do not
upload settings or rebuild it. The native app identifiers are
`org.s9veda.saicommons`; changing an existing identifier creates a different
app identity and does not migrate existing installations or store listings.
The linked EAS project must have the same slug as `src/app.json`; Expo does not
allow changing an existing project's slug. A new slug requires a new EAS
project, with its own project ID, environment secrets, and credentials.
Configure signing credentials for the new identifiers before distribution.
The checked-in Android project has no release signing key configured. EAS
build/submit commands may download the latest EAS CLI through `npx`.

Web exports use the public app settings in `env/.prod.vars`, overridden by
`env/.prod.vars.web` when present. They are embedded during the local export;
Worker secrets cannot change the already-built app. Web deployment builds
`src/dist` and publishes it as static assets to the `saicommons-web` Cloudflare
Worker (`src/web/wrangler.jsonc`), which binds the route `saicommons.s9veda.org/*`
in zone `s9veda.org`. The API runs as a separate Cloudflare Worker (`saicommons-api`,
`src/api/wrangler.jsonc`). Set `EXPO_PUBLIC_API_URL` to the API Worker's HTTPS URL
(e.g. `https://saicommons-api.s9veda.org`) and allow the web origin (`https://saicommons.s9veda.org`)
in the API's `ALLOWED_ORIGINS`.

API deployment
uses `src/api/wrangler.jsonc` and requires `env/.prod.vars` in
dotenv `KEY=value` format. Every entry is deployed as a secret; omitted existing
secrets are retained. Values are read from the file without environment-variable
expansion or overrides. `--dry-run` skips the file and does not upload secrets.
Local `env/.dev.vars` is not uploaded, and neither deployment script copies API
secrets to the web Worker.

## App configuration

The admin icon source is `src/web/assets/admin-icon-source.png`. Expo CNG generates the iOS and Android launcher resources from `src/app.json` during native prebuild and EAS builds; rebuild and reinstall the native apps after changing them.

If Java is not on your path on macOS, Android Studio's bundled JDK can be used with `export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"` before running the Android command.

The profile button opens the sign-in form or, when signed in, account and center access details. Administrators can manage centers, users, and feedback from the drawer; editors can manage users within their editor centers. The web app stores its token in browser local storage (legacy sessionStorage tokens migrate on load); native apps use Expo SecureStore (Keychain/Keystore). Sign out deletes the local token; managers can also revoke a user's sessions when editing the user.

For deployments set `SESSION_SECRET`, `API_KEYS`, `ADMIN_API_KEY`, `ALLOWED_ORIGINS`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and `BREVO_SENDER_NAME` in `env/.prod.vars` or with `wrangler secret put`. `API_KEYS` is a comma-separated list of `client=key` pairs, one per web/mobile app (see `env/.env.vars.example`). Never commit secrets. With `BREVO_API_KEY` unset, OTP codes are logged to the Worker console (development only).

For example, to update an individual secret without deploying, run
`npx wrangler secret put SESSION_SECRET --config src/api/wrangler.jsonc`
from the repository root and provide the value at the prompt.

The API Worker (`saicommons-api`) has no Wrangler `routes` in `src/api/wrangler.jsonc`; expose it at its Cloudflare Workers custom domain (e.g. `saicommons-api.s9veda.org`). Paths are rooted at `/v1`.

## Validation

```sh
npm run typecheck
npm run typecheck:app
npm run typecheck:drawer
npm test
npm run smoke
./scripts/build-web.sh
```

The smoke test
bundles the Worker and exercises it with in-memory SQLite and
mocked Turso/Brevo requests; it does not deploy or test live services.
