# FC-010D — Consumer inventory and rollback preflight

**Reviewed:** 6 December 2026  
**Status:** deployment inventory is partial but the accessible Vercel footprint is verified; production remediation remains blocked.  
**Production target:** Flashcards Supabase project `csdnqwricljioxrcwmwj` (Sydney).

## 1. Deployment inventory verified

Read-only Vercel account/team inspection found one accessible team, `Flash Card for abby` (Hobby), with exactly three linked projects:

| Vercel project | Git repository | Supabase target evidence | Conclusion |
| --- | --- | --- | --- |
| `flashcards` | `Zeddo18/Flashcards` | Flashcards repository's `supabase-config.js` hardcodes `https://csdnqwricljioxrcwmwj.supabase.co`; Vercel environment listing contains only a Gemini key | Flashcards app is configured for the audited production project |
| `flashcard` | `Zeddo18/Flashcards` | Same repository config; Vercel environment listing contains only a Gemini key | Second deployment project for the same Flashcards repository; same Supabase target |
| `aethr-staging` | `Zeddo18/aethr` | Vercel `NEXT_PUBLIC_SUPABASE_URL` points to `https://qdbcdgtdkalashttdagt.supabase.co`; comment says dedicated AETHR staging project | AETHR staging is separate from Flashcards production |

The accessible Vercel team has no AETHR production project. The user's accessible Vercel project list contains only these three projects. The separate Supabase project `qdbcdgtdkalashttdagt` is named `aethr-staging`, is ACTIVE_HEALTHY, and is in Singapore; Flashcards production `csdnqwricljioxrcwmwj` is in Sydney.

The AETHR repository's `.env.example` contains placeholders, and its Supabase client reads `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from environment variables. The checked-in source alone therefore cannot establish the target of arbitrary local builds or deployments outside the accessible Vercel team.

**Bounded conclusion:** the inspected AETHR staging deployment does not share the Flashcards production database. No AETHR production deployment is present in the accessible Vercel account/team. This does not prove that no external host, local deployment, fork, or other Supabase-connected client exists. Obtain owner confirmation before production changes.

## 2. AETHR staging compatibility check

Read-only catalog inspection of the separate AETHR staging database confirms that it has its own `public.profiles` table, the three owner-scoped policies (`own profile read`, `own profile insert`, `own profile update`), and an enabled `on_auth_user_created` SECURITY DEFINER trigger. This is consistent with the AETHR schema in GitHub. The staging function has a separately configured empty search path; no staging changes were made.

This staging catalog is not evidence about AETHR production and was not used as a substitute for Flashcards production.

## 3. Exact Flashcards production ACL snapshot

A read-only catalog query (no profile rows selected) captured the current explicit ACLs:

### `public.profiles` table

- Owner: `postgres` (owner privileges remain inherent).
- RLS: enabled; three existing owner-scoped policies.
- `anon`: SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN.
- `authenticated`: SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN.
- `service_role`: same eight table privileges; the proposed hardening does not revoke these.
- No explicit table ACL entry for PUBLIC.

### `public.handle_new_user()`

- Owner: `postgres`; SECURITY DEFINER.
- Current function configuration: `search_path=public`.
- EXECUTE: PUBLIC, anon, authenticated, service_role.
- Trigger `on_auth_user_created` is enabled and bound to the function.

These ACL entries were read using `aclexplode` over the current catalog ACLs. They provide the baseline for the rollback proposal below. They do not authorize applying the forward or rollback SQL.

## 4. Rollback plan — proposal only

The matching rollback SQL is in `supabase/proposals/fc010d_profile_signup_rollback.sql`. It restores only the exact explicit grants and function search path observed in the snapshot:

- Re-grant the eight recorded table privileges to `anon` and `authenticated`.
- Re-grant EXECUTE to PUBLIC, `anon`, and `authenticated`.
- Restore `search_path=public` on the function.
- Leave `service_role`, owner privileges, policies, trigger binding, table data, and Auth settings untouched.

Before any use, require a fresh ACL snapshot immediately before migration, verify the function body and trigger are unchanged, and compare the post-rollback ACLs to the snapshot. If any grant, role, policy, owner, or function property differs from this baseline, stop and prepare a new rollback instead of executing this script. Rollback restores the previously observed broad exposure; it is an emergency recovery mechanism, not a recommended steady state.

## 5. Remaining production gates

- [x] Inspect all projects in the accessible Vercel team.
- [x] Confirm both Flashcards Vercel projects link to `Zeddo18/Flashcards`.
- [x] Confirm accessible AETHR deployment is staging and points to its separate Supabase project.
- [x] Inspect AETHR source profile schema/client configuration.
- [x] Capture exact Flashcards production profile table and trigger function ACLs read-only.
- [x] Draft rollback SQL matching the observed ACL snapshot.
- [ ] Owner confirms there are no external AETHR production deployments or other clients using Flashcards Supabase.
- [ ] Review the rollback SQL and a fresh pre-change ACL snapshot with a second reviewer.
- [ ] Run a staging rehearsal against a disposable copy matching the exact production baseline; do not use AETHR staging as the Flashcards test target.
- [ ] Confirm backup/PITR restore readiness and maintenance/rollback operator.
- [ ] Separate explicit approval before any production migration.

**Decision:** do not apply production SQL yet. Accessible Vercel evidence separates AETHR staging from Flashcards production, but cannot rule out deployments or clients outside the inspected account. No production grants, policies, functions, triggers, Auth settings, or records were changed during this investigation.
