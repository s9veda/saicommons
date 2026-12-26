# saicommons design

## Deleted users

Deleting a user (self-service or by a manager) sets `deleted_at` and keeps the record. Administrator accounts cannot be deleted or merged away (409); administrator access must be removed first, and the last administrator cannot lose it. Deleted users cannot sign in (`403` with code `account_deleted` after a valid code), are left out of the directory, center counts, administrator counts, and `GET /v1/admin/users` unless `include_deleted=true`, and must be restored before editing, approving, or merging. Their email stays reserved, and a no-email user's name stays reserved in their centers.

## API

Request bodies are JSON. Client endpoints require `X-API-Key` (a per-app
client key); admin endpoints also support server-to-server `X-Admin-Key`
without a client key. Errors return `{"error": "..."}`, sometimes with
additional details.

### Registration and login

| Endpoint | Body | Result |
|---|---|---|
| `POST /v1/register` | `email`, `name`, `associated_centers` (exactly one existing center) | Sends an OTP; the user is created only after verification, as `pending` (see approval below) |
| `POST /v1/register-name` | `name`, `associated_centers` (exactly one existing center) | Immediately creates a user with no email and returns `{"user": {...}, "token": "..."}` (201), without email verification |
| `POST /v1/login` | `email` | Sends an OTP if the user exists |
| `POST /v1/review-login` | `email`, `password` | When explicitly configured for the client, returns a scoped review user and token |
| `POST /v1/verify-otp` | `email`, `otp_code` (6 digits) | `{"user": {...}, "token": "..."}`; 403 with no token while the user is `pending` or `rejected`; 409 for signup with an existing email |
| `GET /v1/session` | `Authorization: Bearer <token>` | `{"user": {...}, "authentication": "otp" \| "name" \| "review" \| null, "verified_email": string \| null}` |
| `DELETE /v1/account` | client key and own bearer | Marks the caller deleted (`deleted_at`), ends their sessions, and clears SSO cookies. All data is kept, here and in sibling apps. 403 for review accounts, 409 for administrators |
| `POST /v1/logout` | client key, optional bearer | Clears cross-domain SSO cookies and returns `{"ok":true}`; bearer tokens remain valid until expiry, user deletion, or session-version revocation |

`register` and `login` return the same generic `{"ok":true,"message":...}` whether or not the account exists, so they do not reveal registered emails. Registering an existing email sends a code; after successful verification the API returns `Email already exists, sign in instead` without issuing a session or overwriting the stored profile or centers. Sign-in remains subject to the account's approval status and permissions. Failure to send a register email returns 503; sign-in delivery failures are logged but still return the generic response to preserve account privacy. Clients discard bearer tokens on sign-out; deleting a user or incrementing their session version revokes them.

User objects: `id`, `email` (nullable), `name`, `gender`, `associated_centers`, `editor_for`, `is_admin`, `approval_status` (`approved`, `pending` or `rejected`), and a derived `role`. Admin user lists also include `approved_by` and `approved_at`. Self-registration creates a viewer and rejects role fields and pair names.

**Approval:** users who self-register with an email start as `pending`; they can verify their code but receive no session until approved. OTP verification returns HTTP 403 with `code: "registration_pending"` and an error message for pending users. Existing, admin-created and imported users are `approved`. `POST /v1/admin/users/:id/approval` with `{"status": "approved" | "rejected"}` is available to admins and to editors of every center the user belongs to (same scope as editing). Administrators cannot be rejected and nobody can change their own status. Changing a user to `rejected` also ends their existing sessions. `/v1/register-name` users carry no email and are approved immediately.

**Trust boundary:** client keys are embedded in apps and are not authentication.
Name-only registration does not use the OTP request throttle. Do not treat
name-only users as verified identities. Name-only accounts have no email OTP
login path; their tokens cannot authorize management. Management requires an
OTP-authenticated session, except for the separately configured review account
restricted to one demo center. Unrevoked legacy tokens remain valid for viewer
sessions, but privileged users must sign in again.
`verified_email` is populated only when the token was issued after an OTP for
the user's current email. Tokens issued before this field existed, name-only
tokens, review tokens, and tokens whose user's email was changed return `null`; consumers
linking accounts by email must require this field.

