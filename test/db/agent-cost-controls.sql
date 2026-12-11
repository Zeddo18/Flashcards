-- FC-012J: verify token-cost accounting, account budgets and emergency stop.
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF has_table_privilege('anon','public.agent_usage_events','SELECT')
     OR has_table_privilege('authenticated','public.agent_usage_events','SELECT')
     OR has_table_privilege('authenticated','public.agent_ai_controls','UPDATE')
     OR has_table_privilege('authenticated','public.agent_model_pricing','SELECT') THEN
    RAISE EXCEPTION 'AI cost-control tables must not be directly accessible';
  END IF;
  IF has_function_privilege('anon','public.record_agent_usage(text,text,text,integer,integer,integer)','EXECUTE')
     OR has_function_privilege('anon','public.get_my_agent_usage()','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role must not use AI usage RPCs';
  END IF;
  IF NOT has_function_privilege('authenticated','public.record_agent_usage(text,text,text,integer,integer,integer)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.get_my_agent_usage()','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated usage RPC grants missing';
  END IF;
END $$;

SET ROLE authenticated;
SET request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
DO $$
DECLARE
  v_cost bigint;
  v_tier text;
  v_allowed boolean;
  v_summary record;
BEGIN
  SELECT cost_usd_micros, pricing_tier INTO v_cost, v_tier
  FROM public.record_agent_usage('personal_tutor','chat','gemini-2.5-flash-lite',1000,200,1200);
  IF v_cost <> 180 OR v_tier <> 'standard_paid' THEN
    RAISE EXCEPTION 'Expected 180 micro-USD token cost, got % / %', v_cost, v_tier;
  END IF;

  SELECT * INTO v_summary FROM public.get_my_agent_usage();
  IF v_summary.today_requests <> 1 OR v_summary.today_cost_usd_micros <> 180 THEN
    RAISE EXCEPTION 'Per-account usage summary is incorrect';
  END IF;
END $$;
RESET ROLE;

-- Zero means paid-provider spend is disabled; local-only requests remain available.
DO $$
DECLARE v_daily bigint; v_monthly bigint;
BEGIN
  SELECT daily_budget_usd_micros, monthly_budget_usd_micros INTO v_daily, v_monthly
  FROM public.agent_ai_controls WHERE singleton = true;
  IF v_daily <> 0 OR v_monthly <> 0 THEN
    RAISE EXCEPTION 'Free local mode must default paid budgets to zero';
  END IF;
END $$;

-- The operator-owned budget is deliberately tiny in this synthetic test.
UPDATE public.agent_ai_controls SET daily_budget_usd_micros = 100 WHERE singleton = true;
SET ROLE authenticated;
SET request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
DO $$
DECLARE v_allowed boolean;
BEGIN
  SELECT allowed INTO v_allowed FROM public.consume_agent_request();
  IF v_allowed THEN RAISE EXCEPTION 'Daily account budget should deny further requests'; END IF;
END $$;
RESET ROLE;

-- A separate account has an independent budget and no usage events.
SET ROLE authenticated;
SET request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
DO $$
DECLARE v_allowed boolean;
BEGIN
  SELECT allowed INTO v_allowed FROM public.consume_agent_request();
  IF NOT v_allowed THEN RAISE EXCEPTION 'Account B should have an independent budget'; END IF;
  PERFORM public.release_agent_request();
END $$;
RESET ROLE;

-- Emergency stop is controlled by the database operator, not client users.
UPDATE public.agent_ai_controls SET enabled = false WHERE singleton = true;
SET ROLE authenticated;
SET request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
DO $$
DECLARE v_allowed boolean;
BEGIN
  SELECT allowed INTO v_allowed FROM public.consume_agent_request();
  IF v_allowed THEN RAISE EXCEPTION 'Emergency stop did not block AI requests'; END IF;
END $$;
RESET ROLE;
UPDATE public.agent_ai_controls
SET enabled = true, daily_budget_usd_micros = 0,
    monthly_budget_usd_micros = 0, updated_at = now()
WHERE singleton = true;

\echo 'FC-012J usage cost, account budget, private reporting, and emergency stop PASS.'
