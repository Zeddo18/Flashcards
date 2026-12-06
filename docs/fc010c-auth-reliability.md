# FC-010C — Authentication reliability repairs

Reviewed 6 December 2026. This is the explicitly authorized Auth follow-up to
the FC-010B compatibility audit in PR #36, based on its reviewed head
`c6a22fed3241024bd01e514a2f8a3145c061bc49`. PR #36 was subsequently
squash-merged into main as `0f6cd38257115a967cee6a26989c6709b78cf157`.
PR #37 now targets main; it must not be merged automatically.

## Reconciliation after PR #36

GitHub reported `mergeable_state: dirty`: the squash merge did not retain the
original FC-010B commits as ancestors. Relative to their common ancestor,
both branches added `test/auth-compatibility.test.js`, with different content.
The squash merge's complete file tree exactly matches PR #36's reviewed head.

Reconcile main into the repair branch while retaining the tested FC-010C Auth
test version. All Auth implementation and test blobs remain unchanged from
`3cf1c50723a21786815395d33d0e7d7a1cb13cd5`. Main's FC-010B audit,
password-protection review and roadmap remain byte-for-byte intact. Only this
report changes content during reconciliation. Re-run full Node, syntax and
PostgreSQL 17 synthetic CI checks on the reconciled candidate before review.

The owner reused FC-010C for this task. The historical FC-010C timestamp-helper
hardening, migrations and database tests are unchanged. This report concerns
only authentication reliability, not that historical database task.

## Repairs

1. Resend is disabled synchronously while its request is pending. A finally block
   restores it on returned or thrown failure; success retains the 60-second
   cooldown. Closing/backing out of the modal invalidates late resend UI results.
2. OTP validation requires the exact configured number of ASCII digits before
   calling the SDK. The public frontend setting is eight, matching the owner's
   reported Email provider configuration; explicit six-digit configurations are
   tested too. This does not change Supabase settings. Keep frontend/provider
   lengths aligned if the provider is separately changed. Outer pasted whitespace
   is trimmed by the UI; internal whitespace and incomplete codes are rejected.
3. Google initiation handles both returned errors and exceptions, restores the
   button, and retains the same provider and redirect payload.
4. Initial session returned errors, exceptions and malformed responses are
   caught. SDK initialization errors are observed through its existing cached
   `initialize()` promise, including failures not returned by `getSession()`.
   URL callback error flags are captured before the SDK can consume them. The
   error channel uses fixed messages, never URL tokens/provider error details.
   No manual token parsing/exchange, extra client or callback architecture is added.
5. Failed/unconfirmed sign-out does not manufacture a signed-out identity or
   success message. Only a confirmed success clears the adapter through its
   normal Auth listeners. Identity generations prevent an old completion from
   clearing a later account/session; same-user token refresh remains compatible.

Auth events from the SDK remain authoritative, including an independent
SIGNED_OUT event. These repairs cannot restore a session the SDK itself has
already invalidated. Sign-out scope/defaults, per-tab sessionStorage, refresh,
URL detection and FC-004A account-generation/private-state cleanup are preserved.
The adapter does not remove decks, notes, history, journals or stored backups.

The offline shell version advances to v15 so installed clients refresh the
changed Auth assets. New UI also tolerates the previous cached adapter during
the shell upgrade, using the default eight-digit shape until refreshed.
Three existing offline-module tests retain their exact
cache-version assertion, updated to v15; their other assertions are unchanged.

## Verification

- Five defect characterizations were converted into regression assertions.
  Before repairs: 20 passed / 5 failed in the Auth file, reproducing all five.
- Auth file after repairs: 57 passed / 0 failed. Includes 32 added cases for
  malformed OTP, six-digit compatibility, resend recovery, callback/session
  failures, redaction, stale results, successful/failed logout and session races.
- Focused Auth + existing privacy regressions: 77 passed / 0 failed (20 privacy).
- Complete Node suite: 254 passed / 0 failed, no skipped/todo/cancelled tests.
- Syntax: 27 JavaScript files and 2 executable inline scripts pass.
- First full repair run found three old v14 cache assertions (247 passed /
  3 failed); corrected to the intentionally updated v15 and reran successfully.
- Windows sandbox initially blocked syntax-check child processes with EPERM;
  the unchanged checker passes when allowed to spawn its Node subprocesses.
- Existing PostgreSQL 17 synthetic CI must be checked on the pushed candidate.
  It runs profile/signup-trigger, RLS/permissions, account isolation, public
  sharing, study-history and rollback checks on a disposable service only.

No production config is loaded by the Auth fixture. Tests execute the actual
adapter and extracted UI against fail-closed mocks, synthetic accounts and
controlled promises/timers. Existing privacy/sync/deletion/recovery tests remain
in the full suite. Two inherited ASCII password-rule examples are illustrative
only and do not establish Auth behavior or justify a password-policy change.

## Limits and release boundary

No real Supabase Auth, email delivery/expiry, Google redirect, magic-link token
exchange, browser refresh persistence or live profile initialization was tested.
SDK source inspection explains the cached initialization/error contract; it is
not live SDK integration evidence. The unpinned CDN major remains unchanged.
There is no package.json or configured production build in this static app.

No production connection, Auth/database setting, user, credential, password
policy, RLS, migration, dependency, paid service or unrelated feature was changed.
No password signup/login/reset/update feature was introduced. No production
deployment or merge is authorized. Review the PR and actual CI results before
any separate release decision; real Auth acceptance needs an approved isolated
Flashcards environment, never production or AETHR staging.

