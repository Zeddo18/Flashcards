-- FC-012I: shared per-account Gemini request and concurrency limits.
-- Atomic RPCs make the limit consistent across all Vercel function instances.

BEGIN;

CREATE TABLE public.agent_rate_limits (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count BETWEEN 0 AND 30),
  in_flight integer NOT NULL DEFAULT 0 CHECK (in_flight BETWEEN 0 AND 2),
  in_flight_expires_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.agent_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.agent_rate_limits FROM PUBLIC, anon, authenticated;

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
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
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

  SELECT * INTO v_row
  FROM public.agent_rate_limits
  WHERE user_id = v_user;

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

CREATE OR REPLACE FUNCTION public.release_agent_request()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.agent_rate_limits
  SET in_flight = CASE WHEN in_flight_expires_at <= clock_timestamp() THEN 0
                       ELSE GREATEST(0, in_flight - 1) END,
      updated_at = clock_timestamp()
  WHERE user_id = v_user;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_agent_request() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.release_agent_request() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_agent_request() TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_agent_request() TO authenticated;

COMMIT;
