-- FC-009C: additive exact-slug public-deck read RPC.
-- This migration deliberately leaves the current table grants and RLS policy
-- unchanged so the existing frontend remains functional during the first rollout.
-- Anonymous base-table access is removed only in the later FC-009E hardening step.
BEGIN;

CREATE OR REPLACE FUNCTION public.get_public_deck(p_slug text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  SELECT pg_catalog.jsonb_build_object(
    'name', d.name,
    'cards', d.cards,
    'created_at', d.created_at
  )
  FROM public.decks AS d
  WHERE d.public_slug = p_slug
    AND d.is_public IS TRUE
  LIMIT 1
$function$;

-- SECURITY DEFINER functions in an exposed schema are callable APIs.
-- Grant only the two client roles that need to resolve a public share link.
REVOKE ALL ON FUNCTION public.get_public_deck(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_deck(text)
  TO anon, authenticated;

COMMENT ON FUNCTION public.get_public_deck(text) IS
  'Read-only exact-slug public deck lookup; returns only name, cards, and created_at.';

COMMIT;
