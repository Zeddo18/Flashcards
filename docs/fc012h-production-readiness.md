# FC-012H — Production readiness and controlled rollout

**Status:** Preflight completed; production activation is blocked pending explicit operator approval and configuration.

## Plain-language status

The AI agent code and synthetic CI are ready for a controlled staging test. The production feature is not yet enabled. No production environment variables, Supabase schema, Auth settings, or live data were changed during this phase.

## Verified project mapping

- Flush's checked-in supabase-config.js points to Supabase project ref csdnqwricljioxrcwmwj.
- That project reports ACTIVE_HEALTHY and PostgreSQL 17.11.0.003 in ap-southeast-2.
- The public app domain flushcard.vercel.app belongs to Vercel project flashcard.
- The Vercel project has a production GEMINI_API_KEY entry. The inventory does not show SUPABASE_URL or SUPABASE_ANON_KEY for that project, and the selected preview branch has no environment variables configured.
- Environment values were not decrypted or printed.

## Required server-side environment

For the agent API, configure these on the Vercel project that serves flushcard.vercel.app:

| Variable | Required targets | Value source |
|---|---|---|
| SUPABASE_URL | Preview and Production | Existing public Supabase project URL from supabase-config.js |
| SUPABASE_ANON_KEY | Preview and Production | Existing public anon/publishable key from supabase-config.js |
| GEMINI_API_KEY | Preview and Production | Existing Gemini secret, stored as Sensitive |

The Supabase URL and anon/publishable key are project identifiers/public client credentials; the Gemini API key is a secret. Never use a Supabase service-role or secret key for this API. Never put the Gemini key in browser code.

Do not copy production Gemini credentials into Preview by default. Use a separately scoped/test key for Preview where possible, with an appropriate budget and quotas.

## Runtime configuration

The agent endpoint can wait up to 25 seconds for Gemini. vercel.json now sets api/agents.js to a 60-second maximum function duration, consistent with the existing notes endpoint configuration. Verify that the Vercel plan permits this duration before relying on it.

## Database migrations

The following new migrations are included in the PR and passed disposable PostgreSQL CI:

1. 202612110001_fc012a_agent_conversations.sql — conversations, messages, RLS, owner-bound foreign key.
2. 202612110003_fc012f_agent_handoff.sql — bounded handoff context.

The Supabase project is reachable and reports healthy, but the connected database tooling returned a PostgreSQL password-authentication error when attempting read-only migration inventory and SQL checks. Therefore, the live migration status is UNVERIFIED. Do not assume either migration is applied or absent.

Before any production push:
1. Restore authorized read-only database inspection.
2. Run supabase migration list --remote and reconcile migration history with the repository.
3. Confirm the live project ref is csdnqwricljioxrcwmwj.
4. Back up/confirm point-in-time recovery according to the project's plan.
5. Review both migration files and apply through the approved migration workflow only.
6. Verify tables, grants, RLS policies, foreign keys, and Data API exposure after application.

Supabase now defaults new public tables to not being exposed to the Data API on newer projects. The migration explicitly grants only the needed authenticated privileges and enables RLS; verify that the project's Data API settings and grants allow the intended authenticated access. Do not broaden grants to anon.

## Privacy and AI disclosure

Before enabling the feature for real users, publish an AI-specific privacy notice that clearly states:
- Agent conversation messages are sent to Google's Gemini API for response generation.
- When a user attaches a note or deck, its bounded content is also sent to Gemini.
- Study Planner and Progress Analyst send aggregate study statistics only when the user checks the opt-in control.
- Users should not submit passwords, secrets, or sensitive personal data.
- Explain retention/deletion handling for the app's stored conversation history and applicable third-party processing.

The current workspace has a short Gemini notice, but a complete privacy notice and retention explanation still require product/legal review.

## Operational blockers before release

- Configure server-side environment variables on the correct Vercel project.
- Use a separate, budget-limited Gemini key for Preview where possible.
- Verify live Supabase migration state after resolving database tool authentication.
- Replace instance-local in-memory request quotas with a shared/distributed limit before relying on them for production spend protection or abuse control.
- Test sign-in, conversation persistence, note/deck source authorization, and two-account isolation against the intended Supabase project using synthetic accounts.
- Confirm function duration support and test a slow Gemini response.
- Complete product privacy review and an independent security review.

## Changes made in this phase

- Added a 60-second Vercel function duration for api/agents.js.
- Added a regression test that keeps this timeout setting from being accidentally removed.
- Added this production-readiness runbook.

## Explicitly not done

- No Supabase migrations applied to the live project.
- No Vercel environment variables created, edited, decrypted, or deleted.
- No Auth settings changed.
- No live user records read or modified.
- No production deployment or alias changed.


## FC-012I — Shared AI request limits

