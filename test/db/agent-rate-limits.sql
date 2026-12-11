-- FC-012I: shared rate-limit behavior under authenticated synthetic accounts.
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF has_table_privilege('anon','public.agent_rate_limits','SELECT')
     OR has_table_privilege('authenticated','public.agent_rate_limits','SELECT') THEN
    RAISE EXCEPTION 'Rate-limit table must not be directly readable';
  END IF;
  IF has_function_privilege('anon','public.consume_agent_request()','EXECUTE')
     OR has_function_privilege('anon','public.release_agent_request()','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role must not execute rate-limit RPCs';
  END IF;
  IF NOT has_function_privilege('authenticated','public.consume_agent_request()','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.release_agent_request()','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role must execute rate-limit RPCs';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='agent_rate_limits'
      AND column_name='in_flight_expires_at'
  ) THEN RAISE EXCEPTION 'Abandoned reservation expiry missing'; END IF;
END $$;

SET ROLE authenticated;
SET request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
DO $$
DECLARE v_allowed boolean; i integer;
BEGIN
  SELECT allowed INTO v_allowed FROM public.consume_agent_request();
  IF NOT v_allowed THEN RAISE EXCEPTION 'First shared request should pass'; END IF;
  SELECT allowed INTO v_allowed FROM public.consume_agent_request();
  IF NOT v_allowed THEN RAISE EXCEPTION 'Second concurrent shared request should pass'; END IF;
  SELECT allowed INTO v_allowed FROM public.consume_agent_request();
  IF v_allowed THEN RAISE EXCEPTION 'Third concurrent request should be denied'; END IF;

  PERFORM public.release_agent_request();
  SELECT allowed INTO v_allowed FROM public.consume_agent_request();
  IF NOT v_allowed THEN RAISE EXCEPTION 'Released concurrency slot should be reusable'; END IF;
  PERFORM public.release_agent_request();
  PERFORM public.release_agent_request();

  FOR i IN 1..27 LOOP
    SELECT allowed INTO v_allowed FROM public.consume_agent_request();
    IF NOT v_allowed THEN RAISE EXCEPTION 'Request % should fit within hourly quota', i + 3; END IF;
    PERFORM public.release_agent_request();
  END LOOP;

  SELECT allowed INTO v_allowed FROM public.consume_agent_request();
  IF v_allowed THEN RAISE EXCEPTION 'Thirty-first hourly request should be denied'; END IF;
END $$;
RESET ROLE;

SET ROLE authenticated;
SET request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
DO $$
DECLARE v_allowed boolean;
BEGIN
  SELECT allowed INTO v_allowed FROM public.consume_agent_request();
  IF NOT v_allowed THEN RAISE EXCEPTION 'Account B should have an independent quota'; END IF;
  PERFORM public.release_agent_request();
END $$;
RESET ROLE;

\echo 'FC-012I shared hourly quota, concurrency limit, release, and account isolation PASS.'
