# FC-008E — Authenticated two-device acceptance plan

## Audit result — 5 December 2026

Audited main: `cded0235e53561f3a5e920b87166518efcd559f2`.
FC-008E remains **PARTIAL**. The live acceptance checks below are **NOT RUN**.
No production database records, credentials, Auth settings, grants or policies
were changed in this audit.

The deployed `flushcard.vercel.app` release was READY at the audited commit.
The source configuration points to `csdnqwricljioxrcwmwj`, the existing production
Supabase project. This is deployment/configuration evidence, not an authenticated
Data API test. The connected project inventory did not identify an approved
Flashcards staging database: `aethr-staging` belongs to another application and
the other listed project is inactive and unapproved for this task.

## What the source and tests establish

- `cloud.js` signs in through email OTP or Google, with auth persisted in
  per-tab sessionStorage. It lists study-history rows and upserts the composite
  `(user_id, device_id)` key through the public-key Supabase client.
- `lib/study-history-sync.js` keeps a durable UUID per browser installation and
  source vectors per account. Web Locks serialize local recording and syncing;
  separate source histories are summed, while replicated source copies merge
  idempotently. Account-generation checks reject stale responses.
- `index.html` records rated flashcards and completed study sessions, renders
  analytics, and starts sync after recording, a changed signed-in identity,
  manual Sync, or the browser online event. There is no Realtime subscription,
  periodic pull, or foreground-refresh handler for study history. An idle second
  device therefore needs one of those triggers to receive new activity.
- Quiz results do not pass through the flashcard-rating history path. This plan
  verifies flashcard study analytics, not synchronized quiz history or automatic
  merging of deck/SRS conflicts.
- The migration defines owner-scoped CRUD RLS and revokes anonymous access.
  The SQL regression suite runs in disposable PostgreSQL, not live Supabase.

Before this audit, the test named "two devices" used one sync-module instance
and manually constructed the other cloud row. This candidate adds two focused
regressions: two independent clients/stores/locks sharing a mocked server, and
an account change during an in-flight upload. They cover concurrent uploads,
later convergence, repeat sync, persisted-device reload, exact counters and
rejection of a stale acknowledgement without changing either account's cache.
They still do not exercise real Supabase Auth, PostgREST, or browser UI.

Verification at the audit baseline:
- Focused history/analytics/privacy/recovery suite: 84 passed, 0 failed.
- Complete Node suite: 192 passed, 0 failed.
- Syntax: 26 JavaScript files and two executable inline scripts passed.

Audit candidate with the two added regressions: focused suite 86 passed, 0 failed;
complete suite 194 passed, 0 failed; syntax checks unchanged and passing. These
are local synthetic checks, not live acceptance results.

## Required setup before live execution

1. Identify and explicitly approve a **Flashcards-only non-production** Supabase
   target and matching HTTPS app deployment. Do not reuse AETHR staging or an
   inactive project by assumption, and do not create a project or apply migrations
   as part of this audit. Separately authorize any staging provisioning needed.
2. Verify the staged app uses that target, the matching public/publishable key,
   and the reviewed schema/RLS including `study_history_devices`. Never use a
   service-role key, production credentials or copied production user data.
3. Privately establish two disposable test accounts, Alpha and Beta. Both browser
   installations initially sign in as **Alpha**; Beta is the isolation control.
   Use supported OTP/Google sign-in. Do not send credentials or OTPs in chat.
   No protected live-test workflow or credential configuration exists in this
   repository; the present CI jobs are synthetic only.
4. Use two physical devices for real-device acceptance, or two isolated browser
   profiles/contexts for an explicitly labeled browser-context integration test.
   Two tabs of one profile share localStorage and the device UUID, so they are
   not two installations. Do not clone a profile with an existing device UUID.
5. Confirm HTTPS, Web Locks, independent localStorage, distinct persistent device
   IDs, network controls and a shared test timezone/date. Use fresh disposable
   contexts so unrelated guest history cannot be imported. Avoid midnight.
6. Record baseline counts and an exact fixture/cleanup manifest privately.
   Create small synthetic decks through import/manual entry, avoiding Gemini.
   Account creation, fixture writes and cleanup must be authorized for the named
   non-production target. No authorization to write production is implied.

## Live test sequence and required evidence

