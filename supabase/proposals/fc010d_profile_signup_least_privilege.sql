-- FC-010D PROPOSAL ONLY. Apply only after every consumer is confirmed.
-- Tested against the synthetic FC-010D PostgreSQL fixture; not a production migration.
BEGIN;
REVOKE ALL PRIVILEGES ON TABLE public.profiles FROM PUBLIC, anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
 ON TABLE public.profiles FROM authenticated;
-- Preserve authenticated CRUD grants; existing RLS still controls each operation.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.profiles TO authenticated;

-- The function is trigger-only. PostgreSQL trigger execution remains valid
-- after revoking direct client EXECUTE; the bound trigger is not removed.
REVOKE EXECUTE ON FUNCTION public.handle_new_user()
 FROM PUBLIC, anon, authenticated;
-- The function body schema-qualifies public.profiles; pin built-ins only.
ALTER FUNCTION public.handle_new_user() SET search_path TO pg_catalog;
COMMIT;

