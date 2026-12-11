-- FC-012A: persistent, account-owned Flush agent conversations.
-- Apply only through the reviewed Supabase migration workflow after CI passes.
-- This migration creates new tables only; it does not modify existing study data.

BEGIN;

CREATE TABLE public.agent_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_id text NOT NULL CHECK (agent_id IN (
    'deck_builder', 'personal_tutor', 'quiz_coach', 'study_planner', 'progress_analyst'
  )),
  title text NOT NULL DEFAULT 'New conversation'
    CHECK (char_length(title) BETWEEN 1 AND 100),
  context_type text CHECK (context_type IN ('note', 'deck')),
  context_id uuid,
  CONSTRAINT agent_conversations_context_pair_check CHECK (
    (context_type IS NULL AND context_id IS NULL) OR
    (context_type IS NOT NULL AND context_id IS NOT NULL)
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_conversations_id_user_unique UNIQUE (id, user_id)
);

CREATE INDEX agent_conversations_user_updated_idx
  ON public.agent_conversations (user_id, updated_at DESC);

CREATE TABLE public.agent_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 12000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_messages_conversation_owner_fk
    FOREIGN KEY (conversation_id, user_id)
    REFERENCES public.agent_conversations (id, user_id) ON DELETE CASCADE
);

CREATE INDEX agent_messages_conversation_created_idx
  ON public.agent_messages (conversation_id, created_at ASC, id ASC);

ALTER TABLE public.agent_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.agent_conversations, public.agent_messages
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.agent_conversations TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.agent_messages TO authenticated;

CREATE POLICY "read own agent conversations"
  ON public.agent_conversations FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
CREATE POLICY "create own agent conversations"
  ON public.agent_conversations FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "update own agent conversations"
  ON public.agent_conversations FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "delete own agent conversations"
  ON public.agent_conversations FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "read own agent messages"
  ON public.agent_messages FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
CREATE POLICY "create own agent messages"
  ON public.agent_messages FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "delete own agent messages"
  ON public.agent_messages FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

COMMIT;