Review login requires a configured email, password, client allowlist, and demo
center. The account must be a non-admin editor associated with exactly that
center. Its token is bound to the review configuration and the existing user
session version; changing either invalidates it. Review requests use the
existing request-log table to limit attempts per IP to 5 per minute and 20 per
hour. Review accounts cannot modify or delete themselves. See the
[README](../README.md#app-store-review-access) for isolation and setup.

### Centers

Modeled on saisongs' `centers` (name unique case-insensitively, `badge_text_color` hex, audit columns).

| Endpoint | Auth | Notes |
|---|---|---|
| `GET /v1/centers`, `GET /v1/centers/:id` | client key | Center: `id`, `name`, `badge_text_color`, `editor_ids` (user ids), `member_count`, audit fields. Public so apps can show a center picker at registration |
| `GET /v1/directory/users` | client key + session | Signed-in user directory: approved users sharing a center with the caller (all approved users for admins). Returns `id`, `name`, `gender`, `associated_centers`, `is_admin`, `editor_for`, `role`; no email or approval metadata |
| `POST /v1/centers` | admin | `name` (req), `badge_text_color` (default `#000000`), `editor_ids` (opt). 409 on duplicate name |
| `PUT /v1/centers/:id` | admin | Same body; `editor_ids`, when present, replaces the editor set (removed editors remain viewers) |
| `DELETE /v1/centers/:id` | admin | 409 with the list of associated users while any exist |

### Admin users

| Endpoint | Body | Result |
|---|---|---|
| `POST /v1/admin/users/import` | `{"users":[{email, name, gender?, associated_centers?, is_admin?, editor_for?}]}` (1-100) | Upserts by email in one transaction; keeps existing ids; replaces the user's center links; unknown centers are rejected |
| `GET /v1/admin/users` | - | All users for admins; overlapping users for editors |
| `POST /v1/admin/users` / `PUT /v1/admin/users/:id` / `DELETE /v1/admin/users/:id` | User fields; email may be edited and `revoke_sessions` requests revocation on update | Editors may create users only in their centers and edit/delete non-admin users whose memberships are entirely within those centers |
| `POST /v1/admin/users/:id/approval` | `{"status":"approved"}` or `{"status":"rejected"}` | Approves or rejects a user; rejection revokes existing sessions |
| `POST /v1/admin/users/merge` | `{"target_user_id": string, "source_user_ids": string[]}` (1-50 sources) | Deletes source users, adds their centers to the target, clears OTP codes for deleted source emails, and returns `{ok, user, merged_count, added_center_ids}` in one transaction; same permission scope as user editing, and the last administrator cannot be removed |
| `POST /v1/admin/users/delete` | `{email}` | Marks the user deleted, like `DELETE /v1/admin/users/:id` |
| `POST /v1/admin/users/:id/restore` | | Restores a deleted user with their previous centers and roles; they sign in again |
| `DELETE /v1/admin/users/:id?permanent=true` | | Administrators only, for already deleted users. Removes app data (`/account-cleanup` over service bindings, authorized by `ACCOUNT_CLEANUP_SECRET`), then the user and OTP records, and scrubs their email from audit columns and feedback. 409 if not deleted first; 502/503 (nothing erased from Sai Commons) if an app cleanup cannot run |

**Management authorization** is either `X-Admin-Key` (`ADMIN_API_KEY`, server-to-server) or a client key plus an OTP-authenticated bearer token of an administrator or editor. A configured review token also permits scoped editor access to its demo center. Center management and import remain admin-only. Import cannot remove an existing admin's role; use user editing for that.

Non-admin users need at least one center; admins and editors need an email.
A name containing `&` is a pair and must contain exactly two nonempty names;
pairs cannot have email or privileged roles. Email edits do not require OTP.
The drawer selects session revocation by default when changing an email; promotion
of an email-less user forces revocation.

Names of email-less users must be unique within each associated center against
all users; a later email-bearing user cannot introduce such a conflict either.
Comparison trims whitespace and uses Unicode 17.0 full default case folding
(for example, `Straße` and `STRASSE` match). It does not apply Unicode
normalization, so canonically equivalent composed and decomposed strings are
not automatically combined. Two email-bearing users may have the same name.
Database triggers enforce name and membership constraints atomically; conflicts
return 409. Self-registration accepts exactly one center, while managers may
associate users and pairs with several.

## Admin app and shared drawer

The Expo Admin app uses `src/index.ts` and the shared UI in `src/web/`, with generated native projects in `src/ios/` and `src/android/`. It accepts approved users' email OTP sign-in and, when configured, scoped app-store review sign-in. The profile drawer displays management actions only for administrators and center editors, and feedback actions for administrators; the signed-in home screen is a welcome message. A platform-specific `EXPO_PUBLIC_API_KEY` identifies the client. Browser tokens use `localStorage` (legacy `sessionStorage` tokens migrate on load); native tokens use Expo SecureStore. The web origin must be in `ALLOWED_ORIGINS`. Native builds require a device-reachable API URL and platform signing for distribution.

The drawer lives in `packages/drawer/` and can be consumed by other Expo hosts on web, iOS, and Android. Hosts configure its API, session, theme, and optional management and content; its default authentication and management use the Sai Commons API. See the [drawer README](../packages/drawer/README.md) for packaging, peer dependencies, and adapting other user models. It is not automatically published or integrated into sibling apps.

### Feedback

| Endpoint | Auth | Notes |
|---|---|---|
| `POST /v1/feedback` | client key | Body: `feedback` (required, max 5000 chars), optional `category` (`bug`, `feature`, `improvement`, `question`, `other`; default `other`), optional `email`, optional `url` and `userAgent`; stores requester URL/IP/user agent and returns 201 `{ok, id, message}` |
| `GET /v1/feedback` | admin | Filters `status` (`new`, `in-progress`, `resolved`, `closed`) and `category`; supports `limit` (1-500, default 100) and `offset`; returns `{total, feedback, pagination}` |
| `PATCH` or `PUT /v1/feedback/:id` | admin | Updates `status` and/or `admin_notes`; records `updated_by`; returns `{ok, message}` |
| `DELETE /v1/feedback/:id` | admin | Deletes one feedback item |

## Data (Turso)

See [database/schema.sql](../database/schema.sql): `centers`, `users` (center memberships and editor permissions in JSON arrays `associated_centers` and `editor_for`), `otp_codes` (one active code per email, pending registration profile, attempts), `otp_request_log` (throttling), and `feedback` (submitted feedback, status, and admin notes). The code checks center and user references itself. Center IDs are numeric in API responses and arrays, and stored as decimal text in `centers.id`. The schema initializes new databases; it does not upgrade existing tables.

### Upgrade and preflight

Databases already upgraded (with `name_key`) need one more column before this API version is deployed:

```sql
ALTER TABLE users ADD COLUMN deleted_at TEXT;
```

Databases that predate the approval workflow need these columns before
deploying the Worker. Back up the database and stop writes before upgrading.
Existing users stay approved. For databases that already have `name_key`, add
only the columns that are missing:

```sql
ALTER TABLE users ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('approved', 'pending', 'rejected'));
ALTER TABLE users ADD COLUMN approved_by TEXT;
ALTER TABLE users ADD COLUMN approved_at TEXT;
```

For older databases without `name_key`, instead set `TURSO_DATABASE_URL` and
`TURSO_AUTH_TOKEN` in the shell and run:

```sh
node scripts/database-preflight.mjs --live
node scripts/database-preflight.mjs --live --apply
```

The first command only reads data and reports user IDs and conflicts. Correct
each reported record explicitly; it never merges, normalizes, deletes or
demotes data. The second command rechecks and applies the integrity schema in a
conditional transaction. It aborts if user or center data changed since its
snapshot. The upgrade adds a missing session version without resetting existing
versions and the approval columns if missing, and refuses to modify a database
that already has `name_key`.
For an offline snapshot, run the `SNAPSHOT_QUERY` exported by
`scripts/database-preflight.mjs` against the database, save the resulting JSON
value privately, and pass its filename instead of `--live`. The `--apply`
option still needs database credentials. Delete any local snapshot after use.

The migration adds a case-folded `name_key`, checks role, pair, center and
collision invariants in triggers, and adds a normalized-email index alongside
the existing partial unique email index. All trusted writers must use the
shared `nameKey` function when inserting or renaming users and normalize emails
as the Worker does; database clients bypassing the Worker must honor this
contract. The migration and Unicode case-folding data are versioned together.
Deploy the Worker after migration and before resuming writes. Test this
sequence against a database copy first. A rollback requires restoring the
backup and the matching previous Worker; do not drop the integrity schema
while the new Worker is running.

The token is a 30-day HS256 JWT-shaped bearer signed with `SESSION_SECRET`,
including the user, client, session version, and authentication method.

## Securing the API

A key shipped in a web page or mobile binary is not a secret, so it is one layer among several:

- `API_KEYS`: comma-separated `client=key` pairs, one per web or mobile app (e.g. `bhajanstudio-ios=sc_...`); rotate or revoke a client by editing its entry. Keys are compared via SHA-256 digests without early exit. The matched client id is recorded in `users.registered_via` and `otp_request_log.client` and is the token's `client` claim; a token presented with a different client's key is rejected. Keys embedded in clients are extractable, so they identify and can disable a client but do not authenticate it.
- `ALLOWED_ORIGINS` allowlist: exact origins, wildcard ports (`http://localhost:*`), and single-level wildcard subdomains including the apex (`https://*.s9veda.org`) are supported. Requests from other origins get 403 and no CORS headers. Non-browser callers can forge or omit `Origin`, so this does not replace the next items.
- Throttles (atomic insert): defaults of 1 OTP/min and 5/hour per email, 20/hour per client IP (`CF-Connecting-IP`); configurable with `OTP_EMAIL_PER_MINUTE`, `OTP_EMAIL_PER_HOUR`, and `OTP_IP_PER_HOUR`. Add Cloudflare WAF/rate-limiting rules or Turnstile for public deployments.
- Throttled OTP and review-login responses include `Retry-After` in seconds when the blocking window can be determined. Allowed browser origins can read the header; the wait reflects all currently blocking limits and may change with subsequent requests.
- OTPs: 6 digits from Web Crypto, valid for `OTP_TTL_MINUTES` (default 10), stored only as HMAC-SHA256 keyed by `SESSION_SECRET`, single-use, and limited to `OTP_MAX_ATTEMPTS` (default 5), counted atomically before comparison. All OTP settings must be positive integers; invalid settings fail OTP operations.
- Requests are rejected when declared content length or decoded text length exceeds 8192; error responses do not include database or Brevo details.
- Multi-statement writes use a conditional Hrana batch (`BEGIN`, steps, `COMMIT`, `ROLLBACK` if the commit did not succeed).
- Secrets live in Wrangler secrets; the Turso token should be scoped to this database.
