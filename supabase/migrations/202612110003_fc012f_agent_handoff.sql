-- FC-012F: bounded, user-initiated agent handoff context.
-- Additive only; no existing conversation content is rewritten.
BEGIN;
ALTER TABLE public.agent_conversations
  ADD COLUMN handoff_context text
  CHECK (handoff_context IS NULL OR char_length(handoff_context) <= 4000);
COMMIT;
