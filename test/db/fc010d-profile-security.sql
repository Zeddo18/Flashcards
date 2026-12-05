-- FC-010D synthetic PostgreSQL 17 regression tests only. No Supabase connection.
\set ON_ERROR_STOP on
BEGIN;
\echo 'Checking FC-010D profile grants, owner RLS and signup trigger.'

DO $$
DECLARE privilege text;
BEGIN
 FOREACH privilege IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
  IF has_table_privilege('anon','public.profiles',privilege) THEN
   RAISE EXCEPTION 'anon retains direct profile privileges: %', privilege;
  END IF;
 END LOOP;
 FOREACH privilege IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE'] LOOP
  IF NOT has_table_privilege('authenticated','public.profiles',privilege) THEN
   RAISE EXCEPTION 'authenticated profile CRUD grant unexpectedly removed: %', privilege;
  END IF;
 END LOOP;
 FOREACH privilege IN ARRAY ARRAY['TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
  IF has_table_privilege('authenticated','public.profiles',privilege) THEN
   RAISE EXCEPTION 'authenticated retains excessive profile privileges: %', privilege;
  END IF;
 END LOOP;
 IF EXISTS (SELECT 1 FROM pg_class c,
  LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
  WHERE c.oid='public.profiles'::regclass AND a.grantee=0) THEN
  RAISE EXCEPTION 'PUBLIC retains profile privileges';
 END IF;
END $$;
\echo 'PASS FC010D-01 effective table privileges including PUBLIC/inherited access'

DO $$
BEGIN
 IF has_function_privilege('anon','public.handle_new_user()','EXECUTE')
 OR has_function_privilege('authenticated','public.handle_new_user()','EXECUTE')
 OR has_function_privilege('fc010d_auth_admin','public.handle_new_user()','EXECUTE')
 OR EXISTS (SELECT 1 FROM pg_proc p,
  LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  WHERE p.oid='public.handle_new_user()'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE') THEN
  RAISE EXCEPTION 'client/PUBLIC can execute signup trigger function directly';
 END IF;
 IF (SELECT count(*) FROM fc010d_test.baseline) IS DISTINCT FROM 1::bigint THEN
  RAISE EXCEPTION 'missing exact trigger/function/policy baseline';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN fc010d_test.baseline b ON p.oid=b.function_oid
  JOIN pg_trigger t ON t.oid=b.trigger_oid AND t.tgfoid=p.oid
  WHERE p.proowner=b.proowner AND p.prosrc=b.prosrc AND p.prosecdef=b.prosecdef
   AND p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog']
   AND t.tgrelid='auth.users'::regclass AND t.tgname='on_auth_user_created' AND t.tgenabled='O') THEN
  RAISE EXCEPTION 'signup trigger binding, owner, body, SECURITY DEFINER or search_path changed unexpectedly';
 END IF;
 IF (SELECT relrowsecurity FROM pg_class WHERE oid='public.profiles'::regclass) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'profile RLS is disabled';
 END IF;
 IF (SELECT jsonb_agg(to_jsonb(pol) ORDER BY pol.policyname) FROM pg_policies pol
  WHERE schemaname='public' AND tablename='profiles')
  IS DISTINCT FROM (SELECT policies FROM fc010d_test.baseline) THEN
  RAISE EXCEPTION 'owner profile policies changed unexpectedly';
 END IF;
END $$;
\echo 'PASS FC010D-02 function ACL, pinned search_path, exact trigger and policy preservation'

-- Exercise the existing SECURITY DEFINER trigger with an unprivileged Auth writer.
SET ROLE fc010d_auth_admin;
DO $$ BEGIN
 IF has_table_privilege(current_user,'public.profiles','INSERT')
 OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)) THEN
  RAISE EXCEPTION 'synthetic Auth writer can bypass the signup trigger';
 END IF;
