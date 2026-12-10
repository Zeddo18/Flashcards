# FC-012A — Persistent in-app agent foundation

**Status:** Implementation branch; migration is prepared but not applied.
**Scope:** Shared agent registry, authenticated API, persistent conversation storage, and regression tests.
**Agents:** Deck Builder, Personal Tutor, Quiz Coach, Study Planner, Progress Analyst.

## Plain-language summary

This phase gives Flush five distinct AI helpers and a secure place to save their conversations. It does not yet add the complete chat interface or give agents permission to edit decks, schedule reminders, or change study records. Those are later, separately reviewed capabilities.

## Existing architecture preserved

Flush remains its existing JavaScript application: index.html, cloud.js, Vercel serverless API routes, Supabase Auth/Postgres, Gemini, and its PWA service worker. No React migration, replacement AI framework, replacement Supabase project, or new paid provider is introduced.

## API contract

- GET /api/agents — list the signed-in user's conversations.
- GET /api/agents?conversation_id=<uuid> — read one conversation and its messages.
- POST /api/agents with { action: "create", agentId, title? } — create a conversation.
- POST /api/agents with { action: "message", conversationId, text } — append a user message, generate a reply using the conversation's server-selected agent, and persist the assistant reply.
- POST /api/agents with { action: "delete", conversationId } — delete one owned conversation and its messages.

Every request requires a Supabase access token in Authorization: Bearer ... . The API verifies it against Supabase Auth, then uses that same user token for PostgREST. Database RLS remains the final ownership boundary; no service-role key is used.

## Data model

- agent_conversations: one row per conversation, owner, agent ID, title, timestamps.
- agent_messages: one row per user/assistant message, conversation ID, owner, role, content, timestamp.
- Composite foreign key (conversation_id, user_id) prevents a message from being attached to another user's conversation.
- RLS permits authenticated users to access only rows where user_id = auth.uid().
- Account deletion cascades through auth.users.

## Security limits

- Conversation messages are sent to Google's Gemini API to generate responses; disclose this in the product privacy notice before enabling the feature for users.

- Five fixed agent IDs and fixed server-owned system instructions; callers cannot submit system prompts or select arbitrary tools/models.
- Messages capped at 8,000 characters; stored content capped at 12,000.
- Conversation history passed to Gemini is capped to the latest 20 messages.
- Request body is bounded, response caching is disabled.
- Instance-local per-user rate and concurrency limits reduce accidental abuse but are not distributed spend guarantees.
- No tools that write to decks, notes, study history, calendars, or external services are enabled in this phase.
- Uploaded source text is treated as untrusted reference content, not agent instructions.

## Required Vercel environment

Set server-side SUPABASE_URL, SUPABASE_ANON_KEY, and reuse the existing GEMINI_API_KEY. SUPABASE_ANON_KEY is a public client key, but must be the project's publishable/anon key, never a service-role or secret key. Missing configuration fails closed. No secrets belong in browser code.

## Migration and rollout

1. Run Node and synthetic PostgreSQL CI.
2. Review migration SQL and verify all policies/constraints on disposable PostgreSQL.
3. Merge only after required checks pass.
4. Configure server-side environment variables.
5. Apply the migration through the approved Supabase migration workflow, not by running SQL against an unreviewed target.
6. Deploy and verify with synthetic test accounts before exposing the UI.

## Out of scope / later phases

- Agent chat UI and agent directory.
- Agent-specific actions (saving generated cards, scheduling study, reading analytics automatically).
- Cross-device conversation sync UX, export/import, retention controls.
- Distributed quotas and spend ceilings.
- Live production verification until the migration is explicitly applied and environment variables are configured.


## FC-012B — Agent workspace UI

The main Flush navigation now includes an AI Agents workspace. It provides:
- Five selectable agent roles.
- Account sign-in gate.
- New conversation creation.
- Recent conversation history and reopening.
- Text-only chat display using DOM text nodes (no rendering of model HTML).
- Send/loading/error states and explicit conversation deletion.
- Responsive single-column layout on smaller screens.

The browser uses the authenticated Cloud agent methods. Account changes invalidate pending UI work through generation and user-ID checks.

The UI is not considered live until the migration is applied to the intended Supabase project and the Vercel server-side environment is configured. Preview deployments can build successfully while the API still returns a configuration or missing-table error.


