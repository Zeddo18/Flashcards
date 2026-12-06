# FC-010B — Authentication compatibility evidence

**Status: PARTIAL / production-policy approval BLOCKED.** Reviewed 6 December 2026.
Baseline branch: `fc010b-free-plan-confirmation`, commit
`51fe0d67f31b525c12194a254c95084afdcb3b15`. Existing PR: #36.

This is a source audit and isolated mock test candidate. No tests connect to
Flashcards production, AETHR staging, Google, an email server, or any real Auth
service. No real users, credentials, Auth settings, database data, plans or
dependencies are changed. No runtime application files are changed. The explicit
stop condition on changes affecting existing users gates handler repairs.

## Actual implementation versus reported capabilities

Read `index.html`, `cloud.js`, configuration shape, existing account-privacy tests,
the FC-010D synthetic signup fixture/security checks and Auth/security documents.
No AGENTS.md or package.json/build command is present in this repository snapshot.
The configured production URL was identified from source, not contacted.

| Method | Repository evidence | Compatibility status |
| --- | --- | --- |
| Email/password registration | No `auth.signUp` call or password form | NOT IMPLEMENTED in this frontend; cannot run a product signup test |
| Email/password login | No `auth.signInWithPassword` call | NOT IMPLEMENTED here; owner-reported password consumer must be identified |
| Password reset | No `resetPasswordForEmail` call, reset form or `PASSWORD_RECOVERY` UI handler | NOT IMPLEMENTED; an SDK-delivered recovery session alone is not a reset flow |
| Password updates | No `auth.updateUser` password call or form | NOT IMPLEMENTED; do not invent a new auth system in this task |
| Email OTP | `Cloud.signInEmail` calls `signInWithOtp`; `Cloud.verifyOtp` uses type `email`; modal request/verify/resend handlers | IMPLEMENTED; adapter/UI contracts mocked, real delivery/validity unverified |
| Magic link | Same OTP request API and SDK `detectSessionInUrl: true`; no dedicated link/callback route or manual code exchange | SDK-DELEGATED capability, dependent on email templates/redirect configuration; not independently verified |
| Google | `signInWithOAuth({provider:'google'})`, SDK URL detection and auth listener | IMPLEMENTED initiation; real callback/token exchange unverified |

The Email provider being enabled does not prove password UI exists. The owner's
report may describe another client of the shared project. Current production
Auth settings in the review are owner-provided observations; they were not read
back or changed by this task. Confirm email and current email templates remain
unknown. No paid upgrade is proposed.

## Isolation and what the new tests actually run

`test/auth-compatibility.test.js` evaluates the actual `cloud.js` and the extracted
Auth UI section of `index.html` in Node VM contexts. The SDK client is replaced by
an Auth-only fixture at an `.invalid` URL. Global fetch fails closed; application
table access throws. Production config and the downloaded CDN SDK are not loaded.
DOM doubles honor disabled-button clicks; synthetic timers exercise the cooldown.
All emails, sessions and codes are inert fixture values, not live credentials.

The tests verify payloads, returned errors, SDK session options/listener handling
and UI transitions. They do not implement an Auth server, JWT verification, email
OTP generation/expiry, password storage, OAuth redirects or database triggers.

| Requested check | Offline result / exact boundary |
| --- | --- |
| Request OTP | Correct email/redirect payload; successful request does not itself sign in; SDK automatic-account-creation default is unchanged |
| Verify valid 8-digit OTP | Actual adapter forwards the token; UI reports success only on the injected success response; identity follows SDK auth events |
| Invalid/expired OTP | Injected error is preserved and displayed, with a retryable button. This is error-handling coverage, not proof of the service's 3600-second expiry or actual token rejection |
| Resend | 60-second UI timer and successful resend behavior pass; concurrent resend prevention has a confirmed gap below |
| Duplicate initial request/verification | Disabled-button and Enter handling permit only one in-flight submission through those controls |
| Session persistence | SDK receives sessionStorage, `fc-auth`, persistSession/autoRefreshToken/detectSessionInUrl. Supplied mock sessions hydrate correctly and storage instances differ between tabs. Real SDK refresh/reload/browser-close behavior is NOT VERIFIED |
| OAuth initiation/callback | Google provider/redirect payload and SDK-delivered auth-event handling pass. Thrown errors display; returned errors and initial callback/session errors have gaps below |
| Profile compatibility | Auth adapter makes no direct profile read/write. Existing privacy regressions protect account-local decks/notes/history, not a live profile table |
| Password registration/login/reset/update | NOT IMPLEMENTED / NOT EXECUTED as product flows. No mock password endpoint is invented to label these as passing |

## Confirmed defects and safety stop

Five ordinary passing tests are named `KNOWN GAP`. Their assertions reproduce
the present defect; they are **not** successful security/functional acceptance:

1. **Resend concurrency:** the resend button remains enabled during its network
   request. Two real button clicks before response produce two SDK requests.
   The cooldown starts after completion. This does not bypass server rate limits.
2. **OTP input shape:** the UI checks only a minimum of six characters and permits
   up to ten; a nonnumeric six-character value reaches the SDK. Eight digits work,
   but client validation does not match the reported current eight-digit setting.
   Service validation remains authoritative; no authentication bypass is proven.
