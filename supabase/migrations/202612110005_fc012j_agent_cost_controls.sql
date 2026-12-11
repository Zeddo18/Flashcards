-- FC-012J: AI usage ledger, configurable pricing, global budgets, and emergency stop.
-- All changes are additive. Run in reviewed migration workflow only.

BEGIN;

CREATE TABLE public.agent_ai_controls (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT true,
  daily_budget_usd_micros bigint NOT NULL DEFAULT 1000000 CHECK (daily_budget_usd_micros >= 0),
  monthly_budget_usd_micros bigint NOT NULL DEFAULT 10000000 CHECK (monthly_budget_usd_micros >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.agent_ai_controls(singleton, enabled, daily_budget_usd_micros, monthly_budget_usd_micros)
VALUES (true, true, 1000000, 10000000)
ON CONFLICT (singleton) DO NOTHING;

CREATE TABLE public.agent_model_pricing (
  model text PRIMARY KEY,
  input_usd_micros_per_million bigint NOT NULL CHECK (input_usd_micros_per_million >= 0),
  output_usd_micros_per_million bigint NOT NULL CHECK (output_usd_micros_per_million >= 0),
  pricing_tier text NOT NULL CHECK (pricing_tier IN ('standard_paid')),
  source_url text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.agent_model_pricing
  (model, input_usd_micros_per_million, output_usd_micros_per_million, pricing_tier, source_url)
VALUES
  ('gemini-2.5-flash-lite', 100000, 400000, 'standard_paid',
   'https://ai.google.dev/gemini-api/docs/pricing')
ON CONFLICT (model) DO NOTHING;

CREATE TABLE public.agent_usage_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_id text NOT NULL CHECK (agent_id IN (
    'deck_builder', 'personal_tutor', 'quiz_coach', 'study_planner', 'progress_analyst'
  )),
  request_kind text NOT NULL CHECK (request_kind IN ('chat', 'deck_generation')),
  model text NOT NULL,
  input_tokens integer CHECK (input_tokens >= 0),
  output_tokens integer CHECK (output_tokens >= 0),
  total_tokens integer CHECK (total_tokens >= 0),
  cost_usd_micros bigint CHECK (cost_usd_micros >= 0),
  pricing_tier text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (input_tokens IS NULL AND output_tokens IS NULL AND total_tokens IS NULL AND cost_usd_micros IS NULL)
    OR
    (input_tokens IS NOT NULL AND output_tokens IS NOT NULL AND total_tokens IS NOT NULL AND cost_usd_micros IS NOT NULL)
  )
);
CREATE INDEX agent_usage_events_user_created_idx
  ON public.agent_usage_events(user_id, created_at DESC);
CREATE INDEX agent_usage_events_created_idx
  ON public.agent_usage_events(created_at DESC);

ALTER TABLE public.agent_ai_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_model_pricing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_usage_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.agent_ai_controls, public.agent_model_pricing, public.agent_usage_events
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.agent_usage_events_id_seq FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.consume_agent_request()
RETURNS TABLE (allowed boolean, retry_after integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_row public.agent_rate_limits%ROWTYPE;
  v_controls public.agent_ai_controls%ROWTYPE;
  v_day_cost bigint;
  v_month_cost bigint;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_controls FROM public.agent_ai_controls WHERE singleton = true;
  IF NOT FOUND OR NOT v_controls.enabled THEN
    RETURN QUERY SELECT false, 300;
    RETURN;
  END IF;

  SELECT COALESCE(SUM(cost_usd_micros), 0) INTO v_day_cost
  FROM public.agent_usage_events
  WHERE user_id = v_user AND created_at >= date_trunc('day', v_now);
  SELECT COALESCE(SUM(cost_usd_micros), 0) INTO v_month_cost
  FROM public.agent_usage_events
  WHERE user_id = v_user AND created_at >= date_trunc('month', v_now);

  IF v_controls.daily_budget_usd_micros IS NOT NULL
     AND v_day_cost >= v_controls.daily_budget_usd_micros THEN
    RETURN QUERY SELECT false,
      GREATEST(1, CEIL(EXTRACT(EPOCH FROM (date_trunc('day', v_now) + interval '1 day' - v_now)))::integer);
    RETURN;
  END IF;
  IF v_controls.monthly_budget_usd_micros IS NOT NULL
     AND v_month_cost >= v_controls.monthly_budget_usd_micros THEN
    RETURN QUERY SELECT false,
      GREATEST(1, CEIL(EXTRACT(EPOCH FROM (date_trunc('month', v_now) + interval '1 month' - v_now)))::integer);
    RETURN;
  END IF;

  INSERT INTO public.agent_rate_limits
    (user_id, window_started_at, request_count, in_flight, in_flight_expires_at, updated_at)
  VALUES (v_user, v_now, 1, 1, v_now + interval '2 minutes', v_now)
  ON CONFLICT (user_id) DO UPDATE
    SET window_started_at = CASE
          WHEN public.agent_rate_limits.window_started_at <= v_now - interval '1 hour'
          THEN v_now ELSE public.agent_rate_limits.window_started_at END,
        request_count = CASE
          WHEN public.agent_rate_limits.window_started_at <= v_now - interval '1 hour'
          THEN 1 ELSE public.agent_rate_limits.request_count + 1 END,
        in_flight = CASE
          WHEN public.agent_rate_limits.in_flight_expires_at <= v_now THEN 1
          ELSE public.agent_rate_limits.in_flight + 1 END,
        in_flight_expires_at = v_now + interval '2 minutes',
        updated_at = v_now
    WHERE
      (public.agent_rate_limits.window_started_at <= v_now - interval '1 hour'
       OR public.agent_rate_limits.request_count < 30)
      AND (CASE WHEN public.agent_rate_limits.in_flight_expires_at <= v_now
                THEN 0 ELSE public.agent_rate_limits.in_flight END) < 2
  RETURNING * INTO v_row;

  IF FOUND THEN
    RETURN QUERY SELECT true, 0;
    RETURN;
  END IF;

  SELECT * INTO v_row FROM public.agent_rate_limits WHERE user_id = v_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Could not reserve agent request capacity';
  END IF;
  IF v_row.in_flight_expires_at > v_now AND v_row.in_flight >= 2 THEN
    RETURN QUERY SELECT false, 5;
  ELSE
    RETURN QUERY SELECT false,
      GREATEST(1, CEIL(EXTRACT(EPOCH FROM
        (v_row.window_started_at + interval '1 hour' - v_now)))::integer);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_agent_usage(
  p_agent_id text,
  p_request_kind text,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_total_tokens integer
)
RETURNS TABLE (cost_usd_micros bigint, pricing_tier text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_pricing public.agent_model_pricing%ROWTYPE;
  v_cost bigint;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_agent_id NOT IN ('deck_builder','personal_tutor','quiz_coach','study_planner','progress_analyst')
     OR p_request_kind NOT IN ('chat','deck_generation')
     OR p_model IS NULL OR length(p_model) > 100
     OR p_input_tokens IS NULL OR p_output_tokens IS NULL OR p_total_tokens IS NULL
     OR p_input_tokens < 0 OR p_output_tokens < 0 OR p_total_tokens < 0
     OR p_input_tokens > 1000000 OR p_output_tokens > 100000
     OR p_total_tokens < p_input_tokens OR p_total_tokens < p_output_tokens THEN
    RAISE EXCEPTION 'Invalid AI usage metadata' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_pricing FROM public.agent_model_pricing WHERE model = p_model;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No configured price for model %', p_model USING ERRCODE = '22023';
  END IF;

  v_cost := CEIL(
    (p_input_tokens::numeric * v_pricing.input_usd_micros_per_million +
     p_output_tokens::numeric * v_pricing.output_usd_micros_per_million) / 1000000
  )::bigint;

  INSERT INTO public.agent_usage_events
    (user_id, agent_id, request_kind, model, input_tokens, output_tokens,
     total_tokens, cost_usd_micros, pricing_tier)
  VALUES
    (v_user, p_agent_id, p_request_kind, p_model, p_input_tokens, p_output_tokens,
     p_total_tokens, v_cost, v_pricing.pricing_tier);

  RETURN QUERY SELECT v_cost, v_pricing.pricing_tier;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_agent_usage()
RETURNS TABLE (
  today_requests bigint,
  today_input_tokens bigint,
  today_output_tokens bigint,
  today_cost_usd_micros bigint,
  month_requests bigint,
  month_input_tokens bigint,
  month_output_tokens bigint,
  month_cost_usd_micros bigint,
  ai_enabled boolean,
  daily_budget_usd_micros bigint,
  monthly_budget_usd_micros bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT
    COUNT(*) FILTER (WHERE e.created_at >= date_trunc('day', now())),
    COALESCE(SUM(e.input_tokens) FILTER (WHERE e.created_at >= date_trunc('day', now())), 0),
    COALESCE(SUM(e.output_tokens) FILTER (WHERE e.created_at >= date_trunc('day', now())), 0),
    COALESCE(SUM(e.cost_usd_micros) FILTER (WHERE e.created_at >= date_trunc('day', now())), 0),
    COUNT(*) FILTER (WHERE e.created_at >= date_trunc('month', now())),
    COALESCE(SUM(e.input_tokens) FILTER (WHERE e.created_at >= date_trunc('month', now())), 0),
    COALESCE(SUM(e.output_tokens) FILTER (WHERE e.created_at >= date_trunc('month', now())), 0),
    COALESCE(SUM(e.cost_usd_micros) FILTER (WHERE e.created_at >= date_trunc('month', now())), 0),
    c.enabled, c.daily_budget_usd_micros, c.monthly_budget_usd_micros
  FROM public.agent_ai_controls c
  LEFT JOIN public.agent_usage_events e ON e.user_id = auth.uid()
  WHERE c.singleton = true
  GROUP BY c.enabled, c.daily_budget_usd_micros, c.monthly_budget_usd_micros;
$$;

REVOKE ALL ON FUNCTION public.record_agent_usage(text,text,text,integer,integer,integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_agent_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_agent_usage(text,text,text,integer,integer,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_agent_usage() TO authenticated;

COMMIT;
