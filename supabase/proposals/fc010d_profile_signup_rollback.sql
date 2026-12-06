-- FC-010D ROLLBACK PROPOSAL ONLY.
-- Restores the exact ACLs captured in docs/fc010d-consumer-inventory-rollback-plan.md.
-- Do NOT run unless a fresh pre-change snapshot matches that document exactly.
-- This deliberately restores the previously observed broad privileges.
BEGIN;

GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.profiles TO anon, authenticated;

GRANT EXECUTE ON FUNCTION public.handle_new_user()
  TO PUBLIC, anon, authenticated;

ALTER FUNCTION public.handle_new_user() SET search_path TO public;

COMMIT;

-- After rollback, compare pg_class.relacl and pg_proc.proacl (expanded with
-- aclexplode) against the fresh pre-change snapshot. Confirm owner, RLS policies,
-- function owner/body/SECURITY DEFINER, and trigger binding are unchanged.
-- service_role grants are intentionally untouched by this proposal.
