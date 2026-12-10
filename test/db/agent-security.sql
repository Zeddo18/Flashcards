-- FC-012A: run only after the existing synthetic test/db/fixture.sql.
-- Verifies owner isolation for the new agent conversation tables.
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.agent_conversations'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.agent_messages'::regclass) THEN
    RAISE EXCEPTION 'Agent tables must have RLS enabled';
  END IF;
  IF has_table_privilege('anon','public.agent_conversations','SELECT')
     OR has_table_privilege('anon','public.agent_messages','SELECT') THEN
    RAISE EXCEPTION 'anon must not read agent data';
  END IF;
  IF has_table_privilege('authenticated','public.agent_messages','UPDATE')
     OR has_table_privilege('authenticated','public.agent_messages','TRUNCATE') THEN
    RAISE EXCEPTION 'Authenticated role has unnecessary message privileges';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='agent_conversations'
      AND policyname='read own agent conversations' AND qual LIKE '%auth.uid()%') THEN
    RAISE EXCEPTION 'Conversation ownership policy missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='agent_messages_conversation_owner_fk'
      AND contype='f') THEN
    RAISE EXCEPTION 'Message owner-bound composite foreign key missing';
  END IF;
END $$;

SET ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM count(*) FROM public.agent_conversations;
    RAISE EXCEPTION 'Anonymous role read agent conversations';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

SET ROLE authenticated;
SET request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
INSERT INTO public.agent_conversations(id,user_id,agent_id,title)
VALUES ('aaaaaaaa-1000-4000-8000-000000000001',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','personal_tutor','A tutor chat');
INSERT INTO public.agent_messages(id,conversation_id,user_id,role,content)
VALUES ('aaaaaaaa-2000-4000-8000-000000000001',
        'aaaaaaaa-1000-4000-8000-000000000001',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','user','Synthetic A message');

DO $$
DECLARE changed bigint;
BEGIN
  IF (SELECT count(*) FROM public.agent_conversations) <> 1
     OR (SELECT count(*) FROM public.agent_messages) <> 1 THEN
    RAISE EXCEPTION 'A cannot read its own agent records';
  END IF;
  BEGIN
    INSERT INTO public.agent_conversations(id,user_id,agent_id,title)
    VALUES ('aaaaaaaa-1000-4000-8000-000000000002',
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','personal_tutor','Spoofed B');
    RAISE EXCEPTION 'A created B conversation';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.agent_messages(conversation_id,user_id,role,content)
    VALUES ('aaaaaaaa-1000-4000-8000-000000000001',
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','user','Cross-owner message');
    RAISE EXCEPTION 'A inserted a message as B';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.agent_messages(conversation_id,user_id,role,content)
    VALUES ('bbbbbbbb-1000-4000-8000-000000000001',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','user','Wrong conversation');
    RAISE EXCEPTION 'A attached a message to B conversation';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  UPDATE public.agent_conversations SET title='A changed'
    WHERE id='bbbbbbbb-1000-4000-8000-000000000001';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 0 THEN RAISE EXCEPTION 'A updated B conversation'; END IF;
  DELETE FROM public.agent_conversations
    WHERE id='bbbbbbbb-1000-4000-8000-000000000001';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 0 THEN RAISE EXCEPTION 'A deleted B conversation'; END IF;
END $$;
RESET ROLE;

SET ROLE authenticated;
SET request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.agent_conversations) <> 0
     OR (SELECT count(*) FROM public.agent_messages) <> 0 THEN
    RAISE EXCEPTION 'B saw A agent conversations or messages';
  END IF;
END $$;
RESET ROLE;

DO $handoff$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='agent_conversations'
      AND column_name='handoff_context'
  ) THEN RAISE EXCEPTION 'Agent handoff context column missing'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.agent_conversations'::regclass
      AND conname LIKE '%handoff_context_check%'
  ) THEN RAISE EXCEPTION 'Agent handoff context size constraint missing'; END IF;
END $handoff$;

\echo 'FC-012F bounded handoff context schema PASS.'
\echo 'FC-012A synthetic agent conversation isolation PASS.'
