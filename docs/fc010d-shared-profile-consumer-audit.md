# FC-010D — Shared profile consumer and privilege audit

**Status:** PARTIAL — production exposure confirmed; cross-application consumer inventory and safe remediation are not yet complete.  
**Reviewed:** 5 December 2026  
**Target audited:** Flashcards production Supabase project `csdnqwricljioxrcwmwj` (Sydney)

## 1. Verified Flashcards production catalog

A read-only catalog query against the named production project returned:

- `public.profiles` exists and has RLS enabled.
- Three existing owner-scoped policies are present.
- Both `anon` and `authenticated` have effective SELECT, INSERT, UPDATE, DELETE, and TRUNCATE privileges on `public.profiles`.
- The table grants are broader than the owner-only RLS intent. In particular, PostgreSQL TRUNCATE is not filtered by row-level security. This is a material least-privilege exposure and must be addressed after consumer compatibility is established.
- `public.handle_new_user()` is owned by `postgres`, is SECURITY DEFINER, has `search_path=public`, and is executable by both `anon` and `authenticated`.
- The enabled `on_auth_user_created` trigger remains bound to that function.

No profile rows were selected or modified. No grants, policies, functions, triggers, Auth settings, or production data were changed.

## 2. Consumer inventory — partial

### Flashcards

The existing Flashcards repository contains the read-only signup/profile audit at `docs/fc010a-signup-profile-security-audit.md`. It records that the trigger creates a profile row using the Auth user ID and `raw_user_meta_data->>'display_name'`, and that the profile table has owner-scoped read/insert/update policies. Flashcards must be regression-tested for signup-created profile behavior and any direct profile UI/API operations before altering privileges.

### AETHR source repository — possible shared consumer, not confirmed

A read-only inspection of `Zeddo18/aethr` found:

- `supabase/schema.sql` defines a `public.profiles` table with the same columns observed in the Flashcards audit: `id`, `display_name`, `sex`, `birth_date`, `height_cm`, `weight_kg`, `activity_level`, `goal`, `units`, `created_at`, and `updated_at`.
- Its schema creates owner-scoped SELECT/INSERT/UPDATE policies and a SECURITY DEFINER `public.handle_new_user()` trigger with `search_path=public`.
- Its profile UI reads and updates these fields; its registration UI creates email/password accounts.

This is strong evidence that AETHR source expects a profile schema compatible with the same shape. It does **not** prove that AETHR's deployed production or staging environment points to the Flashcards production project. The repository's checked-in `.env.example` contains placeholder values, and deployment environment values were not exposed in this audit. The AETHR staging project is a separate Supabase project and is not proof of production routing.

### Remaining consumers

No complete inventory of all Vercel projects, local deployments, scripts, or other clients connected to this Supabase project was established. Do not assume Flashcards is the only consumer.

## 3. Remediation proposal — not applied

Before changing production:

1. Obtain authoritative confirmation of every application and deployment using project `csdnqwricljioxrcwmwj`, especially whether any AETHR production deployment points to it.
2. Inspect all current profile read/write paths in each confirmed consumer and document the minimum required privileges.
3. Build a disposable PostgreSQL 17 regression fixture reproducing the exact current table, grants, policies, trigger, and synthetic Auth rows.
4. Test a narrowly scoped migration proposal:
   - Revoke direct table privileges from `PUBLIC` and `anon`.
   - Revoke `TRUNCATE`, `REFERENCES`, and `TRIGGER` from `authenticated`.
   - Preserve only authenticated SELECT/INSERT/UPDATE/DELETE if all verified consumers require them; otherwise narrow further.
   - Revoke direct API EXECUTE on `public.handle_new_user()` from `PUBLIC`, `anon`, and `authenticated`, while proving that the existing Auth trigger still creates profiles.
   - Change the function search path to `pg_catalog`; the body already schema-qualifies `public.profiles`.
   - Preserve the existing owner policies and trigger binding unless tests establish a separately approved change is needed.
5. Test signup, profile read/update, cross-account isolation, anonymous denial, direct TRUNCATE denial, trigger-created profile behavior, and all verified consumers.
6. Prepare and review rollback SQL before any production application.

## 4. Acceptance and safety gates

- [x] Read-only Flashcards production catalog inspected.
- [x] Profile table RLS and policy count recorded.
- [x] Effective client-role grants recorded.
- [x] Signup trigger function properties recorded.
- [x] Flashcards profile/signup audit reviewed.
- [x] AETHR source schema and profile UI inspected as a possible consumer.
- [ ] Confirm AETHR deployed project references without exposing secrets.
- [ ] Identify every other consumer of the Flashcards Supabase project.
- [x] Synthetic PostgreSQL 17 regression tests for the scoped grant/trigger proposal (12 groups; verification record below). This is not live Supabase or consumer-compatibility evidence.
- [ ] Review rollback plan and compatibility evidence.
- [ ] Separate explicit authorization before applying any production migration.

