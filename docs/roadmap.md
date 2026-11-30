# Flashcards — Master Roadmap and Task Tracker

**Repository:** https://github.com/Zeddo18/Flashcards  
**Production domain:** https://flushcard.vercel.app/  
**Updated:** 1 December 2026  
**Source of truth:** This file records verified historical work and explicitly scoped follow-ups. It does not claim that the future product backlog is complete.

## Progress snapshot

- **Tracked entries:** 15
- **Complete:** 6
- **Partial:** 2
- **Blocked:** 1
- **Not started:** 6
- **Completion:** 6 / 15 = 40%

The denominator is the currently recorded bounded tasks, not the entire future product backlog.

## Task ledger

| ID | Task | Priority | Dependencies | Status | Evidence and remaining checks |
| --- | --- | --- | --- | --- | --- |
| FC-002 | URL-fetch SSRF hardening | High | Existing URL/PDF/document import paths | COMPLETE | SSRF, private-network, redirect, timeout and size protections verified PASS. Regression coverage: \`test/fetch-url.test.js\`. |
| FC-003 | Gemini API security | High | Existing generation endpoint | COMPLETE | Previously verified syntax checks, existing tests, mocked security/rate-limit tests and real generation checks passed. |
| FC-004A | Client privacy and account-isolation fixes | Critical | Existing local/cloud sync | COMPLETE | Stale cross-account sync and sign-out cache defects fixed; privacy regression suite passed; PR #9 merged and Vercel READY. |
| FC-004B | Live database authorization/RLS verification | Critical | Isolated Supabase staging or approved authenticated test environment | BLOCKED | Live checks remain unverified. Synthetic PostgreSQL tests do not replace authenticated Supabase Auth/Data API tests. Do not use production as a test fixture. |
| FC-005A | Durable local sync journal | High | FC-004A account isolation | COMPLETE | Pending saves/deletes, acknowledgements, tombstones, serialized retries and conflict recovery implemented. See \`docs/sync-reliability.md\`. |
| FC-007A | Database least-privilege proposal and synthetic regression checks | High | Read-only schema review | COMPLETE — CODE-ONLY SCOPE | Review-only SQL and disposable PostgreSQL RLS tests are in place. CI applies the proposal only to a synthetic database. No production grants, policies or data were changed. |
| FC-008E | Per-device cross-device study-history synchronization | High | FC-005A local durability; study-history table/RLS migration | PARTIAL | Client adapter, per-device source vectors, offline retry, account checks, version-4 backups and synthetic RLS migration tests are merged. PR #19 merged as \`398fe4989ac4c96a42165cf70100117bf02b02b8\`; Vercel production deployment reached READY. Supabase migration remains unapplied; live authenticated multi-device sync is not verified. |
| FC-009A | Establish authoritative roadmap and tracker | Medium | Repository discovery and verified task history | COMPLETE | PR #20 merged as \`7277a499f5570c12f05526a75a4b9ead543e6838\`; roadmap and tracker are now repository-owned. |
| FC-009B | Public-deck privacy and column-exposure audit | High | FC-007A schema observations; read-only inspection | PARTIAL | Production catalog audit completed and documented in \`docs/fc009b-public-deck-privacy-audit.md\`. Anonymous role can read every public row and all columns; exact-slug-only access is not enforced. Documentation PR pending. No production changes. |
| FC-009C | Design and add a safe exact-slug public-deck RPC | High | FC-009B audit | NOT STARTED | Add a minimal, read-only RPC contract returning only name/cards/created_at for an exact published slug. Include fixed search_path, schema-qualified references, restricted EXECUTE, and rollback notes. First add the RPC without removing the old path. |
| FC-009D | Switch public-share client to the RPC and secure new slugs | High | FC-009C RPC contract | NOT STARTED | Change \`Cloud.getPublicDeck\` to call the RPC; use \`crypto.getRandomValues()\` for newly generated slugs while preserving existing slug format and existing links. |
| FC-009E | Public-deck security regression and staged verification | Critical | FC-009C and FC-009D | NOT STARTED | Extend synthetic PostgreSQL and Node tests: anon base-table denial, exact-slug access, minimal return fields, unpublished/unknown slug denial, owner CRUD, and cross-account isolation. Preview verification before any production hardening. |
| FC-010A | Audit SECURITY DEFINER signup function exposure | Critical | FC-009B advisor finding; shared signup/profile subsystem | NOT STARTED | Review \`public.handle_new_user()\`, its trigger binding, EXECUTE grants and RPC reachability. Read-only first; do not alter shared signup/profile behavior without a separate tested plan. |
| FC-010B | Review Auth leaked-password protection setting | Medium | Supabase Auth configuration | NOT STARTED | Review the disabled Security Advisor setting, user impact and rollout options. Do not change Auth settings without a separate explicit confirmation. |
| FC-010C | Apply and verify timestamp helper hardening | High | FC-007A proposal; synthetic trigger tests | NOT STARTED | Review the existing \`touch_updated_at()\` proposal, verify trigger behavior and rollback. Production database change requires a separately reviewed migration and rollout. |

## Current architecture and safety decisions

- The website is a JavaScript application centered on \`index.html\`, \`cloud.js\`, and existing Vercel API routes; do not assume a framework migration.
- The Flashcards Supabase project is the existing project configured in \`supabase-config.js\`. The separate \`aethr-staging\` project is not a Flashcards staging database.
- Supabase, Vercel, authentication and existing cloud sync are already configured. Do not create replacement projects.
- Preserve deck/note sync, local browser data, auth sessions, public sharing behavior and PWA caching.
- Use the existing GitHub Actions Node test suite and disposable PostgreSQL 17 workflow for synthetic regression testing, subject to the account's included Actions allowance and billing settings.
- No production Supabase migration, grant change, RLS change, Auth setting or data mutation is authorized by this roadmap.
- Vercel production readiness is not proof of live Supabase behavior or browser-level correctness.

## FC-008E production activation boundary

The migration \`supabase/migrations/202611280001_fc008e_study_history_devices.sql\` remains review-only and has not been applied to the existing Supabase project. Until the table is provisioned and authenticated multi-device behavior is separately verified, study history must remain durable locally and report cloud-sync failures as retryable.

## Next task

FC-009C — Design and add the safe exact-slug public-deck RPC. The first migration must be additive and leave the current frontend path working. Do not revoke anonymous base-table access until the RPC client is deployed and verified.

## Verification rules

- Run focused tests first; run the full suite when a change crosses multiple application areas.
- For database work, distinguish synthetic PostgreSQL coverage from live Supabase Auth/Data API verification.
- For Vercel, distinguish PR checks, preview deployments, and the production deployment.
- Never report production behavior as verified unless it was actually tested.
- Update this ledger after each bounded task. Do not count subtasks twice.
