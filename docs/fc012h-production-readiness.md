# FC-012K — Free local AI mode

**Decision:** Flush's five study helpers run without paid AI-provider API calls. The app must not silently fall back to a paid provider.

## Plain-language behavior

- All five agents use deterministic, built-in local rules in the authenticated serverless API.
- No prompts, notes, deck contents, progress snapshots, or chat messages are sent to Gemini or another external model provider.
- Deck Builder extracts distinct study points from the selected saved note/deck and turns them into editable question/answer drafts.
- Personal Tutor finds relevant excerpts from the attached source and returns them for guided study. It does not invent explanations.
- Quiz Coach derives a practice prompt from attached source facts or a prior handoff context.
- Study Planner uses the explicitly shared progress snapshot to prioritize due decks with local sorting rules.
- Progress Analyst summarizes only the explicitly shared totals and deck recall values.
- Responses are intentionally simpler than generative AI. When local rules cannot support an answer, the agent says so instead of fabricating an answer.

## Cost and privacy guarantees

- The application code contains no Gemini endpoint calls, no Gemini API-key dependency, and no automatic paid-provider fallback.
- Local responses report \`paidApiCostUsd: 0\`.
- AI cost-control migration defaults daily and monthly paid-API budgets to USD $0.
- A zero budget means paid-provider usage is not authorized. Local rules are not charged against that budget.
- Existing shared per-account request limits (30 requests/hour, two concurrent requests) remain as abuse protection; they do not represent provider spend.
- Existing Vercel environment entries for Gemini, if any, are unused by this code path. Do not add a Gemini key for Preview or Production.
- Supabase remains necessary for authenticated conversation storage and source ownership checks. Its own free-plan limits and possible overages are separate from AI-provider costs.

## Limitations

- Local Tutor is excerpt retrieval and study guidance, not open-ended reasoning.
- Local Quiz Coach uses source-derived prompts and answer references, not adaptive grading.
- Local Deck Builder uses sentence/definition extraction. It may produce less polished cards than a generative model and requires user review.
- Local Planner and Analyst provide deterministic summaries and sorting, not predictive analytics.
- If source text is too short or ambiguous, Deck Builder refuses to generate a draft.

## Production readiness

- Apply reviewed agent migrations through the approved Supabase workflow after verifying live migration history.
- Configure only the required Supabase Preview variables. No Gemini key is required.
- Deploy a fresh Preview when Vercel's quota resets, then test with synthetic accounts.
- Keep Production untouched until authentication, RLS, conversation persistence and source ownership have been verified.
