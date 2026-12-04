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
- [ ] Synthetic PostgreSQL regression tests for proposed grant/trigger changes.
- [ ] Review rollback plan and compatibility evidence.
- [ ] Separate explicit authorization before applying any production migration.

**Current decision:** do not change production grants or signup function yet. The TRUNCATE grants are a confirmed issue, but the AETHR deployment's actual project reference and the full consumer inventory remain unverified. No production change is justified until those compatibility gates are closed.
