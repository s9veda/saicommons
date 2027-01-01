# Requirements

Shared identity, center registry, user/approval management, and reusable profile UI for Sai apps.

1. **Authentication & Sessions** — passwordless 6-digit email OTP login and registration via Brevo, optional name-only viewer registration (`POST /v1/register-name`), HS256 bearer sessions, and scoped App Store review credentials when explicitly enabled.
2. **Cross-App Single Sign-On** — shared login state across `saicommons`, `saibhajanstudio`, and `saimantrajapam` on `.s9veda.org` web origins (SSO cookie), iOS (shared Keychain access group), and Android (shared ContentProvider).
3. **Registration Approval Workflow** — self-registered email users start as `pending` until approved by an administrator or center editor; rejection revokes existing sessions.
4. **Centers** — create, edit, and delete centers with unique case-insensitive names, swatch colors (`badge_text_color`), and center editor assignments.
5. **User & Editor Management** — role-based user CRUD (`admin`, center `editor`, `viewer`), bulk JSON user import, duplicate-user merge with optional host migration hook, email-less uniqueness guarantees per center, and A–Z index browsing.
6. **Feedback** — signed-in apps can submit bug, feature, improvement, or question feedback; administrators can filter, annotate, update status, and delete feedback in the drawer or admin API.
7. **Shared Profile Drawer (`@saicommons/drawer`)** — drop-in Expo component library for sign-in, sign-up, account details, feedback, center/user/feedback management, and multi-language UI across sibling apps.
8. **Security & Rate Limiting** — per-client `API_KEYS`, strict `ALLOWED_ORIGINS` CORS allowlist, atomic per-email and per-IP OTP throttling (`Retry-After`), and HMAC-hashed OTP storage.
9. **Platforms & Hosting** — iOS, Android, and web Admin app from one Expo codebase; both web (`saicommons.s9veda.org`) and API (`saicommons-api`) are served by Cloudflare Workers backed by Turso.
10. **Account deletion and privacy** — signed-in users can delete their own account from the drawer (not review or administrator accounts; no one can delete an administrator until that access is removed). Deletion, by the user or a manager, marks the account deleted and keeps its data so it can be restored. Administrators can permanently delete a deleted account, which also removes personal data from Bhajan Studio, Mantra Japam and Sai Calendar. The drawer links to the privacy policy.
11. **Zones, countries, regions** — an admin gives each center a country and, where one exists, a region, and makes users region, country or zone editors (for areas their centers are in). These editors sign in with an emailed code; the roles are for posting events at that level and add no user management. Apps can show them the names and emails of members in their area, for example to register people for an event.
