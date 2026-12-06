# Flashcards — Master Roadmap and Task Tracker

**Repository:** https://github.com/Zeddo18/Flashcards  
**Production domain:** https://flushcard.vercel.app/  
**Updated:** 5 December 2026  
**Source of truth:** This file records verified historical work and explicitly scoped follow-ups. It does not claim that the future product backlog is complete.

## Progress snapshot

- **Tracked entries:** 16
- **Complete:** 12
- **Partial:** 2
- **Blocked:** 2
- **Not started:** 0
- **Completion:** 12 / 16 = 75%

The denominator is the currently recorded bounded tasks, not the entire future product backlog.

## Task ledger

| FC-011 | Live authentication acceptance | High | FC-010C repairs merged; isolated Flashcards Auth environment | BLOCKED | Acceptance plan in `docs/fc011-live-auth-acceptance.md`. A free Dockerless proof-of-concept is feasible on standard GitHub-hosted Ubuntu runners using Supabase CLI Native Runtime (experimental); Flashcards is public, so standard runner use is free. Windows Native Runtime is unsupported. Real OTP delivery/expiry, magic-link exchange, Google callbacks, browser session persistence and profile-trigger behavior remain unverified until the isolated workflow is implemented and run; production and AETHR staging are prohibited. |
| ID | Task | Priority | Dependencies | Status | Evidence and remaining checks |
| --- | --- | --- | --- | --- | --- |
| FC-002 | URL-fetch SSRF hardening | High | Existing URL/PDF/document import paths | COMPLETE | SSRF, private-network, redirect, timeout and size protections verified PASS. Regression coverage: \`test/fetch-url.test.js\`. |
| FC-003 | Gemini API security | High | Existing generation endpoint | COMPLETE | Previously verified syntax checks, existing tests, mocked security/rate-limit tests and real generation checks passed. |
| FC-004A | Client privacy and account-isolation fixes | Critical | Existing local/cloud sync | COMPLETE | Stale cross-account sync and sign-out cache defects fixed; privacy regression suite passed; PR #9 merged and Vercel READY. |
| FC-004B | Live database authorization/RLS verification | Critical | Isolated Supabase staging or approved authenticated test environment | BLOCKED | Live checks remain unverified. Synthetic PostgreSQL tests do not replace authenticated Supabase Auth/Data API tests. Do not use production as a test fixture. |
| FC-005A | Durable local sync journal | High | FC-004A account isolation | COMPLETE | Pending saves/deletes, acknowledgements, tombstones, serialized retries and conflict recovery implemented. See \`docs/sync-reliability.md\`. |
| FC-007A | Database least-privilege proposal and synthetic regression checks | High | Read-only schema review | COMPLETE — CODE-ONLY SCOPE | Review-only SQL and disposable PostgreSQL RLS tests are in place. CI applies the proposal only to a synthetic database. No production grants, policies or data were changed by FC-007A itself. |
| FC-008E | Per-device cross-device study-history synchronization | High | FC-005A local durability; study-history table/RLS migration | PARTIAL | Client adapter, per-device source vectors, offline retry, account checks, and version-4 backups are merged in PR #19. Production migration applied as version `20261204193035`; catalog confirms RLS enabled, anon has no table privileges, authenticated has CRUD, and four owner-scoped policies exist. Synthetic PostgreSQL and GitHub Actions checks pass. Live authenticated Data API round-trip and two-device convergence remain unverified. |
| FC-009A | Establish authoritative roadmap and tracker | Medium | Repository discovery and verified task history | COMPLETE | PR #20 merged as \`7277a499f5570c12f05526a75a4b9ead543e6838\`; roadmap and tracker are repository-owned. |
| FC-009B | Public-deck privacy and column-exposure audit | High | FC-007A schema observations; read-only inspection | COMPLETE | Production catalog audit documented in \`docs/fc009b-public-deck-privacy-audit.md\`; PR #21 merged. No production changes in the audit task. |
| FC-009C | Add additive exact-slug public-deck RPC | High | FC-009B audit | COMPLETE | PR #22 merged; migration applied to the Flashcards Supabase project. Catalog confirms STABLE SECURITY DEFINER, fixed \`search_path=pg_catalog\`, EXECUTE for anon/authenticated, and no PUBLIC EXECUTE. Synthetic PostgreSQL checks passed. |
| FC-009D | Switch public-share client to the RPC and secure new slugs | High | FC-009C RPC contract | COMPLETE | PR #23 merged as \`507e032452ebfa32e694738b80da43fe93b47fa4\`; Node and synthetic PostgreSQL tests passed. Both Vercel preview and production deployments reached READY. Existing share URL format is preserved; public lookup now uses the exact-slug RPC and new slugs use cryptographic randomness. |
| FC-009E | Public-deck base-table access hardening | Critical | FC-009C and FC-009D | COMPLETE | PR #24 merged as \`abe235a058bb3dd8850e093669329fc1c645dd5e\`; migration applied. Production catalog confirms anon has no direct deck-table privileges, authenticated retains CRUD only, owner-only SELECT is active, and anon exact-slug RPC works for unknown-slug denial. Synthetic PostgreSQL tests and both Vercel production deployments passed. |
| FC-010A | Audit SECURITY DEFINER signup function and profile grants | Critical | FC-009B advisor finding; shared signup/profile subsystem | COMPLETE — AUDIT ONLY | Read-only audit in \`docs/fc010a-signup-profile-security-audit.md\`. Found \`handle_new_user()\` is a SECURITY DEFINER trigger with client EXECUTE grants and \`search_path=public\`; \`profiles\` has owner-only RLS but excessive client grants. No changes made. |
| FC-010B | Review Auth leaked-password protection setting | Medium | Supabase Auth configuration | PARTIAL | Owner-provided Email settings and Pro-only restriction are recorded. Repository inspection finds OTP/Google but no password signup/login/reset/update UI; the shared project's password consumer remains unidentified. Mocked compatibility and confirmed handler gaps are documented in `docs/fc010b-auth-compatibility.md`. No Auth settings or runtime handlers changed; Confirm email and real policy compatibility remain unverified. |
| FC-010C | Apply and verify timestamp helper hardening | High | FC-007A proposal; synthetic trigger tests | COMPLETE | PR #25 merged as \`92044426db3e2140984038eef53ccdb706645d47\`; migration applied. Production catalog confirms \`search_path=pg_catalog\`, no direct EXECUTE for PUBLIC/anon/authenticated, and both existing deck/note triggers remain bound. Synthetic tests confirmed timestamps still update after revocation. |
| FC-010D | Shared profile/signup least-privilege remediation | Critical | FC-010A audit; inventory of all consumers of the existing Supabase project | BLOCKED | \`public.profiles\` contains personal profile fields and may serve more than one application. Revoke anonymous/non-CRUD grants or change \`handle_new_user()\` only after identifying all consumers and approving a tested rollback plan. See \`docs/fc010a-signup-profile-security-audit.md\`. |

## Current architecture and safety decisions

- The website is a JavaScript application centered on \`index.html\`, \`cloud.js\`, and existing Vercel API routes; do not assume a framework migration.
- The Flashcards Supabase project is the existing project configured in \`supabase-config.js\`. The separate \`aethr-staging\` project is not a Flashcards staging database.
- Supabase, Vercel, authentication and existing cloud sync are already configured. Do not create replacement projects.
- Preserve deck/note sync, local browser data, auth sessions, public sharing behavior and PWA caching.
- Use the existing GitHub Actions Node test suite and disposable PostgreSQL 17 workflow for synthetic regression testing, subject to the account's included Actions allowance and billing settings.
- Production database changes require a narrowly scoped task, reviewed synthetic tests, explicit authorization, and post-migration verification. Applied migrations and their evidence are recorded in the task ledger; no Auth settings or user data were changed.
- Vercel production readiness is not proof of live Supabase behavior or browser-level correctness.

## FC-008E production activation boundary

The migration `supabase/migrations/20261204193035_fc008e_study_history_devices.sql` was applied to the Flashcards production Supabase project as migration version `20261204193035`. The table is present with RLS enabled, anon privileges revoked, authenticated CRUD grants, and four owner-scoped policies. The app can now attempt cloud sync; confirm a successful authenticated round-trip and convergence from two browser installations before marking FC-008E complete.

## Next eligible work

- FC-011: Dockerless Supabase Native Runtime proof-of-concept workflow and local Auth OTP/Mailpit smoke test are implemented on `fc011-live-auth-acceptance` in `.github/workflows/fc011-native-auth.yml` and `scripts/fc011-local-auth-smoke.mjs`. Workflow is manual-only, uses pinned CLI v2.119.0 on public GitHub Ubuntu, read-only permissions, no secrets, synthetic addresses, and destroys the local stack. NOT YET RUN; local Auth pass is not claimed. Real Google OAuth remains gated on a dedicated test OAuth client.

- Start with FC-008E live acceptance using `docs/fc008e-live-verification.md`.
  The 5 December audit at `cded0235e53561f3a5e920b87166518efcd559f2` passed
  192/192 existing Node tests but found no approved Flashcards staging target.
  Independent-client synthetic regressions are proposed separately; they do not
  complete the live gate. Authorize the non-production target and disposable
  accounts before any authenticated write testing. Do not reuse AETHR staging.

- FC-010D remains audit-only pending confirmation of all consumers of the shared profile table (including AETHR's deployed project reference), synthetic regression coverage, and a tested rollback plan.
- FC-010B needs the actual password consumer identified, Confirm email/template verification, and isolated real Auth compatibility checks before any policy change. See `docs/fc010b-auth-compatibility.md`; confirmed handler repairs remain gated by the user-impact stop condition.
- Do not change shared profile/signup behavior or Auth settings until those reviews are complete.

## Verification rules

- Run focused tests first; run the full suite when a change crosses multiple application areas.
- For database work, distinguish synthetic PostgreSQL coverage from live Supabase Auth/Data API verification.
- For Vercel, distinguish PR checks, preview deployments, and the production deployment.
- Never report production behavior as verified unless it was actually tested.
- Update this ledger after each bounded task. Do not count subtasks twice.


