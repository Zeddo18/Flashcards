'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const proposal = read('supabase/proposals/fc007a_least_privilege.sql');
const fixture = read('test/db/fixture.sql');
const regressions = read('test/db/security-regression.sql');
const workflow = read('.github/workflows/db-security.yml');
const studyMigration = read('supabase/migrations/20261204193035_fc008e_study_history_devices.sql');
const studyTests = read('test/db/study-history-sync.sql');
const publicDeckMigration = read('supabase/migrations/202612010001_fc009c_public_deck_rpc.sql');
const publicDeckTests = read('test/db/public-deck-rpc.sql');
const publicDeckHardening = read('supabase/migrations/20261201142000_fc009e_public_deck_table_hardening.sql');
const timestampHardening = read('supabase/migrations/20261201143000_fc010c_timestamp_helper_hardening.sql');
const profileFixture = read('test/db/fc010d-profile-fixture.sql');
const profileChecks = read('test/db/fc010d-profile-security.sql');
const profileProposal = read('supabase/proposals/fc010d_profile_signup_least_privilege.sql');

function validateProfileProposal(sql) {
  const statements = sql.replace(/--[^\n]*/g, '').split(';').map(s => s.trim().replace(/\s+/g, ' ').toLowerCase()).filter(Boolean);
  assert.deepEqual(statements, [
    'begin',
    'revoke all privileges on table public.profiles from public, anon',
    'revoke truncate, references, trigger, maintain on table public.profiles from authenticated',
    'grant select, insert, update, delete on table public.profiles to authenticated',
    'revoke execute on function public.handle_new_user() from public, anon, authenticated',
    'alter function public.handle_new_user() set search_path to pg_catalog',
    'commit'
  ]);
}

