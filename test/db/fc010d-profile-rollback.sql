-- FC-010D rollback rehearsal. Synthetic PostgreSQL only.
-- Run only after the FC-010D forward proposal and behavioral tests have passed.
\set ON_ERROR_STOP on
BEGIN;
\echo 'Applying rollback proposal to disposable PostgreSQL only.'
\i supabase/proposals/fc010d_profile_signup_rollback.sql

DO $$
DECLARE
 role_name text;
 privilege_name text;
 roles text[] := ARRAY['anon','authenticated'];
 privileges text[] := ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'];
BEGIN
 FOREACH role_name IN ARRAY roles LOOP
  FOREACH privilege_name IN ARRAY privileges LOOP
   IF NOT has_table_privilege(role_name,'public.profiles',privilege_name) THEN
    RAISE EXCEPTION 'rollback failed to restore % on profiles for %', privilege_name, role_name;
   END IF;
  END LOOP;
 END LOOP;
 IF NOT has_function_privilege('anon','public.handle_new_user()','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.handle_new_user()','EXECUTE')
 OR NOT EXISTS (
   SELECT 1 FROM pg_proc p, LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   WHERE p.oid='public.handle_new_user()'::regprocedure
     AND a.grantee=0 AND a.privilege_type='EXECUTE'
 ) THEN
  RAISE EXCEPTION 'rollback failed to restore observed function EXECUTE grants';
 END IF;
 IF NOT EXISTS (
  SELECT 1 FROM pg_proc
  WHERE oid='public.handle_new_user()'::regprocedure
    AND proconfig @> ARRAY['search_path=public']
 ) THEN
  RAISE EXCEPTION 'rollback failed to restore observed function search_path';
 END IF;
 IF (SELECT relrowsecurity FROM pg_class WHERE oid='public.profiles'::regclass) IS NOT TRUE THEN
  RAISE EXCEPTION 'rollback unexpectedly disabled RLS';
 END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='profiles') <> 3 THEN
  RAISE EXCEPTION 'rollback unexpectedly changed owner policies';
 END IF;
END $$;
\echo 'FC-010D rollback ACL/search_path rehearsal PASS.'
ROLLBACK;
