-- FC-009C/FC-009E public-deck RPC tests.
-- Disposable PostgreSQL 17 database only; synthetic rows and accounts.
\set ON_ERROR_STOP on
\echo 'Checking exact-slug public-deck RPC contract.'

DO $$
DECLARE
  function_oid oid := 'public.get_public_deck(text)'::regprocedure;
BEGIN
  IF NOT has_function_privilege('anon', function_oid, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', function_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Required client roles cannot execute get_public_deck';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(p.proacl) acl
    WHERE p.oid = function_oid
      AND acl.grantee = 0
      AND acl.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'PUBLIC retains default EXECUTE on get_public_deck';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid = function_oid
      AND p.prosecdef
      AND p.provolatile = 's'
      AND p.proconfig @> ARRAY['search_path=pg_catalog']
  ) THEN
    RAISE EXCEPTION 'RPC must be STABLE SECURITY DEFINER with fixed search_path';
  END IF;
  IF has_table_privilege('anon','public.decks','SELECT') THEN
    RAISE EXCEPTION 'Anonymous role retains direct base-table SELECT';
  END IF;
END $$;

SET ROLE anon;
DO $$
DECLARE
  payload jsonb;
  field_count integer;
BEGIN
  payload := public.get_public_deck('only-test');
  IF payload IS NULL THEN
    RAISE EXCEPTION 'Anonymous exact-slug lookup did not return the published deck';
  END IF;
  IF payload->>'name' <> 'B shared' THEN
    RAISE EXCEPTION 'RPC returned the wrong deck';
  END IF;
  IF payload->'cards' <> '[{"front":"Q","back":"A"}]'::jsonb THEN
    RAISE EXCEPTION 'RPC returned unexpected card content';
  END IF;
  SELECT count(*) INTO field_count FROM jsonb_object_keys(payload);
  IF field_count <> 3
     OR payload ? 'id'
     OR payload ? 'user_id'
     OR payload ? 'color'
     OR payload ? 'is_public'
     OR payload ? 'public_slug'
     OR payload ? 'updated_at' THEN
    RAISE EXCEPTION 'RPC returned fields outside the approved minimal projection';
  END IF;
  IF public.get_public_deck('notpublic2') IS NOT NULL THEN
    RAISE EXCEPTION 'Unpublished deck was returned by the public RPC';
  END IF;
  IF public.get_public_deck('missing999') IS NOT NULL THEN
    RAISE EXCEPTION 'Unknown slug did not return null';
  END IF;
  BEGIN
    PERFORM count(*) FROM public.decks;
    RAISE EXCEPTION 'Anonymous role can read the base deck table';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

SET ROLE authenticated;
SET request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.decks) <> 2 THEN
    RAISE EXCEPTION 'Authenticated user must see only its two owned decks in base table';
  END IF;
  IF public.get_public_deck('only-test')->>'name' <> 'B shared' THEN
    RAISE EXCEPTION 'Authenticated public-link lookup failed for a non-owner';
  END IF;
END $$;
RESET ROLE;

\echo 'FC-009C/FC-009E exact-slug public-deck RPC checks PASS.'
