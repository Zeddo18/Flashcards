# Flashcards — Master Roadmap and Task Tracker

**Repository:** https://github.com/Zeddo18/Flashcards  
**Production domain:** https://flushcard.vercel.app/  
**Updated:** 1 December 2026  
**Source of truth:** This file records verified historical work and explicitly scoped follow-ups. It does not claim that the future product backlog is complete.

## Progress snapshot

- **Tracked entries:** 15
- **Complete:** 9
- **Partial:** 1
- **Blocked:** 1
- **Not started:** 3
- **Completion:** 9 / 15 = 60%

The denominator is the currently recorded bounded tasks, not the entire future product backlog.

## Task ledger

| ID | Task | Priority | Dependencies | Status | Evidence and remaining checks |
| --- | --- | --- | --- | --- | --- |
| FC-002 | URL-fetch SSRF hardening | High | Existing URL/PDF/document import paths | COMPLETE | SSRF, private-network, redirect, timeout and size protections verified PASS. Regression coverage: `test/fetch-url.test.js`. |
| FC-003 | Gemini API security | High | Existing generation endpoint | COMPLETE | Previously verified syntax checks, existing tests, mocked security/rate-limit tests and real generation checks passed. |
| FC-004A | Client privacy and account-isolation fixes | Critical | Existing local/cloud sync | COMPLETE | Stale cross-account sync and sign-out cache defects fixed; privacy regression suite passed; PR #9 merged and Vercel READY. |
| FC-004B | Live database authorization/RLS verification | Critical | Isolated Supabase staging or approved authenticated test environment | BLOCKED | Live checks remain unverified. Synthetic PostgreSQL tests do not replace authenticated Supabase Auth/Data API tests. Do not use production as a test fixture. |
| FC-005A | Durable local sync journal | High | FC-004A account isolation | COMPLETE | Pending saves/deletes, acknowledgements, tombstones, serialized retries and conflict recovery implemented. See `docs/sync-reliability.md`. |
| FC-007A | Database least-privilege proposal and synthetic regression checks | High | Read-only schema review | COMPLETE — CODE-ONLY SCOPE | Review-only SQL and disposable PostgreSQL RLS tests are in place. CI applies the proposal only to a synthetic database. No production grants, policies or data were changed. |
| FC-008E | Per-device cross-device study-history synchronization | High | FC-005A local durability; study-history table/RLS migration | PARTIAL | Client adapter, per-device source vectors, offline retry, account checks, version-4 backups and synthetic RLS migration tests are merged. PR #19 merged as `398fe4989ac4c96a42165cf70100117bf02b02b8`; Vercel production deployment reached READY. Supabase migration remains unapplied; live authenticated multi-device sync is not verified. |
| FC-009A | Establish authoritative roadmap and tracker | Medium | Repository discovery and verified task history | COMPLETE | PR #20 merged as `7277a499f5570c12f05526a75a4b9ead543e6838`; roadmap and tracker are now repository-owned. |
| FC-009B | Public-deck privacy and column-exposure audit | High | FC-007A schema observations; read-only inspection | COMPLETE | Production catalog audit documented in `docs/fc009b-public-deck-privacy-audit.md`; PR #21 merged. No production changes. |
| FC-009C | Add additive exact-slug public-deck RPC | High | FC-009B audit | COMPLETE | PR #22 merged; additive migration applied to Flashcards Supabase project and catalog verified: STABLE SECURITY DEFINER, fixed `search_path=pg_catalog`, EXECUTE for anon/authenticated, no PUBLIC EXECUTE. Synthetic PostgreSQL checks passed. |
| FC-009D | Switch public-share client to the RPC and secure new slugs | High | FC-009C RPC contract | PARTIAL | Client change and regression tests prepared in PR #23. Uses exact-slug RPC and cryptographic slug bytes; waiting on CI and deployment verification. |
| FC-009E | Public-deck base-table access hardening | Critical | FC-009C and FC-009D | PARTIAL | Owner-only SELECT, anon table revocation, and regression coverage prepared in PR #24. Production database hardening not yet applied. |
| FC-010A | Audit SECURITY DEFINER signup function exposure | Critical | FC-009B advisor finding; shared signup/profile subsystem | NOT STARTED | Review `public.handle_new_user()`, its trigger binding, EXECUTE grants and RPC reachability. Read-only first; do not alter shared signup/profile behavior without a separate tested plan. |
| FC-010B | Review Auth leaked-password protection setting | Medium | Supabase Auth configuration | NOT STARTED | Review the disabled Security Advisor setting, user impact and rollout options. Do not change Auth settings without a separate explicit confirmation. |
| FC-010C | Apply and verify timestamp helper hardening | High | FC-007A proposal; synthetic trigger tests | NOT STARTED | Review the existing `touch_updated_at()` proposal, verify trigger behavior and rollback. Production database change requires a separately reviewed migration and rollout. |

## Current architecture and safety decisions

- The website is a JavaScript application centered on `index.html`, `cloud.js`, and existing Vercel API routes; do not assume a framework migration.
- The Flashcards Supabase project is the existing project configured in `supabase-config.js`. The separate `aethr-staging` project is not a Flashcards staging database.
- Supabase, Vercel, authentication and existing cloud sync are already configured. Do not create replacement projects.
- Preserve deck/note sync, local browser data, auth sessions, public sharing behavior and PWA caching.
- Use the existing GitHub Actions Node test suite and disposable PostgreSQL 17 workflow for synthetic regression testing, subject to the account's included Actions allowance and billing settings.
- Production database changes require a narrowly scoped task, reviewed synthetic tests, explicit authorization, and post-migration verification. Applied migrations and their evidence are recorded in the task ledger; no Auth settings or user data were changed.
- Vercel production readiness is not proof of live Supabase behavior or browser-level correctness.

## FC-008E production activation boundary

The migration `supabase/migrations/202611280001_fc008e_study_history_devices.sql` remains review-only and has not been applied to the existing Supabase project. Until the table is provisioned and authenticated multi-device behavior is separately verified, study history must remain durable locally and report cloud-sync failures as retryable.

## Next task

FC-009E — finish synthetic checks, merge the hardening migration, apply it to the production database, then verify privileges, owner access, and anonymous exact-slug RPC behavior.

## Verification rules

- Run focused tests first; run the full suite when a change crosses multiple application areas.
- For database work, distinguish synthetic PostgreSQL coverage from live Supabase Auth/Data API verification.
- For Vercel, distinguish PR checks, preview deployments, and the production deployment.
- Never report production behavior as verified unless it was actually tested.
- Update this ledger after each bounded task. Do not count subtasks twice.
