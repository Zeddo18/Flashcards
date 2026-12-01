-- FC-010C: lock down the shared timestamp trigger helper.
-- Trigger functions are invoked by their bound triggers; browser roles do not
-- need direct EXECUTE permission. Keep the function invoker-security.
BEGIN;

REVOKE EXECUTE ON FUNCTION public.touch_updated_at()
  FROM PUBLIC, anon, authenticated;
ALTER FUNCTION public.touch_updated_at()
  SET search_path TO pg_catalog;

COMMIT;
