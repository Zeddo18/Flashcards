-- FC-009E: enforce unlisted public sharing through the exact-slug RPC only.
-- Apply only after FC-009D's RPC client is deployed and the RPC is verified.
BEGIN;

-- Anonymous users must not query or enumerate the base table.
REVOKE ALL PRIVILEGES ON TABLE public.decks FROM PUBLIC, anon;

-- Signed-in owners keep normal deck CRUD; remove non-CRUD table privileges.
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.decks FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.decks TO authenticated;

-- Public rows are no longer visible through direct table SELECT.
DROP POLICY IF EXISTS "read own or public" ON public.decks;
DROP POLICY IF EXISTS "read own" ON public.decks;
CREATE POLICY "read own"
  ON public.decks
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- The SECURITY DEFINER exact-slug RPC remains the sole anonymous read path.
-- Its EXECUTE grants and fixed search_path are established by FC-009C.

COMMIT;
