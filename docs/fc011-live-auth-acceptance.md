# FC-011 — Live authentication acceptance plan

**Status:** BLOCKED — no approved isolated Flashcards Auth target is currently established.  
**Prepared:** 6 December 2026  
**Base:** `main`, after FC-010B and FC-010C merges.  
**Production boundary:** No production Auth or Data API testing is authorized by this plan.

## Purpose

Verify the real Supabase Auth and browser behavior that cannot be established by mocked Auth tests. This is an acceptance plan, not evidence that live flows have passed.

FC-010C repaired five client-side defects and passed its 254-test Node suite, syntax checks, synthetic PostgreSQL security workflow, and post-merge Vercel checks. Those results do not verify actual email delivery, OTP expiry, OAuth redirects, magic-link exchange, or browser session persistence.

## Environment gate

Before live testing, the project owner must identify and explicitly approve an isolated Flashcards Auth environment with:

- A disposable Supabase Auth tenant/project or a genuinely isolated local Supabase Auth stack.
- No production users, production data, or production service-role credentials.
- Synthetic test accounts and controlled email inboxes.
- Google OAuth credentials and redirect allow-list dedicated to that isolated target, if Google callback testing is required.
- A documented reset/cleanup method for test users and email messages.

Do not use:
- Flashcards production project `csdnqwricljioxrcwmwj`.
- AETHR staging or any other application's Supabase project.
- Production user accounts, inboxes, or passwords.
- A paid project, paid service, or plan upgrade without separate explicit approval.

The existing repository's synthetic PostgreSQL workflow is not a Supabase Auth server. Mocked Auth clients and Vercel preview deployments are not substitutes for an isolated Auth environment.

## Acceptance cases

Run only after the environment gate is satisfied. Record timestamp, environment identifier (non-secret), browser/version, test account alias (not email address), expected result, actual result, and evidence. Never record OTP values, tokens, cookies, passwords, or secret URLs.

### Email OTP

1. Request an OTP for a disposable account.
2. Confirm delivery to the controlled inbox.
3. Verify a valid code and confirm the SDK emits the expected authenticated session.
4. Verify malformed, incorrect, and expired codes are rejected by the service.
5. Resend once; verify the new code behavior and the UI cooldown.
6. Confirm concurrent resend clicks result in one in-flight request.
7. Confirm errors are recoverable and do not disclose tokens or provider details.

### Magic link

1. Request the configured email link.
2. Open it in the intended browser.
3. Confirm redirect URI and PKCE/session exchange succeed.
4. Confirm invalid, expired, reused, and interrupted links fail safely.
5. Confirm no tokens are exposed in logs, screenshots, or support output.

### Google OAuth

1. Start Google sign-in from the isolated app origin.
2. Complete consent using a disposable test identity.
3. Confirm the exact registered callback and return URL.
4. Confirm session hydration after redirect.
5. Test user cancellation, denied consent, provider error, and callback interruption.
6. Confirm a second account cannot inherit the first account's local state.

### Browser session and account isolation

1. Reload after successful sign-in and verify expected session restoration.
2. Open a separate browser profile/device and verify independent session behavior.
3. Sign out and verify protected UI is cleared only after confirmed sign-out.
4. Sign in as a second disposable account and verify no decks, notes, history, pending journal entries, or conflict copies cross accounts.
5. Close/reopen the browser and verify behavior matches the configured sessionStorage policy; do not assume persistence beyond the browser tab/session.
6. Verify stale async responses cannot clear or replace a newer account session.

### Profile/signup compatibility

The current Flashcards client does not directly fetch `public.profiles`; profile initialization is owned by the shared database signup trigger. Verify only in the isolated Auth environment that a new synthetic Auth user causes the expected profile record, and that existing profile data remains unchanged during sign-in, sign-out, and account switching. Do not manufacture a profile read/write client feature to claim acceptance.

## Password-authentication boundary

The owner reports that email/password is used somewhere, but the reviewed Flashcards frontend has no password signup, login, reset, or update UI. Identify the actual consumer/repository before testing password rules. Do not change the shared Supabase password policy or assume OTP/Google-only evidence covers another client.

## Evidence and exit criteria

FC-011 may be marked COMPLETE only when:
- An approved isolated Auth environment is recorded.
- All applicable OTP, magic-link, OAuth, session, isolation, and profile cases have actual observed results.
- Failures are fixed and retested without weakening assertions.
- Test accounts and artifacts are cleaned up.
- No production settings, users, or data were touched.

If no isolated environment is available, keep FC-011 BLOCKED and retain this checklist. Do not mark mocked tests as live acceptance.

## Current verified state

- FC-010B audit and plan limitation documentation merged in PR #36.
- FC-010C five authentication reliability repairs merged in PR #37.
- Pre-merge FC-010C tests: 254 passed, 0 failed.
- Post-merge Node and PostgreSQL 17 synthetic workflows: passed.
- Both Vercel status checks on merge commit: success.
- Live OTP delivery, OTP expiry, Google callback, magic-link exchange, real browser session persistence, and real profile-trigger behavior: NOT VERIFIED.

## Safety

This plan performs no network calls to production Auth, no account creation, no email delivery, no database writes, no Auth configuration changes, no migrations, and no billing changes.