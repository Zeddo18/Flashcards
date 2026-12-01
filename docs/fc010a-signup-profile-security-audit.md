# FC-010A — Signup trigger and profile-table security audit

**Status:** Read-only audit complete. No signup behavior, profile rows, grants, RLS policies, functions, Auth settings, or data were changed.  
**Inspected:** 1 December 2026  
**Supabase project:** Existing Flashcards project \`csdnqwricljioxrcwmwj\`

## Executive finding

The existing \`public.handle_new_user()\` is a \`SECURITY DEFINER\` trigger function owned by \`postgres\`. It is bound to \`auth.users\` by the enabled \`on_auth_user_created\` AFTER INSERT trigger. It creates a matching \`public.profiles\` row from the new Auth user's UUID and \`raw_user_meta_data->>'display_name'\`, using \`ON CONFLICT (id) DO NOTHING\`.

The function is currently executable by \`PUBLIC\`, \`anon\`, and \`authenticated\`, and its configured search path is \`public\`. Supabase Security Advisor flags it as an exposed SECURITY DEFINER function. The function returns \`trigger\`, so a direct normal SQL/RPC invocation outside its trigger context was not attempted; this audit does not claim that an unauthenticated RPC call can successfully invoke its body.

The profile table is a higher-impact concern: it has RLS enabled and owner-only SELECT/INSERT/UPDATE policies, but catalog grants show broad client-role table privileges, including TRUNCATE. RLS does not protect TRUNCATE. The table contains demographic and body-measurement fields, so this shared object must not be changed casually.

## Verified catalog evidence

### Trigger function

- Signature: \`public.handle_new_user()\`
- Return type: \`trigger\`
- Owner: \`postgres\`
- Language: PL/pgSQL
- Security mode: \`SECURITY DEFINER\`
- Function configuration: \`search_path=public\`
- EXECUTE: effective for \`anon\`, \`authenticated\`, and \`PUBLIC\`
- Body behavior: insert \`(new.id, new.raw_user_meta_data->>'display_name')\` into \`public.profiles(id, display_name)\`; ignore an existing profile ID; return \`NEW\`.
- Bound trigger: enabled \`on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user()\`.

The body uses the schema-qualified target \`public.profiles\` and no dynamic SQL. The \`public\` schema currently has USAGE but not CREATE for \`anon\` and \`authenticated\`; those client roles cannot create replacement objects there. A fixed \`pg_catalog\` search path is still preferable defense-in-depth.

### Profile table

RLS is enabled and not forced. Catalog inspection found owner-matching policies:

- \`own profile insert\`: \`WITH CHECK (auth.uid() = id)\`
- \`own profile read\`: \`USING (auth.uid() = id)\`
- \`own profile update\`: \`USING (auth.uid() = id)\`

The table contains \`id\`, \`display_name\`, \`sex\`, \`birth_date\`, \`height_cm\`, \`weight_kg\`, \`activity_level\`, \`goal\`, \`units\`, \`created_at\`, and \`updated_at\`.

Effective client-role grants include SELECT/INSERT/UPDATE/DELETE and non-CRUD privileges such as TRUNCATE, REFERENCES, and TRIGGER for \`anon\` and \`authenticated\`. The exact effective role privileges should be rechecked immediately before any migration. No profile rows were queried.

## Risk and interpretation

1. **High — excessive profile-table grants.** RLS filters rows but does not protect TRUNCATE. Anonymous direct profile CRUD is not useful for owner-only policies and should not be granted. Authenticated users should retain only the operations required by the existing profile UI.
2. **Medium — trigger function EXECUTE grants.** The function is trigger-only and has no user-supplied arguments. Advisor flags its SECURITY DEFINER EXECUTE grants. Revoke direct EXECUTE from client roles and PUBLIC as defense-in-depth, while preserving the bound Auth trigger.
3. **Medium — search path.** The function currently sets \`search_path=public\`. Its target table is schema-qualified and client roles lack CREATE on public, but \`pg_catalog\` is a narrower fixed path for this function.
4. **Compatibility uncertainty — shared profile consumer.** The profile columns indicate that this table may support another application or workflow. No application dependency scan across all consumers was possible from this repository alone. Do not revoke profile CRUD or change the signup trigger until every consumer is identified.

## Recommended staged remediation (not applied)

1. Inventory all applications that use this Supabase project's \`public.profiles\` table and identify required authenticated CRUD operations.
2. In a disposable PostgreSQL 17 fixture, reproduce the current Auth trigger, profile RLS policies, and broad grants using synthetic users only.
3. Test a migration that:
   - Revokes all direct \`public.profiles\` privileges from \`PUBLIC\` and \`anon\`.
   - Removes non-CRUD privileges from \`authenticated\` while preserving required owner CRUD.
   - Revokes direct EXECUTE on \`public.handle_new_user()\` from \`PUBLIC\`, \`anon\`, and \`authenticated\`.
   - Sets \`handle_new_user()\` search_path to \`pg_catalog\` (the body already schema-qualifies \`public.profiles\`).
   - Preserves the enabled \`on_auth_user_created\` trigger and signup-created profile behavior.
4. Test signup-trigger execution after the EXECUTE revocation, owner profile CRUD, cross-account denial, anonymous table denial, and all identified application flows.
5. Apply only after the shared-project consumer inventory and rollback plan are reviewed.

**Current status:** Remediation is BLOCKED pending explicit confirmation that no other application depends on the existing anonymous/profile table grants or current signup behavior.

## Verification limits

- Read-only catalog inspection of function definition, owner, search_path, EXECUTE privileges, trigger binding, profile columns, RLS policies, table grants, and schema privileges.
- Security Advisor checked on 1 December 2026.
- No profile rows, Auth user rows, email addresses, or user metadata were queried.
- No direct RPC invocation of the trigger function was attempted.
- No production SQL, settings, or data were changed.
