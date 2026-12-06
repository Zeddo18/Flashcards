-- FC-010D synthetic-only fixture. Never use production rows or credentials.
\set ON_ERROR_STOP on
ALTER TABLE auth.users ADD COLUMN raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE public.profiles (
 id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 display_name text,
 sex text,
 birth_date date,
 height_cm numeric(5,1),
 weight_kg numeric(5,1),
 activity_level text,
 goal text,
 units text NOT NULL DEFAULT 'metric',
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own profile read" ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "own profile insert" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY "own profile update" ON public.profiles FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 INSERT INTO public.profiles (id, display_name)
 VALUES (new.id, new.raw_user_meta_data->>'display_name')
 ON CONFLICT (id) DO NOTHING;
 RETURN new;
END $$;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
 FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Auth service stand-in: can insert Auth rows, but is neither the table/function
-- owner nor a superuser/BYPASSRLS role. It receives no direct profile privileges.
CREATE ROLE fc010d_auth_admin NOLOGIN NOSUPERUSER NOBYPASSRLS;
GRANT USAGE ON SCHEMA auth, public TO fc010d_auth_admin;
GRANT INSERT (id, raw_user_meta_data) ON auth.users TO fc010d_auth_admin;

-- Persist catalog baselines between the workflow's separate psql connections.
-- This schema and all accounts are disposable test objects, not a migration.
CREATE SCHEMA fc010d_test;
-- A permanent, test-only referencing table avoids PostgreSQL's prohibition on
-- foreign keys from temporary tables to permanent tables. Ownership allows the
-- test role to ALTER this probe, so denial must come from REFERENCES on profiles.
CREATE TABLE fc010d_test.reference_probe(id uuid);
ALTER TABLE fc010d_test.reference_probe OWNER TO authenticated;
GRANT USAGE ON SCHEMA fc010d_test TO authenticated;
CREATE TABLE fc010d_test.baseline AS
SELECT p.oid AS function_oid, p.proowner, p.prosrc, p.prosecdef,
 t.oid AS trigger_oid,
 (SELECT jsonb_agg(to_jsonb(pol) ORDER BY pol.policyname)
  FROM pg_policies pol WHERE schemaname='public' AND tablename='profiles') AS policies
FROM pg_proc p JOIN pg_trigger t ON t.tgfoid=p.oid
WHERE p.oid='public.handle_new_user()'::regprocedure
 AND t.tgrelid='auth.users'::regclass AND t.tgname='on_auth_user_created';

-- Reproduce the broad catalog grants found in the read-only production audit.
GRANT ALL PRIVILEGES ON TABLE public.profiles TO PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO PUBLIC, anon, authenticated;