END $$;
INSERT INTO auth.users(id,raw_user_meta_data) VALUES
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','{"display_name":"Synthetic A"}'),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','{"display_name":"Synthetic B"}');
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.profiles) IS DISTINCT FROM 2::bigint THEN
  RAISE EXCEPTION 'signup trigger did not create exactly two synthetic profiles';
 END IF;
 IF (SELECT display_name FROM public.profiles WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc') IS DISTINCT FROM 'Synthetic A'
 OR (SELECT display_name FROM public.profiles WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd') IS DISTINCT FROM 'Synthetic B'
 OR EXISTS (SELECT 1 FROM public.profiles WHERE units IS DISTINCT FROM 'metric') THEN
  RAISE EXCEPTION 'signup trigger did not preserve metadata/defaults';
 END IF;
END $$;
\echo 'PASS FC010D-03 restricted Auth INSERT still creates both profiles after EXECUTE revocation'

SET ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM * FROM public.profiles; RAISE EXCEPTION 'anon read profile table';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.profiles(id) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  RAISE EXCEPTION 'anon inserted profile'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.profiles SET display_name='unauthorized'; RAISE EXCEPTION 'anon updated profiles';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.profiles; RAISE EXCEPTION 'anon deleted profiles';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN TRUNCATE public.profiles; RAISE EXCEPTION 'anon truncated profiles';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.handle_new_user(); RAISE EXCEPTION 'anon executed signup function';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
\echo 'PASS FC010D-04 actual anonymous CRUD, TRUNCATE and direct function calls denied'

SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
DO $$ DECLARE changed bigint; BEGIN
 IF (SELECT count(*) FROM public.profiles) IS DISTINCT FROM 1::bigint
 OR (SELECT id FROM public.profiles) IS DISTINCT FROM 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid THEN
  RAISE EXCEPTION 'A cannot read exactly its own profile';
 END IF;
 UPDATE public.profiles SET display_name='A updated' WHERE id=auth.uid();
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>1 OR (SELECT display_name FROM public.profiles WHERE id=auth.uid()) IS DISTINCT FROM 'A updated' THEN
  RAISE EXCEPTION 'A cannot update own profile';
 END IF;
 IF EXISTS (SELECT 1 FROM public.profiles WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd') THEN
  RAISE EXCEPTION 'A can read B profile';
 END IF;
END $$;
RESET ROLE;
\echo 'PASS FC010D-05 A owner SELECT and UPDATE succeed while B is invisible'

SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
DO $$ DECLARE changed bigint; BEGIN
 IF (SELECT count(*) FROM public.profiles) IS DISTINCT FROM 1::bigint
 OR (SELECT id FROM public.profiles) IS DISTINCT FROM 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid THEN
  RAISE EXCEPTION 'B cannot read exactly its own profile';
 END IF;
 UPDATE public.profiles SET display_name='B updated' WHERE id=auth.uid();
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>1 OR (SELECT display_name FROM public.profiles WHERE id=auth.uid()) IS DISTINCT FROM 'B updated' THEN
  RAISE EXCEPTION 'B cannot update own profile';
 END IF;
END $$;
RESET ROLE;
\echo 'PASS FC010D-06 reciprocal B owner SELECT and UPDATE isolation'

SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
DO $$ DECLARE changed bigint; BEGIN
 UPDATE public.profiles SET display_name='A attacked B' WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>0 THEN RAISE EXCEPTION 'A updated B profile'; END IF;
 DELETE FROM public.profiles WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>0 THEN RAISE EXCEPTION 'A deleted B profile'; END IF;
END $$;
SET LOCAL request.jwt.claim.sub = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
DO $$ DECLARE changed bigint; BEGIN
 UPDATE public.profiles SET display_name='B attacked A' WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>0 THEN RAISE EXCEPTION 'B updated A profile'; END IF;
 DELETE FROM public.profiles WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>0 THEN RAISE EXCEPTION 'B deleted A profile'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT display_name FROM public.profiles WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc') IS DISTINCT FROM 'A updated'
 OR (SELECT display_name FROM public.profiles WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd') IS DISTINCT FROM 'B updated' THEN
  RAISE EXCEPTION 'cross-account mutation changed or removed the owner data';
 END IF;
END $$;
\echo 'PASS FC010D-07 both cross-account UPDATE/DELETE directions denied and owner data intact'

SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
DO $$ BEGIN
 BEGIN INSERT INTO public.profiles(id,display_name)
  VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','spoofed');
  RAISE EXCEPTION 'A inserted profile for B'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.profiles SET id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' WHERE id=auth.uid();
  RAISE EXCEPTION 'WITH CHECK allowed ownership reassignment'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL request.jwt.claim.sub = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
DO $$ BEGIN
 BEGIN INSERT INTO public.profiles(id) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  RAISE EXCEPTION 'B inserted profile for A'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.profiles SET id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' WHERE id=auth.uid();
  RAISE EXCEPTION 'WITH CHECK allowed reciprocal ownership reassignment'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
\echo 'PASS FC010D-08 spoofed INSERT and WITH CHECK ownership transfer denied in both directions'

-- Only test setup removes these synthetic trigger-created profiles, to exercise
-- the existing owner INSERT policy independently of the signup trigger.
DELETE FROM public.profiles WHERE id IN ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd');
SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
INSERT INTO public.profiles(id,display_name) VALUES (auth.uid(),'A restored by owner');
SET LOCAL request.jwt.claim.sub = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
INSERT INTO public.profiles(id,display_name) VALUES (auth.uid(),'B restored by owner');
RESET ROLE;
DO $$ BEGIN
 IF (SELECT display_name FROM public.profiles WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc') IS DISTINCT FROM 'A restored by owner'
 OR (SELECT display_name FROM public.profiles WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd') IS DISTINCT FROM 'B restored by owner' THEN
  RAISE EXCEPTION 'authenticated owner INSERT failed';
 END IF;
END $$;
\echo 'PASS FC010D-09 both owners can INSERT their missing profile'

SET ROLE authenticated;
DO $$ BEGIN
 BEGIN TRUNCATE public.profiles; RAISE EXCEPTION 'authenticated truncated profiles';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN ALTER TABLE fc010d_test.reference_probe ADD CONSTRAINT profiles_reference_probe
  FOREIGN KEY(id) REFERENCES public.profiles(id);
  RAISE EXCEPTION 'authenticated created foreign key to profiles'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.handle_new_user(); RAISE EXCEPTION 'authenticated executed signup function';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
\echo 'PASS FC010D-10 authenticated TRUNCATE, REFERENCES and direct function invocation denied'

-- DELETE is granted at table level, but none of the three original RLS policies
-- authorizes it. Preserve this existing default denial instead of adding access.
SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
DO $$ DECLARE changed bigint; BEGIN
 DELETE FROM public.profiles WHERE id=auth.uid(); GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>0 THEN RAISE EXCEPTION 'owner DELETE unexpectedly bypassed the existing policy'; END IF;
END $$;
SET LOCAL request.jwt.claim.sub = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
DO $$ DECLARE changed bigint; BEGIN
 DELETE FROM public.profiles WHERE id=auth.uid(); GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>0 THEN RAISE EXCEPTION 'reciprocal owner DELETE unexpectedly bypassed the existing policy'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.profiles) IS DISTINCT FROM 2::bigint THEN
  RAISE EXCEPTION 'owner DELETE removed a profile without a DELETE policy';
 END IF;
END $$;
\echo 'PASS FC010D-11 existing no-DELETE policy preserved despite retained CRUD grants'

-- All behavioral records and probes above are rolled back; the entire database
-- service is also disposable. No cleanup against any real project is needed.
ROLLBACK;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM public.profiles)
 OR EXISTS (SELECT 1 FROM auth.users WHERE id IN ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd')) THEN
  RAISE EXCEPTION 'synthetic profile/signup records were not rolled back';
 END IF;
END $$;
\echo 'PASS FC010D-12 all behavioral test records rolled back'
\echo 'FC-010D synthetic profile/signup security checks PASS: 12 groups.'
