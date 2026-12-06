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

## Docker-free feasibility investigation (6 December 2026)

### Finding

A free, isolated Supabase Auth test stack is feasible without buying another Supabase project and without installing Docker on the owner's Windows computer, by running the Supabase Native Runtime on a GitHub-hosted Ubuntu runner.

Supabase's current documentation states:
- Native Runtime runs Postgres, Auth, and other local Supabase services as host processes, without Docker.
- It is experimental and requires Supabase CLI v2.119.0 or later with the experimental stack feature enabled.
- Supported native platforms are Linux amd64/arm64 (Ubuntu 22.04+ or glibc 2.35+) and macOS 14+ on Apple Silicon.
- Windows is not supported by Native Runtime.
- The runtime downloads verified service archives from Supabase release infrastructure and runs them locally on that runner.
- Supabase's local Auth email is captured by Mailpit; local emails are not sent externally and local Auth avoids hosted email quotas.

Sources:
- [Supabase Native Runtime](https://supabase.com/features/native-local-runtime)
- [Supabase Docker and native runtimes](https://supabase.com/docs/guides/local-development/docker-and-native-runtimes)
- [Supabase Auth flow testing](https://supabase.com/docs/guides/auth/testing-auth-flows)
- [Supabase CLI local development](https://supabase.com/docs/guides/local-development/cli/getting-started)

### GitHub cost finding

The Flashcards repository is public. GitHub documents standard GitHub-hosted runner usage as free and unlimited for public repositories. Therefore a standard `ubuntu-24.04` runner can host this ephemeral test stack without using paid Supabase hosting or consuming private-repository Actions minutes.

Source: [GitHub-hosted runners and billing](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).

### Recommended architecture

1. Run a dedicated, manually triggered / pull-request GitHub Actions job on standard `ubuntu-24.04`.
2. Install and pin Supabase CLI v2.119.0 or a later reviewed stable version.
3. Enable the experimental stack runtime and start a disposable local stack with `--runtime native`.
4. Apply only the repository's reviewed migrations and synthetic seed data to the local database.
5. Run the Flashcards static app on the same runner and point a dedicated test configuration at the local Supabase API URL and local publishable/anon key. Never load `supabase-config.js` production values into the test job.
6. Use Mailpit to retrieve test OTP/magic-link messages locally; do not send real email.
7. Run browser-based OTP, PKCE/magic-link, session, sign-out, and account-isolation tests against synthetic accounts.
8. Stop/destroy the local stack and remove all test artifacts when the job finishes.

### Limitations

- Native Runtime is experimental; pin the CLI version and keep the workflow non-blocking until reliability is demonstrated.
- This is an ephemeral Linux runner environment, not a Supabase project that remains online for manual use.
- Real Google OAuth still needs a dedicated OAuth client and registered callback. Do not use production Google credentials. If no isolated OAuth client is available, mark real Google provider callback testing as blocked and continue testing error paths with mocks.
- The local stack can test the Auth service and local email templates, but does not prove production SMTP delivery, production redirect allow-lists, or production Auth settings.
- No test should use the production project or AETHR staging.

### Decision

**GO for a no-cost proof-of-concept GitHub Actions workflow**, because the repository is public and GitHub-hosted standard runners are free for public repositories. Keep the job isolated and non-blocking initially. Do not add hosted Supabase projects, billing, Docker requirements on the owner's PC, production secrets, or production connections.

This feasibility review does not itself mean the workflow has been implemented or that live Auth acceptance has passed.

## Proof-of-concept workflow implementation

Added on branch `fc011-live-auth-acceptance`:

- `.github/workflows/fc011-native-auth.yml` — manually triggered GitHub Actions workflow on `ubuntu-24.04`, pinned to Supabase CLI v2.119.0. It enables the experimental stack setting, initializes a temporary Supabase project, starts the native runtime without Docker, and destroys the local stack in an `always()` cleanup step.
- `scripts/fc011-local-auth-smoke.mjs` — exercises the local Auth health endpoint, requests OTP for a synthetic `example.test` address, retrieves the locally captured message from Mailpit, verifies the OTP, confirms an authenticated session, signs out, and deletes the synthetic local Auth user using only the local stack's service key.

The workflow is deliberately **workflow_dispatch only** at this proof-of-concept stage. It has read-only repository permissions, no repository secrets, no Supabase login/link commands, no hosted project identifiers, and no production credentials. It excludes Studio, Analytics, Functions, Storage, and Realtime; database, API, Auth, and Mailpit remain enabled.

### How to run

1. Open the repository's **Actions** tab.
2. Select **FC-011 local Supabase Auth (native)**.
3. Choose **Run workflow** on branch `fc011-live-auth-acceptance`.
4. Open the run and inspect the job summary/logs. The smoke test intentionally withholds OTP contents, local keys, and message bodies.
5. Confirm the cleanup step succeeds.

### Acceptance scope of this proof of concept

A successful run would demonstrate real local Supabase Auth OTP issuance, local email capture, OTP verification, session issuance, sign-out, and cleanup on an ephemeral Linux runner. It does **not** prove production SMTP delivery, production redirect settings, Google OAuth callback configuration, browser-based PKCE behavior, or production session persistence. Those remain separate acceptance items.

### Current execution status

The workflow and smoke-test script have been committed to this branch, but the workflow has **not yet been dispatched or executed**. Therefore no Native Runtime compatibility or live local Auth pass is claimed. If the native runtime fails on the pinned CLI/runner, record the exact failure and stop; do not silently switch to Docker or a hosted project.