| Check | Procedure and pass condition |
| --- | --- |
| Auth and owner round-trip | Sign in Alpha independently on both installations. Verify each session with Supabase `getUser()` privately, then perform a real history upsert and SELECT. Both represent Alpha; device IDs differ and remain stable after reload. Do not log tokens, emails or user IDs. |
| UI event recording | With a zero-history synthetic account, Device 1 completes two cards using Good and Easy. Device 2 completes two cards using Again, Hard, then Good. Confirm one analytics event per accepted rating and one session per completion. Exercise rapid clicks/key presses as a separate UI check; existing module tests do not prove UI event deduplication. |
| Offline durability | Record the above activity with Data API traffic offline after sign-in/fixture setup. Reload before restoring connectivity. Each installation retains its own progress and reports local/pending state rather than claiming an upload succeeded. |
| Concurrent convergence | Restore connectivity and sync both installations concurrently. Then sync Device 1, Device 2, and Device 1 again so each can observe the other's upload. Both must show 5 reviews, ratings `[1,1,2,1]` in Again/Hard/Good/Easy order, 2 sessions, 4 session cards, 4 completed cards and 1 active date. Confirm daily/per-deck counters agree, not only lifetime totals. |
| Idempotence and reload | Repeat manual sync several times, reload each installation, sign in again if required, and sync again. The above counts remain unchanged. Confirm both cloud rows use their respective installation IDs and replicated sources are not counted twice. |
| Further offline retry | Device 1 completes a new one-card Good session offline. After reconnecting and pulling on both devices, totals become 6 reviews, ratings `[1,1,3,1]`, 3 sessions, 5 session cards and 5 completed cards. |
| Account switch and stale requests | Delay Alpha's list response and then its upload response in separate runs; sign out/switch to Beta before releasing each. Alpha's private UI clears; Beta's cache, display and uploads contain only Beta data. A request already sent may finish under Alpha; its acknowledgement must not be applied to Beta. Restore sign-in on the other device if sign-out invalidates its session. |
| Live RLS | Using public-key authenticated Data API calls in staging, verify Alpha sees only Alpha rows and Beta sees only Beta rows, including requests without client owner filters. Anonymous SELECT must expose no history. On exact synthetic fixture rows, cross-account UPDATE/DELETE cannot change them; forged ownership INSERT and ownership reassignment must be denied. Re-read through the legitimate owner to exclude hidden mutations. |
| Guests and backup recovery | Guests remain local and make no history cloud writes. Export a version-4 synthetic backup, import it in an isolated authorized same-account recovery context, sync and re-import. Source IDs/counters must be preserved without duplicate totals; another account's private recovery data must remain isolated. |
| Existing features | Verify the synthetic decks/notes still sync and existing public sharing works in staging. If concurrent study causes a deck/SRS conflict, preserve both copies and report it separately; do not silently resolve it to make history checks pass. |
| Cleanup | Remove only exact synthetic deck/note/history rows created by the test, through their authenticated owners. Re-read to verify absence; restore any baseline records/settings that were intentionally changed. Never delete Auth users or clear other accounts' libraries. Report cleanup separately from test success. |

For each row record PASS/FAIL/NOT RUN, tested commit, deployment, browser/device
versions, timezone, expected/actual aggregate counts, request status/error code,
and cleanup result. Store sensitive fixture identifiers only in an authorized
private location; do not publish HAR files, auth headers, backups or user records.
If a live workflow is later added, record its URL; do not invent one for manual
testing. Stop on an unexpected identity, missing fixture, failed check or cleanup
failure. Do not retry blindly or weaken RLS.

## Known limits and decisions still needed

- Current source vectors allow at most 32 sources and serialized payloads of
  about 5 MB by JavaScript string length. Test boundary/error behavior separately
  before claiming unlimited devices or unlimited history.
- A cloned localStorage device UUID breaks the independent-source assumption.
  Web Locks coordinate tabs in one browser context, not separate physical devices.
- Detailed dates are retained for 730 days. Aggregation unions retained active
  dates but sums opaque older active-day counts; overlapping older dates across
  devices cannot be deduplicated exactly. The live short-history acceptance above
  does not certify exact lifetime distinct-day totals beyond retention.
- Existing client privacy tests stub study-history activation/sync. Module tests
  do not prove full DOM integration, double-click handling, storage errors at
  startup, token refresh, PWA cache upgrades or real mobile lock support.
- No authenticated live tests were performed in this audit. FC-008E can be marked
  complete only after the approved live acceptance checks and cleanup succeed,
  with any remaining product limitations explicitly accepted and documented.