3. **Returned Google errors:** the UI catches thrown exceptions but ignores a
   normal returned `{ error }` result from `signInWithOAuth`.
4. **Initial session/callback errors:** the adapter reads only `getSession().data`
   and exposes no error channel for a returned initial-session error. Actual SDK
   URL parsing and provider failure behavior are not executed by these mocks.
5. **Sign-out false success:** a returned SDK sign-out error does not stop the UI
   from reporting `Signed out.` even though the adapter identity remains signed in.

These reproductions use no real account. Fixing the handlers would change
existing authentication behavior. Under the task's explicit stop condition,
runtime repair is deferred for separate review/authorization; nothing is silently
removed or weakened. A passing characterization suite cannot close these gaps.

## A/B password-policy comparison — illustrative only

No production policy has been selected or changed. Since "stronger requirements"
was not fully specified, compare two candidate mixes without choosing one:

- A: minimum 6, no character-class requirement (reported current configuration).
- B1: minimum 8, at least one lowercase, uppercase and digit.
- B2: minimum 8, those classes plus a symbol.

The last two Node tests evaluate **ASCII example input rules only**, contained in
the test fixture, never in production. This is not Supabase's validator or a
simulation of its password endpoints, Unicode length rules or allowed-symbol set.

| Synthetic new-password example category | A input rule | B1 input rule | B2 input rule |
| --- | --- | --- | --- |
| Fewer than 6 characters | Reject | Reject | Reject |
| 6-7 characters, even with mixed classes | Accept | Reject | Reject |
| 8 characters, lowercase-only / uppercase-only / digits-only | Accept | Reject | Reject |
| 8 characters with lowercase, uppercase and digit only | Accept | Accept | Reject |
| 8 characters with all four candidate classes | Accept | Accept | Accept |

This table describes intended new-password criteria, not actual signup, reset or
update API results. Existing stored passwords are not retroactively rewritten by
this client. [Supabase's password-security guidance](https://supabase.com/docs/guides/auth/password-security)
describes existing-password sign-in continuing with weak-password diagnostics.
The precise SDK response/session/diagnostic behavior for 6-7-character accounts
must be observed in an isolated real Auth environment, not assumed from a mock.
Raising the minimum does not establish forced password rotation or automatic
login denial. Complexity also does not replace Pro-only leaked-password screening.

For both policies, real tests must cover new signup, valid/invalid password login,
recovery-link request/completion, password update, existing 6/7-character accounts,
accounts meeting the new policy, and existing sessions. Observe both response data
and errors/diagnostics; confirm profile ownership and unchanged existing fields
through the real owner. These remain NOT RUN because no approved Flashcards Auth
integration environment or actual password frontend has been established.

## Signup/profile boundaries

Flashcards uses Auth `user_metadata` for account presentation, not a client query
of `public.profiles`. Profile initialization belongs to the shared database's
`handle_new_user()` trigger on Auth user INSERT. Normal SDK sign-in events are
not equivalent to executing this trigger.

The existing disposable PostgreSQL workflow tests synthetic Auth-row insertion,
trigger-created profiles, metadata/defaults and account isolation, including
restricted roles and rollback. It does not run Supabase Auth signup/login, OTP,
Google or mail delivery. Therefore real successful-auth/profile creation or
retrieval, and preservation of existing profile records across these flows, remain
unverified. No profile read/write feature is added to this frontend to manufacture
that acceptance result.

## Verification and build boundary

- Baseline complete Node suite: 197 passed, 0 failed.
- New Auth file: 25 passed, 0 failed. Of these, five characterize known defects
  and two are illustrative policy-rule comparisons, not Auth integration tests.
- Focused Auth/privacy/SQL proposal suite: 58 passed, 0 failed.
- Complete candidate Node suite: 222 passed, 0 failed; this includes the 25 tests
  above and therefore includes the five passing defect characterizations.
- Syntax: 27 JavaScript files and 2 executable inline scripts passed.
- CI results must be checked separately on the pushed candidate; local passing
  tests do not establish an external workflow or live authentication result.
- This is a static HTML/JavaScript Vercel application with no package.json,
  npm build script or configured production build command. No production build or
  deployment is triggered as a substitute. Syntax/Node checks and PR CI are the
  available repository checks; actual hosted Auth behavior is NOT VERIFIED.

## Decision and next permitted work

**Do not approve the proposed 8-character policy for production from this work.**
The tested passwordless payloads contain no password-policy parameter, but this
alone does not prove shared-project compatibility. Identify the password consumer,
agree the exact complexity requirement, review the confirmed handler repairs,
and establish an approved disposable local Auth stack or dedicated Flashcards
staging environment with synthetic accounts. Never use Flashcards production or
AETHR staging, create a paid project, upgrade, or reset a real user's password.

Only then test both settings and existing weak-password accounts, OTP/magic-link
templates, OAuth callbacks, profile preservation and cleanup. Maintain separate
approval for any production setting or user-impacting runtime change. No new
authentication system, password UI, service-role key, dependency or live fixture is
introduced by this candidate. PR #36 must remain unmerged.
