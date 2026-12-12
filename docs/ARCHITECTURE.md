# Architecture

```
Browser / iOS / Android ──► Expo Admin app (src/, UI in src/web + packages/drawer)
   web: Cloudflare Workers Static Assets "saicommons-web" (src/web/wrangler.jsonc, SPA)
   └─► Sai Commons API Worker ("saicommons-api", src/api/wrangler.jsonc)
          ├─► Sai Commons Turso (centers, users, otp_codes, otp_request_log)
          └─► Brevo (email OTP delivery)
```

Native projects are generated into `src/ios` and `src/android` via Expo Continuous Native Generation (`npx expo prebuild` from `src/`). Cross-app single sign-on shares tokens via `.s9veda.org` cookies on web, the shared iOS Keychain group `org.s9veda.shared`, and the `saicommons` Android ContentProvider.

## Admin App (`src/web`) and Shared Drawer (`packages/drawer`)
- `src/index.ts` registers [App.tsx](file:///Users/ssetti/Documents/github.com/s9veda/saicommons/src/web/App.tsx) (does not use Expo Router).
- `src/web/src/api.ts`: client wrapper configuring the shared drawer API client, token persistence (`sessionStorage` on web, SecureStore + native SSO bridges on iOS/Android), and SSO sync listener.
- `packages/drawer/`: shared `@saicommons/drawer` React Native package providing `ProfileButton`, `ProfileDrawer`, OTP sign-in/sign-up/review auth sections, i18n (`useDrawerTranslation`, `useLanguagePreference`), theme provider, and center/user/approval management screens consumed by `saicommons`, `saibhajanstudio`, and `saimantrajapam`.

## API (`src/api`)
Cloudflare Worker (`src/api/index.ts`) backed by Turso HTTP pipeline (`turso.ts`) and conditional Hrana batches (`manager-transaction.ts`):
- `users.ts`: `/v1/register`, `/v1/register-name`, `/v1/login`, `/v1/review-login`, `/v1/verify-otp`, `/v1/session`, plus `/v1/sso/session` cookie exchange for cross-subdomain web SSO.
- `centers.ts`: `/v1/centers` CRUD and editor assignments.
- `admin.ts`: `/v1/admin/users` CRUD, batch import, approval status transitions (`/v1/admin/users/:id/approval`), and delete-by-email.
- Database schema in `database/schema.sql` (`centers`, `users`, `otp_codes`, `otp_request_log`), with case-folding `name-key.mjs` and SQLite triggers enforcing membership and role constraints.

See [DESIGN.md](./DESIGN.md) for the full API, security, trust-boundary, and database migration specification.

## Web on Cloudflare
`expo export -p web --output-dir dist` exports a static SPA bundle to `src/dist/`, served by the `saicommons-web` Cloudflare Worker (`src/web/wrangler.jsonc`, routed on `saicommons.s9veda.org/*` in zone `s9veda.org`) with `not_found_handling: "single-page-application"`. Both web and API run on Cloudflare Workers (`saicommons-web` and `saicommons-api`).