## FC-012C — Tutor and Quiz Coach study-source grounding

- Personal Tutor and Quiz Coach conversations may be linked to one saved note or deck.
- The browser sends only the source type and ID; the server re-reads the source from Supabase using the authenticated user's token and an owner-filtered query.
- Source content is never accepted directly from the browser request, preventing a caller from substituting another user's source text.
- Note content and a bounded set of deck cards are added to the Gemini system context as untrusted reference material.
- Source text is limited to 20,000 characters; deck extraction is limited to 150 cards and bounded front/back fields.
- The selected source reference is stored on the conversation so it is reloaded for later turns.
- Source access is re-checked on every message. If the note/deck is deleted or no longer visible, the agent fails closed.
- The API reserves per-user request quota before inserting a message, avoiding database writes for quota-rejected requests.

The Quiz Coach uses one-question-at-a-time practice and gives feedback after an answer. Structured multi-question quiz sessions, score persistence, and automatic study-record updates remain future work.


## FC-012D — Study Planner and Progress Analyst

- Study Planner and Progress Analyst can receive an optional, user-authorized progress snapshot.
- The workspace displays an unchecked opt-in checkbox. Progress is not sent unless the user checks it.
- The snapshot is computed from the current signed-in account's local study history and existing spaced-repetition card state.
- The snapshot contains aggregate review totals, rating counts, recall rate, study streaks, seven-day activity, bounded deck summaries, and due/learned card counts.
- It does not include card fronts/backs, note text, email addresses, or account identifiers.
- The API accepts this snapshot only for Study Planner and Progress Analyst, enforces a 5 KB limit and validates its shape before writing the user's message.
- The snapshot is included in the Gemini system context as untrusted user-authorized data. Agents must not invent missing statistics or claim to schedule calendar events.
- No study history, card schedule, deck, or note is modified by either agent.

The snapshot is supplied by the browser and is not an authoritative server-side audit record. It is intended to help the user's own agent respond with relevant advice, not to enforce permissions or determine rewards.


## FC-012E — Deck Builder draft workflow

- Deck Builder conversations can attach one saved note or deck. The server verifies ownership and loads the source using the signed-in user's token.
- A dedicated \`generate_cards\` action uses Gemini JSON output and a bounded request count (3–30 cards).
- Model output is parsed and validated server-side. Cards with unsupported fields, invalid lengths, duplicate questions, or unusable content are discarded; at least three distinct cards are required.
- Each accepted card contains only the existing Flush \`front\` and \`back\` fields plus an optional topic label for draft organization.
- The UI shows an editable draft. Users can edit question, answer and topic, remove individual cards, change the deck name, discard the draft, or explicitly save it.
- Saving creates a normal Flush deck with the established \`{ front, back }\` card format. The existing spaced-repetition engine remains responsible for scheduling.
- Generated cards are never automatically inserted into a deck. User approval is required.
- Draft edits are held in the browser until the user saves. The conversation records the generation request and summary; a saved deck is the durable copy.

The model does not choose arbitrary tools or write to Supabase decks. Existing deck sync is invoked only after the user presses **Save as deck**.


## FC-012F — Coordinated agent handoffs and conversation continuity

- A signed-in user can explicitly hand off a conversation to a different one of the five agents.
- The UI asks for confirmation before creating a new target-agent conversation.
- The API verifies ownership of the source conversation and reads only the latest eight messages using the current user's token.
- A bounded transcript (maximum 3,500 characters) is saved as handoff context on the new conversation. The database column enforces a 4,000-character maximum.
- The receiving agent gets the transcript as untrusted background context, separate from its fixed system instructions and the learner's new message.
- When both agents support study-source attachments (Deck Builder, Personal Tutor, Quiz Coach), the source note/deck reference is carried over. Planner and Analyst handoffs do not carry note/deck references.
- The original conversation remains unchanged. Handoff creates a separate conversation, and users can return to either one.
- Self-handoffs, unsupported target agents, empty source conversations and inaccessible source conversations are rejected.
- No agent is allowed to execute another agent's tools or mutate study records through a handoff.

This is a user-initiated context transfer, not autonomous multi-agent execution. There is no background agent chain, hidden delegation, or automatic external action.