**Current decision:** do not change production grants or signup function yet. The TRUNCATE grants are a confirmed issue, but the AETHR deployment's actual project reference and the full consumer inventory remain unverified. No production change is justified until those compatibility gates are closed.

## 5. PR #33 verification and repair — 6 December 2026

This repair session inspected branch `fc010d-profile-consumer-audit` at
`ff9920f17e3989f785905dd3b23de8562cd4e6e8`. It did **not** connect to the production
Supabase database or read production rows. Section 1 is the earlier audit's
historical catalog evidence, not a new production query in this session.

### Problems corrected

- The focused baseline had 11 passed / 1 failed; the full baseline had 195 passed /
  1 failed (196 total). One failing test contained two incorrect assertions:
  `Synthetic A` belongs to the regression script, not the setup fixture, and the
  cross-account failure diagnostic is `A can read B profile`, not `A cannot read B profile`.
- A double-escaped dot weakened the SQL mutation-denial regex. Corrected it and
  added a complete seven-statement proposal allowlist, with negative cases for
  extra data changes, trigger removal, unsafe policies and anonymous grants.
- The SQL suite previously checked grants without exercising several denied
  operations and tested signup as the table owner. It now exercises both account
  directions, null-safe metadata/value checks, direct function calls, real denied
  operations and signup through a restricted synthetic Auth writer. Exact policy
  definitions, function owner/body/SECURITY DEFINER and trigger binding are compared
  with the setup baseline; only the proposed ACL/search-path changes are allowed.
- During this repair, the first expanded SQL run passed groups 01-09 then failed
  group 10 because a temporary table cannot reference a permanent table. The
  REFERENCES probe now uses a permanent table in the isolated test schema, owned
  by the test role. This permits ALTER on the probe, so denial tests REFERENCES
  on profiles. Only `insufficient_privilege` is accepted; unexpected errors fail.
  The failed run is retained: [PostgreSQL attempt](https://github.com/Zeddo18/Flashcards/actions/runs/47567535037).

### Verified candidate

Implementation commit: `06cbfa573b0b4a1ad48b3607f02b6dae174711a3` (following repair
commit `f1f2bf3c6dfac0f7ccb500d69a31dbf0e420bf1e`). Subsequent documentation-only
changes must receive their own PR checks before human review.

| Check | Result and evidence |
| --- | --- |
| `node --test test/db-proposal.test.js` | 13 passed, 0 failed (including 3 FC-010D cases) |
| `node --test test/*.test.js` | 197 passed, 0 failed; [Node CI](https://github.com/Zeddo18/Flashcards/actions/runs/47567669309) |
| `node scripts/check-syntax.js` | 26 JavaScript files and 2 executable inline scripts passed |
| Full disposable PostgreSQL 17.12 workflow | Passed, including existing deck/note, timestamp, study-history and public-sharing checks; [SQL CI](https://github.com/Zeddo18/Flashcards/actions/runs/47567669212) |
| Focused FC-010D SQL | 12/12 named groups passed; these are groups of assertions, not 12 individual SQL assertions |

The SQL groups verify: (01) effective table privileges/PUBLIC inheritance;
(02) function EXECUTE ACL, pinned path and exact trigger/policy preservation;
(03) signup by a non-superuser/non-BYPASSRLS Auth writer without profile INSERT
or function EXECUTE; (04) actual anonymous CRUD/TRUNCATE/function denial;
(05-06) both owners' SELECT/UPDATE; (07) cross-account UPDATE/DELETE and intact
owner data; (08) forged INSERT/ownership transfer denial; (09) owner INSERT of a
missing profile; (10) authenticated TRUNCATE/REFERENCES/function denial;
(11) existing owner DELETE denial; and (12) all behavioral records rolled back.
TRIGGER and MAINTAIN denials are checked through effective privileges; no VACUUM
or production maintenance operation is performed.

### Important CRUD boundary

Authenticated SELECT/INSERT/UPDATE/DELETE **table grants** remain present. The
three original policies authorize SELECT, INSERT and UPDATE only. There is no
DELETE policy, so an owner's direct DELETE affects zero rows both before and
after hardening. The regression suite explicitly preserves this behavior;
claiming unrestricted owner CRUD would be incorrect. Adding DELETE access would
broaden the policy and requires a separately reviewed compatibility decision.
This follows PostgreSQL's [default-deny RLS behavior](https://www.postgresql.org/docs/17/ddl-rowsecurity.html).

### Release boundary

No application feature, existing owner policy, Auth setting, production data,
credential, dependency or production migration was changed. The proposal remains
review-only; it is not placed in the automatic migration directory. PostgreSQL
testing runs solely in the existing disposable GitHub Actions service with
synthetic data and localhost connection settings. No Docker installation or new
service was required locally. PR #33 remains unmerged.

Synthetic success establishes this bounded proposal/test result, not the full
shared-project consumer inventory, a tested production rollback plan, real signup
through Supabase Auth, or live cross-application compatibility. Those existing
gates and separate explicit production authorization remain mandatory. FC-010D
is not declared complete or approved for production deployment by this record.