test('hardening SQL is explicitly marked review-only and narrowly scoped', () => {
  assert.match(proposal, /REVIEW ONLY/);
  assert.match(proposal, /REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN[\s\S]*public\.decks, public\.notes FROM anon, authenticated/i);
  assert.match(proposal, /REVOKE EXECUTE ON FUNCTION public\.touch_updated_at\(\)/i);
  assert.match(proposal, /ALTER FUNCTION public\.touch_updated_at\(\) SET search_path TO pg_catalog/i);
  const statements = proposal.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(statements, /\b(?:DROP|DELETE|UPDATE|INSERT|CREATE|ALTER\s+TABLE|ALTER\s+POLICY|GRANT|REVOKE\s+ALL)\b/i);
  assert.doesNotMatch(proposal, /\bpublic\.profiles\b|\bhandle_new_user\s*\(/i);
});

test('disposable database harness does not reference production credentials or host', () => {
  for (const text of [proposal, fixture, regressions, workflow, studyMigration, studyTests, publicDeckMigration, publicDeckTests, publicDeckHardening, timestampHardening, profileFixture, profileChecks, profileProposal]) {
    assert.doesNotMatch(text, /csdnqwricljioxrcwmwj|supabase\.co|service_role\b|eyJhbGci|password=.*(?:real|prod)/i);
  }
  assert.match(workflow, /postgres:17/);
  assert.match(workflow, /permissions:\s*\n\s*contents: read/);
  assert.match(workflow, /-f test\/db\/fixture\.sql/);
  assert.match(workflow, /-f supabase\/proposals\/fc007a_least_privilege\.sql/);
  assert.match(workflow, /-f test\/db\/security-regression\.sql/);
  assert.match(workflow, /-f supabase\/migrations\/20261204193035_fc008e_study_history_devices\.sql/);
  assert.match(workflow, /-f test\/db\/study-history-sync\.sql/);
});

test('real policy fixture contains ownership checks and deliberately synthetic users', () => {
  assert.match(fixture, /CREATE POLICY "update own"[\s\S]*WITH CHECK \(user_id = auth\.uid\(\)\)/);
  assert.match(fixture, /CREATE POLICY "update own notes"[\s\S]*WITH CHECK \(user_id = auth\.uid\(\)\)/);
  assert.match(fixture, /ENABLE ROW LEVEL SECURITY/g);
  assert.match(fixture, /aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/);
  assert.match(fixture, /bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/);
});

test('regression suite checks both user directions, public visibility and timestamp triggers', () => {
  assert.match(regressions, /SET ROLE anon/);
  assert.match(regressions, /SET ROLE authenticated/g);
  assert.match(regressions, /A updated B private deck/);
  assert.match(regressions, /A deleted B private note/);
  assert.match(regressions, /B must see both B-owned decks, not A private/);
  assert.match(regressions, /Timestamp triggers|timestamp triggers/i);
  assert.match(regressions, /CREATE TRIGGER deck_touch_test/);
});

test('FC-008E migration is isolated to per-device study history with owner RLS', () => {
  assert.match(studyMigration, /CREATE TABLE public\.study_history_devices/);
  assert.match(studyMigration, /PRIMARY KEY \(user_id, device_id\)/);
  assert.match(studyMigration, /REFERENCES auth\.users\(id\) ON DELETE CASCADE/);
  assert.match(studyMigration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(studyMigration, /REVOKE ALL PRIVILEGES[\s\S]*FROM PUBLIC, anon, authenticated/);
  assert.match(studyMigration, /GRANT SELECT, INSERT, UPDATE, DELETE[\s\S]*TO authenticated/);
  assert.equal((studyMigration.match(/USING \(user_id = auth\.uid\(\)\)/g) || []).length, 3);
  assert.equal((studyMigration.match(/WITH CHECK \(user_id = auth\.uid\(\)\)/g) || []).length, 2);
  assert.doesNotMatch(studyMigration, /public\.decks|public\.notes|public\.profiles|DROP TABLE|TRUNCATE TABLE/i);
});

test('FC-008E SQL regression checks anon denial and two-account device isolation', () => {
  assert.match(studyTests, /SET ROLE anon/);
  assert.match(studyTests, /SET ROLE authenticated/g);
  assert.match(studyTests, /A forged B ownership/);
  assert.match(studyTests, /A updated B device history/);
  assert.match(studyTests, /B history was changed by A/);
});


test('FC-009C public-deck RPC is additive, exact-slug, read-only and narrowly granted', () => {
  assert.match(publicDeckMigration, /CREATE OR REPLACE FUNCTION public\.get_public_deck\(p_slug text\)/i);
  assert.match(publicDeckMigration, /RETURNS jsonb[\s\S]*LANGUAGE sql[\s\S]*STABLE[\s\S]*SECURITY DEFINER/i);
  assert.match(publicDeckMigration, /SET search_path = pg_catalog/i);
  assert.match(publicDeckMigration, /FROM public\.decks AS d[\s\S]*d\.public_slug = p_slug[\s\S]*d\.is_public IS TRUE/i);
  assert.match(publicDeckMigration, /'name', d\.name[\s\S]*'cards', d\.cards[\s\S]*'created_at', d\.created_at/i);
  assert.match(publicDeckMigration, /REVOKE ALL ON FUNCTION public\.get_public_deck\(text\)[\s\S]*FROM PUBLIC, anon, authenticated/i);
  assert.match(publicDeckMigration, /GRANT EXECUTE ON FUNCTION public\.get_public_deck\(text\)[\s\S]*TO anon, authenticated/i);
  assert.match(workflow, /-f supabase\/migrations\/202612010001_fc009c_public_deck_rpc\.sql/);
  assert.match(workflow, /-f test\/db\/public-deck-rpc\.sql/);
  const statements = publicDeckMigration.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(statements, /\b(?:DROP|DELETE|UPDATE|INSERT|TRUNCATE|ALTER\s+TABLE|CREATE\s+POLICY|DROP\s+POLICY)\b/i);
  assert.doesNotMatch(statements, /\b(?:GRANT|REVOKE)\b[^;]*\bON\s+TABLE\b/i);
});

test('FC-009C SQL regression verifies exact slug, unpublished denial and minimal fields', () => {
  assert.match(publicDeckTests, /SET ROLE anon/);
  assert.match(publicDeckTests, /get_public_deck\('only-test'\)/);
  assert.match(publicDeckTests, /get_public_deck\('notpublic2'\) IS NOT NULL/);
  assert.match(publicDeckTests, /get_public_deck\('missing999'\) IS NOT NULL/);
  assert.match(publicDeckTests, /payload \? 'user_id'/);
  assert.match(publicDeckTests, /PUBLIC retains default EXECUTE/);
  assert.match(publicDeckTests, /SECURITY DEFINER with fixed search_path/);
});


test('FC-009E removes anonymous base-table access and keeps owner-only SELECT', () => {
  assert.ok(publicDeckHardening.includes('REVOKE ALL PRIVILEGES ON TABLE public.decks FROM PUBLIC, anon'));
  assert.ok(publicDeckHardening.includes('GRANT SELECT, INSERT, UPDATE, DELETE'));
  assert.ok(publicDeckHardening.includes('TO authenticated'));
  assert.ok(publicDeckHardening.includes('DROP POLICY IF EXISTS "read own or public"'));
  assert.ok(publicDeckHardening.includes('CREATE POLICY "read own"'));
  assert.ok(publicDeckHardening.includes('USING (user_id = auth.uid())'));
  const statements = publicDeckHardening.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(statements, /\b(?:DROP TABLE|TRUNCATE TABLE|DELETE FROM|UPDATE public\.decks|DROP FUNCTION)\b/i);
  assert.match(publicDeckTests, /Anonymous role can read the base deck table/);
  assert.match(regressions, /anon must have no direct deck-table privileges/);
  assert.match(regressions, /A must see only its own deck through the base table/);
});


test('FC-010C restricts direct timestamp helper execution and fixes search_path', () => {
  assert.ok(timestampHardening.includes('REVOKE EXECUTE ON FUNCTION public.touch_updated_at()'));
  assert.ok(timestampHardening.includes('FROM PUBLIC, anon, authenticated'));
  assert.ok(timestampHardening.includes('ALTER FUNCTION public.touch_updated_at()'));
  assert.ok(timestampHardening.includes('SET search_path TO pg_catalog'));
  assert.doesNotMatch(timestampHardening, /SECURITY DEFINER|DROP TRIGGER|DROP FUNCTION|DROP TABLE/i);
  assert.match(regressions, /timestamp function search_path is not fixed/);
  assert.match(regressions, /Existing timestamp triggers should still work/);
});


test('FC-010D proposal is review-only and limited to profile grants and signup trigger', () => {
  const migration = read('supabase/proposals/fc010d_profile_signup_least_privilege.sql');
  assert.ok(migration.includes('PROPOSAL ONLY'));
  assert.ok(migration.includes('REVOKE ALL PRIVILEGES ON TABLE public.profiles FROM PUBLIC, anon'));
  assert.ok(migration.includes('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.profiles TO authenticated'));
  assert.ok(migration.includes('REVOKE EXECUTE ON FUNCTION public.handle_new_user()'));
  assert.ok(migration.includes('ALTER FUNCTION public.handle_new_user() SET search_path TO pg_catalog'));
  assert.doesNotMatch(migration, /DROP TRIGGER|DROP FUNCTION|DROP TABLE|TRUNCATE TABLE|DELETE FROM|UPDATE public\.profiles/i);
  validateProfileProposal(migration);
});

test('FC-010D proposal safety check rejects extra data, policy and grant changes', () => {
  for (const extra of ['UPDATE public.profiles SET display_name = NULL;',
    'DROP TRIGGER on_auth_user_created ON auth.users;',
    'CREATE POLICY unsafe ON public.profiles USING (true);',
    'GRANT ALL ON public.profiles TO anon;']) {
    assert.throws(() => validateProfileProposal(profileProposal + '\n' + extra), assert.AssertionError);
  }
});

test('FC-010D synthetic fixture and regressions prove signup trigger and profile isolation', () => {
  const fixture = read('test/db/fc010d-profile-fixture.sql');
  const checks = read('test/db/fc010d-profile-security.sql');
  const workflow = read('.github/workflows/db-security.yml');
  assert.ok(fixture.includes('CREATE TABLE public.profiles'));
  assert.ok(fixture.includes('CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users'));
  assert.ok(checks.includes('Synthetic A'));
  assert.ok(checks.includes('anon retains direct profile privileges'));
  assert.ok(checks.includes('signup trigger did not create exactly two synthetic profiles'));
  assert.ok(checks.includes('A can read B profile'));
  assert.ok(checks.includes('A cannot update own profile'));
  assert.ok(workflow.includes('fc010d-profile-fixture.sql'));
  assert.ok(workflow.includes('fc010d_profile_signup_least_privilege.sql'));
  assert.ok(workflow.includes('fc010d-profile-security.sql'));
  assert.ok(fixture.includes('CREATE ROLE fc010d_auth_admin NOLOGIN NOSUPERUSER NOBYPASSRLS'));
  assert.ok(checks.includes('SET ROLE fc010d_auth_admin'));
  assert.ok(checks.includes('IS DISTINCT FROM'));
  assert.ok(checks.includes('owner DELETE unexpectedly bypassed the existing policy'));
  assert.ok(checks.includes('TRUNCATE public.profiles'));
  assert.ok(checks.includes('PERFORM public.handle_new_user()'));
  assert.ok(checks.includes('WITH CHECK allowed ownership reassignment'));
  assert.equal((checks.match(/\\echo 'PASS FC010D-/g) || []).length, 12);
  const setup = workflow.indexOf('-f test/db/fc010d-profile-fixture.sql');
  const apply = workflow.indexOf('-f supabase/proposals/fc010d_profile_signup_least_privilege.sql');
  const verify = workflow.indexOf('-f test/db/fc010d-profile-security.sql');
  assert.ok(setup >= 0 && setup < apply && apply < verify);
});



test('FC-012A agent migration uses owner-scoped RLS and a composite owner foreign key', () => {
  const migration = read('supabase/migrations/202612110001_fc012a_agent_conversations.sql');
  const checks = read('test/db/agent-security.sql');
  assert.match(migration, /CREATE TABLE public\.agent_conversations/);
  assert.match(migration, /CREATE TABLE public\.agent_messages/);
  assert.match(migration, /context_type text CHECK/);
  assert.match(migration, /agent_conversations_context_pair_check/);
  assert.match(migration, /FOREIGN KEY \(conversation_id, user_id\)[\s\S]*REFERENCES public\.agent_conversations \(id, user_id\)/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/g);
  assert.match(migration, /REVOKE ALL PRIVILEGES[\s\S]*FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /CREATE POLICY "read own agent conversations"[\s\S]*auth\.uid\(\)/);
  assert.match(migration, /CREATE POLICY "read own agent messages"[\s\S]*auth\.uid\(\)/);
  assert.doesNotMatch(migration, /service_role|DROP TABLE|TRUNCATE TABLE|public\.profiles/i);
  assert.match(workflow, /-f supabase\/migrations\/202612110001_fc012a_agent_conversations\.sql/);
  assert.match(workflow, /-f test\/db\/agent-security\.sql/);
  assert.match(checks, /A created B conversation/);
  assert.match(checks, /B saw A agent conversations or messages/);
});

test('agent API exposes fixed roles, requires bearer auth, and persists owner-bound conversations', () => {
  const api = read('api/agents.js');
  const registry = read('lib/agents.js');
  const client = read('cloud.js');
  assert.match(api, /auth\/v1\/user/);
  assert.match(api, /authorization: 'Bearer ' \+ token/);
  assert.match(api, /\/rest\/v1/);
  assert.match(api, /getAgent\(conversation\.agent_id\)/);
  assert.doesNotMatch(api, /service_role|SUPABASE_SERVICE_ROLE_KEY/);
  for (const id of ['deck_builder','personal_tutor','quiz_coach','study_planner','progress_analyst']) {
    assert.ok(registry.includes(id));
  }
  assert.match(client, /listAgentConversations/);
  assert.match(client, /sendAgentMessage/);
});


test('FC-012F handoff migration is additive and applies bounded context to existing RLS-protected conversations', () => {
  const migration = read('supabase/migrations/202612110003_fc012f_agent_handoff.sql');
  const checks = read('test/db/agent-security.sql');
  assert.match(migration, /ALTER TABLE public\.agent_conversations/);
  assert.match(migration, /ADD COLUMN handoff_context text/);
  assert.match(migration, /char_length\(handoff_context\) <= 4000/);
  assert.doesNotMatch(migration, /DROP TABLE|TRUNCATE TABLE|service_role|public\.profiles/i);
  assert.match(workflow, /-f supabase\/migrations\/202612110003_fc012f_agent_handoff\.sql/);
  assert.match(checks, /handoff_context/);
  assert.match(checks, /handoff_context_check/);
});


test('FC-012I distributed rate-limit migration uses private storage and authenticated-only atomic RPCs', () => {
  const migration = read('supabase/migrations/202612110004_fc012i_distributed_agent_limits.sql');
  const checks = read('test/db/agent-rate-limits.sql');
  const api = read('api/agents.js');
  assert.match(migration, /CREATE TABLE public\.agent_rate_limits/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL PRIVILEGES[\s\S]*FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.consume_agent_request/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.release_agent_request/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.consume_agent_request\(\) TO authenticated/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.release_agent_request\(\) TO authenticated/);
  assert.match(migration, /request_count < 30/);
  assert.match(migration, /in_flight_expires_at/);
  assert.doesNotMatch(migration, /GRANT .* TO anon|service_role/i);
  assert.match(api, /rpc\/consume_agent_request/);
  assert.match(api, /rpc\/release_agent_request/);
  assert.doesNotMatch(api, /new Map\(\)|buckets =/);
  assert.match(checks, /Thirty-first hourly request should be denied/);
  assert.match(checks, /Account B should have an independent quota/);
});


test('FC-012J cost-control migration is included in the synthetic database workflow', () => {
  const migration = read('supabase/migrations/202612110005_fc012j_agent_cost_controls.sql');
  const checks = read('test/db/agent-cost-controls.sql');
  assert.match(workflow, /202612110005_fc012j_agent_cost_controls\.sql/);
  assert.match(workflow, /agent-cost-controls\.sql/);
  assert.match(migration, /record_agent_usage/);
  assert.match(migration, /get_my_agent_usage/);
  assert.match(migration, /daily_budget_usd_micros bigint NOT NULL DEFAULT 0/);
  assert.match(migration, /monthly_budget_usd_micros bigint NOT NULL DEFAULT 0/);
  assert.match(migration, /enabled boolean NOT NULL DEFAULT true/);
  assert.match(migration, /IF v_controls\.daily_budget_usd_micros > 0/);
  assert.match(migration, /IF v_controls\.monthly_budget_usd_micros > 0/);
  assert.match(checks, /Emergency stop did not block AI requests/);
  assert.match(checks, /Account B should have an independent budget/);
});


test('FC-012K free local agent mode has no outbound Gemini provider calls or paid API key dependency', () => {
  const api = read('api/agents.js');
  const html = read('index.html');
  assert.doesNotMatch(api, /generativelanguage\.googleapis\.com|GEMINI_API_KEY|recordAgentUsage/);
  assert.match(api, /function generateLocalReply/);
  assert.match(api, /function generateDeckCards\(source/);
  assert.match(api, /paidApiCostUsd: 0/);
  assert.match(html, /Free local mode/);
  assert.match(html, /\\$0 paid AI API usage/);
});