- Replaced per-Vercel-instance in-memory counters with atomic Supabase reservation RPCs.
- Each authenticated account is limited to 30 AI generations per rolling one-hour window and two concurrent AI requests.
- Both normal agent replies and Deck Builder generation reserve quota before any user-message write or Gemini call.
- The rate-limit table has RLS enabled and no direct table privileges for public, anon, or authenticated roles.
- Authenticated users can invoke only the two fixed RPCs. The RPC derives the account from auth.uid(); callers cannot supply another user ID or choose a higher quota.
- The hourly counter is atomic across Vercel instances. In-flight reservations expire after two minutes if a function crashes before releasing; successful requests release their slot in a finally block.
- If the limiter RPC is unavailable or returns malformed data, the API fails closed with 503 rather than bypassing the budget control.
- A denied request returns 429 and Retry-After before writing a message or calling Gemini.
- Synthetic PostgreSQL tests verify the hourly ceiling, concurrency ceiling, slot release, account separation, and RPC permissions.
- This is an account-level request quota, not a dollar-denominated spend cap. Provider-side budgets and alerts are still required.
- The migration is additive and has not been applied to the live Supabase project.


## FC-012J — AI usage accounting and cost controls

- The agent API now uses the pinned \`gemini-2.5-flash-lite\` model ID so pricing is explicit rather than relying on a moving \`latest\` alias.
- Successful chat and Deck Builder generations record Gemini's returned prompt, candidate/output and total token counts.
- Usage events are append-only, account-scoped, and contain no message text, prompts, notes, deck content, email addresses or account identifiers beyond the owning user UUID.
- The current Standard paid-tier estimate uses Google-published rates of USD $0.10 per million input tokens and USD $0.40 per million output tokens. Actual invoice cost can differ by tier, free quota, caching, model updates and provider billing.
- Default per-account budget: USD $1.00 per UTC day and USD $10.00 per UTC calendar month. These values are stored in the private controls row and enforced by the shared reservation RPC before any Gemini call. Operator can adjust both values using the Supabase SQL editor.
- Each signed-in user can see only their own daily/monthly token and estimated-cost summary through an authenticated RPC and the AI Agents workspace.
- Global emergency stop: operator sets \`agent_ai_controls.enabled = false\` in the Supabase SQL editor. The reservation RPC then rejects new AI requests; no browser user can change this control.
- Budget checks occur at request reservation. Up to two already-in-flight requests can complete after a budget threshold is crossed; the concurrency limit bounds this overshoot.
- This tracks estimated Gemini token charges for the pinned text model. It is not a replacement for Google Cloud billing exports, provider budget alerts, or invoice reconciliation.
- The cost-control migration has been tested only in disposable PostgreSQL and has not been applied to the live project.

### Operator controls (after migration approval and application)

Emergency stop:
\`\`\`sql
UPDATE public.agent_ai_controls SET enabled = false WHERE singleton = true;
\`\`\`

Re-enable after investigation:
\`\`\`sql
UPDATE public.agent_ai_controls SET enabled = true WHERE singleton = true;
\`\`\`

Adjust default per-account budgets (values are USD micro-units; 1,000,000 = USD $1):
\`\`\`sql
UPDATE public.agent_ai_controls
SET daily_budget_usd_micros = 1000000,
    monthly_budget_usd_micros = 10000000,
    updated_at = now()
WHERE singleton = true;
\`\`\`


## FC-012J — AI cost accounting and controls

- The agent API is pinned to \`gemini-2.5-flash-lite\`; it no longer uses the moving \`latest\` model alias.
- Successful chat and Deck Builder generations record Gemini's returned prompt, candidate/output, and total token counts.
- Usage events are append-only and account-scoped. They contain no message text, prompts, notes, deck content, or email addresses.
- Estimated Standard paid-tier pricing is USD $0.10 per million input tokens and USD $0.40 per million output tokens, based on Google's published Gemini 2.5 Flash-Lite pricing. This is an estimate; free-tier eligibility, discounts, billing tier, caching and provider invoice adjustments can change actual charges.
- Default per-account budget is USD $1.00 per UTC day and USD $10.00 per UTC calendar month. The shared reservation RPC checks the account's recorded usage before permitting another Gemini call.
- Each signed-in user can see only their own token totals, estimated costs and budget through the AI Agents workspace.
- Global emergency stop is controlled by the database operator: set \`agent_ai_controls.enabled = false\` in Supabase SQL editor. Authenticated app users cannot change the switch.
- The budget check occurs before reservation; up to two already-in-flight requests can finish after a threshold is crossed.
- This ledger tracks the pinned text model's estimated token cost. It is not a replacement for Google Cloud billing exports, provider-side alerts or invoice reconciliation.

Operator emergency stop:
\`\`\`sql
UPDATE public.agent_ai_controls SET enabled = false WHERE singleton = true;
\`\`\`

Re-enable after investigating:
\`\`\`sql
UPDATE public.agent_ai_controls SET enabled = true WHERE singleton = true;
\`\`\`

Change default per-account budgets (USD micro-units; 1,000,000 = USD $1):
\`\`\`sql
UPDATE public.agent_ai_controls
SET daily_budget_usd_micros = 1000000,
    monthly_budget_usd_micros = 10000000,
    updated_at = now()
WHERE singleton = true;
\`\`\`

Administrative daily cost overview (run only in the trusted Supabase SQL editor):
\`\`\`sql
SELECT date_trunc('day', created_at) AS day_utc,
       count(*) AS generations,
       sum(input_tokens) AS input_tokens,
       sum(output_tokens) AS output_tokens,
       sum(cost_usd_micros) / 1000000.0 AS estimated_usd
FROM public.agent_usage_events
GROUP BY 1
ORDER BY 1 DESC;
\`\`\`

The cost-control migration is additive and tested only in disposable PostgreSQL. It has not been applied to the live project.
