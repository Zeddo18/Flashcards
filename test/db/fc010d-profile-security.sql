-- FC-010D synthetic PostgreSQL 17 regression tests only.
\set ON_ERROR_STOP on
\echo 'Checking FC-010D profile grants, owner RLS and signup trigger.'
DO $$
BEGIN
 IF has_table_privilege('anon','public.profiles','SELECT')
 OR has_table_privilege('anon','public.profiles','INSERT')
 OR has_table_privilege('anon','public.profiles','UPDATE')
 OR has_table_privilege('anon','public.profiles','DELETE')
 OR has_table_privilege('anon','public.profiles','TRUNCATE') THEN
  RAISE EXCEPTION 'anon retains direct profile privileges';
 END IF;
 IF NOT has_table_privilege('authenticated','public.profiles','SELECT')
 OR NOT has_table_privilege('authenticated','public.profiles','INSERT')
 OR NOT has_table_privilege('authenticated','public.profiles','UPDATE')
 OR NOT has_table_privilege('authenticated','public.profiles','DELETE') THEN
  RAISE EXCEPTION 'authenticated profile CRUD unexpectedly removed';
 END IF;
 IF has_table_privilege('authenticated','public.profiles','TRUNCATE')
 OR has_table_privilege('authenticated','public.profiles','REFERENCES')
 OR has_table_privilege('authenticated','public.profiles','TRIGGER')
 OR has_table_privilege('authenticated','public.profiles','MAINTAIN') THEN
  RAISE EXCEPTION 'authenticated retains excessive profile privileges';
 END IF;
 IF has_function_privilege('anon','public.handle_new_user()','EXECUTE')
 OR has_function_privilege('authenticated','public.handle_new_user()','EXECUTE')
 OR EXISTS (SELECT 1 FROM pg_proc p, LATERAL aclexplode(coalesce(p.proacl, acldefault('f',p.proowner))) a
   WHERE p.oid='public.handle_new_user()'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE') THEN
  RAISE EXCEPTION 'client/PUBLIC can execute signup trigger function directly';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='on_auth_user_created' AND tgenabled='O') THEN
  RAISE EXCEPTION 'Auth signup trigger is missing or disabled';
 END IF;
 IF (SELECT proconfig IS NULL OR NOT ('search_path=pg_catalog'=ANY(proconfig))
     FROM pg_proc WHERE oid='public.handle_new_user()'::regprocedure) THEN
  RAISE EXCEPTION 'signup trigger search_path is not pinned to pg_catalog';
 END IF;
 IF (SELECT relrowsecurity IS NOT TRUE FROM pg_class WHERE oid='public.profiles'::regclass) THEN
  RAISE EXCEPTION 'profile RLS is disabled';
 END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='profiles') <> 3 THEN
  RAISE EXCEPTION 'owner profile policies changed unexpectedly';
 END IF;
END $$;

-- Simulate a new Auth row as the table owner. Trigger must still create profile.
INSERT INTO auth.users(id,raw_user_meta_data) VALUES
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','{"display_name":"Synthetic A"}'),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','{"display_name":"Synthetic B"}');
DO $$ BEGIN
 IF (SELECT count(*) FROM public.profiles) <> 2 THEN
  RAISE EXCEPTION 'signup trigger did not create exactly two synthetic profiles';
 END IF;
 IF (SELECT display_name FROM public.profiles WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc') <> 'Synthetic A' THEN
  RAISE EXCEPTION 'signup trigger did not preserve display_name metadata';
 END IF;
END $$;

SET ROLE anon;
DO $$ BEGIN
 BEGIN
  PERFORM * FROM public.profiles;
  RAISE EXCEPTION 'anon read profile table';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

SET ROLE authenticated;
SET request.jwt.claim.sub = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
DO $$ BEGIN
 IF (SELECT count(*) FROM public.profiles) <> 1 THEN
  RAISE EXCEPTION 'A cannot read exactly its own profile';
 END IF;
END $$;
UPDATE public.profiles SET display_name='A updated' WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
DO $$ BEGIN
 IF (SELECT display_name FROM public.profiles WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc') <> 'A updated' THEN
  RAISE EXCEPTION 'A cannot update own profile';
 END IF;
 IF EXISTS (SELECT 1 FROM public.profiles WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd') THEN
  RAISE EXCEPTION 'A can read B profile';
 END IF;
END $$;
DO $$ BEGIN
 BEGIN
  INSERT INTO public.profiles(id,display_name)
   VALUES ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','spoofed');
  RAISE EXCEPTION 'A inserted profile for B';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
\echo 'FC-010D synthetic profile/signup security checks PASS.'
