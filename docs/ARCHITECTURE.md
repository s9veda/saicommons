# Architecture

```
Browser / iOS / Android ──► Expo Admin app (src/, UI in src/web + packages/drawer)
   web: Cloudflare Workers Static Assets "saicommons-web" (src/web/cloudflare.config.ts, SPA)
   └─► Sai Commons API Worker ("saicommons-api", src/api/cloudflare.config.ts)
          ├─► Sai Commons Turso (centers, users, otp_codes, otp_request_log)
          └─► Brevo (email OTP delivery)
```

Native projects are generated into `src/ios` and `src/android` via Expo Continuous Native Generation (`npx expo prebuild` from `src/`). Cross-app single sign-on shares tokens via `.s9veda.org` cookies on web, the shared iOS Keychain group `org.s9veda.shared`, and the `saicommons` Android ContentProvider.

## Admin App (`src/web`) and Shared Drawer (`packages/drawer`)
- `src/index.ts` registers [App.tsx](../src/web/App.tsx) (does not use Expo Router).
- `src/web/src/api.ts`: re-exports the shared drawer API client used by the app; token persistence (`localStorage` on web; SecureStore + native SSO bridges on iOS/Android), and SSO sync listener live in `packages/drawer/src/api.ts`.
- `packages/drawer/`: shared `@saicommons/drawer` React Native package providing `ProfileButton`, `ProfileDrawer`, OTP sign-in/sign-up/review auth sections, feedback UI, i18n (`useDrawerTranslation`, `useLanguagePreference`), theme provider, and center/user/approval/merge/feedback management screens consumed by `saicommons`, `saibhajanstudio`, and `saimantrajapam`. Host apps consume a packed tarball; see [the drawer README](../packages/drawer/README.md).

## API (`src/api`)
Cloudflare Worker (`src/api/index.ts`) backed by Turso HTTP pipeline (`turso.ts`) and conditional Hrana batches (`manager-transaction.ts`):
- `users.ts`: `/v1/register`, `/v1/register-name`, `/v1/login`, `/v1/review-login`, `/v1/verify-otp`, `/v1/session`, and `/v1/logout` (clears SSO cookies), plus `/v1/sso/session` cookie exchange for cross-subdomain web SSO.
- `centers.ts`: `/v1/centers` CRUD and editor assignments.
- `places.ts`: `GET /v1/places` (zones, countries, regions) and the rules for centers' places and region/country/zone editors. Only admins assign those roles or manage accounts that hold one; a role ends when none of the user's centers is inside its area. Omitted fields in center and user writes are left as they are.
- `admin.ts`: `/v1/admin/users` CRUD, batch import, approval status transitions (`/v1/admin/users/:id/approval`), user merge (`/v1/admin/users/merge`), and delete-by-email.
- `feedback.ts`: `/v1/feedback` submission and admin list/update/delete of app feedback.
- Database schema in `database/schema.sql` (`centers`, `users`, `otp_codes`, `otp_request_log`, `feedback`, `zones`, `countries`, `regions`), with case-folding `name-key.mjs` and SQLite triggers enforcing membership and role constraints.
- Zones, countries and regions (zone → country → optional region) have no maintenance screens; `database/seed.sql` holds them, generated from `database/hierarchy.csv`.

See [DESIGN.md](./DESIGN.md) for the full API, security, trust-boundary, and database specification.

## Web on Cloudflare
- Web install: `src/public/index.html` and `privacy.html` link `src/public/manifest.json` and `apple-touch-icon.png` (Home Screen icon); `saicommons-192.png` and `saicommons-512.png` are listed in the manifest.
`expo export -p web --output-dir dist` exports a static SPA bundle to `src/dist/`, served by the `saicommons-web` Cloudflare Worker (`src/web/cloudflare.config.ts`, routed on `saicommons.s9veda.org/*` in zone `s9veda.org`) with `notFoundHandling: "single-page-application"`. Both web and API run on Cloudflare Workers (`saicommons-web` and `saicommons-api`).

## Database read caching

`src/api/cache.ts` keeps the results of read queries in Cloudflare's cache (`cachedQuery`), so repeat requests do not reach Turso. Any write through `turso.ts` drops the entries at once in the data centre that made it; other data centres, and changes made outside the API (scripts, the Turso shell), show up when the entry expires (60 seconds; the signed-in user 30 seconds, so a removed or demoted account can keep its access that long elsewhere). Use `cachedQuery` only for screens that read, never for a check ahead of a write. Cached keys are on `https://saicommons-api.s9veda.org/__db-cache/`; change it in `cache.ts` if the API's domain changes.
