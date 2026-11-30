# FC-009B — Public-deck privacy and column-exposure audit

**Status:** Audit complete; documentation-only findings. No production data, policies, grants, schema, settings, or deployments were changed.  
**Inspected:** 1 December 2026  
**Repository:** \`Zeddo18/Flashcards\`  
**Supabase target:** Existing project \`csdnqwricljioxrcwmwj\` (the project configured in \`supabase-config.js\`), PostgreSQL 17.11.0.003, ACTIVE_HEALTHY.

## Executive finding

The current public-deck implementation is not link-only/unlisted. The application UI retrieves a shared deck by its slug, but the database grants anonymous users table-level SELECT on \`public.decks\`, and the SELECT RLS policy permits every row with \`is_public = true\`. An anonymous Data API client can therefore request the set of all public rows (for example, by filtering \`is_public\`) without knowing a share slug. The policy also permits reading every column of each matching row.

This is a confirmed database authorization design, not a successful raw HTTP exploit demonstration. No deck rows or card contents were queried during this audit.

## Evidence inspected

### 1. Public-deck client path

In \`cloud.js\`, \`getPublicDeck(slug)\` uses the Supabase Data API:

- Reads from \`decks\`.
- Selects \`name, cards, created_at, public_slug\`.
- Filters by exact \`public_slug\` and \`is_public = true\`.
- Uses \`maybeSingle()\`.

The share page in \`index.html\` obtains the slug from the \`?d=\` query parameter, calls \`Cloud.getPublicDeck(slug)\`, and imports the returned cards as a local, private deck. The application itself does not provide a public-deck directory.

### 2. Production table metadata (catalog only)

\`public.decks\` contains:

| Column | Type | Purpose in current schema |
| --- | --- | --- |
| \`id\` | uuid | Deck identifier |
| \`user_id\` | uuid | Owner identifier |
| \`name\` | text | Deck name |
| \`color\` | text | Display color |
| \`cards\` | jsonb | Card content |
| \`is_public\` | boolean | Public visibility flag |
| \`public_slug\` | text | Share-link slug |
| \`created_at\` | timestamptz | Creation timestamp |
| \`updated_at\` | timestamptz | Last-update timestamp |

RLS is enabled and not forced. No explicit per-column ACL overrides were found; columns inherit the table-level privileges.

### 3. Actual SELECT policy

The production catalog reports this policy:

- Name: \`read own or public\`
- Command: \`SELECT\`
- Roles: \`public\` (therefore applies to \`anon\` and \`authenticated\`)
- Predicate: \`user_id = auth.uid() OR is_public = true\`

This permits an anonymous role to read any row whose \`is_public\` value is true. The condition does not require a matching \`public_slug\`.

The owner-only INSERT, UPDATE, and DELETE policies include \`user_id = auth.uid()\`; the UPDATE policy has both \`USING\` and \`WITH CHECK\`.

### 4. Effective Data API privileges

Read-only effective privilege checks on \`public.decks\` returned:

| Role | SELECT | INSERT | UPDATE | DELETE | TRUNCATE | REFERENCES | TRIGGER | MAINTAIN |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| \`anon\` | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| \`authenticated\` | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| \`service_role\` | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |

The broad grants are not all directly usable through normal PostgREST CRUD calls: RLS still blocks anonymous row writes because \`auth.uid()\` is null and \`user_id\` is non-null. However, granting TRUNCATE, REFERENCES, TRIGGER, and MAINTAIN to client roles is unnecessary and should be removed. TRUNCATE is not governed by row-level policies.

### 5. What an anonymous reader can receive

Because \`anon\` has SELECT and the public-row policy applies, a direct request against \`decks\` is not restricted to the four columns selected by the app. A caller can request all columns for every public row. This includes the stable owner UUID (\`user_id\`), \`color\`, timestamps, \`public_slug\`, and \`cards\`.

The card content is the intended shared payload. The owner UUID and unrelated metadata are not needed to display a shared deck. The current design also allows public-deck enumeration; the slug is not a gate at the database-policy layer.

The current slug generator in \`cloud.js\` uses \`Math.random()\`. New slugs should use browser cryptographic randomness. Existing links should remain valid.

## Risk assessment

- **High — public-row enumeration:** Anyone with the public project key can query all rows marked public, without knowing a slug. This is consistent with unrestricted public publishing, but inconsistent with an unlisted/share-by-link design.
- **Medium — unnecessary metadata disclosure:** Public reads include \`user_id\`, \`color\`, timestamps, and slug in addition to card content. A UUID is not an email address or password, but it is a stable internal identifier and is unnecessary for shared-deck rendering.
- **High — excess client-role grants:** \`anon\` and \`authenticated\` have TRUNCATE, REFERENCES, TRIGGER, and MAINTAIN privileges. These are beyond the browser's required CRUD operations; RLS does not protect TRUNCATE.
- **Low/medium — slug generation quality:** The current generator uses \`Math.random()\`, which is not a cryptographic random source. This is secondary to the policy that currently permits enumeration.

## Recommended privacy-preserving design

Preserve the existing \`?d=<slug>\` user experience, but make the database enforce exact-slug access:

1. Add a narrowly scoped \`public.get_public_deck(p_slug text)\` RPC that returns only \`name\`, \`cards\`, and \`created_at\` for a row where \`public_slug = p_slug\` and \`is_public IS TRUE\`. Return null/no row for unknown or unpublished slugs.
2. Implement the function as a carefully reviewed, read-only \`SECURITY DEFINER\` function with a fixed \`search_path\`, fully qualified object references, no dynamic SQL, and a minimal return shape. Revoke default PUBLIC execution and grant EXECUTE only to \`anon\` and \`authenticated\`.
3. Change the authenticated table SELECT policy to owner-only. The RPC becomes the only public sharing path.
4. Revoke all direct table privileges on \`public.decks\` from \`anon\`; keep only the authenticated owner CRUD required by the app. Remove non-CRUD client grants from \`authenticated\` as well.
5. Change \`Cloud.getPublicDeck\` to call the RPC. Keep imported shared decks local/private as they are today.
6. Replace \`Math.random()\` in new slug generation with \`crypto.getRandomValues()\`, keeping the existing slug alphabet and length so URL shape remains stable. Existing slugs continue to resolve.
7. Test with synthetic PostgreSQL accounts: anon cannot query the base table or enumerate public rows; exact known public slugs return only the three approved fields; unknown/unpublished slugs return no deck; owners retain normal deck CRUD; cross-account private rows remain inaccessible.

A SECURITY DEFINER RPC is a deliberate, narrowly controlled exception. It must remain read-only and must not accept arbitrary SQL, table names, or owner IDs. Supabase's current guidance warns that SECURITY DEFINER functions in exposed schemas are callable APIs; EXECUTE grants, fixed search_path, and function-body checks must be reviewed together.

## Safe rollout order

Do not combine the frontend switch and revocation into one unsynchronized production change:

1. Add the RPC while the existing policy/grants still work.
2. Deploy the frontend RPC client and verify existing share links.
3. Only after the new client is live, apply a separate hardening migration that removes anonymous base-table access and changes SELECT to owner-only.
4. Verify owner deck listing/editing, anonymous shared-link imports, unpublished-link denial, and cross-account isolation.

The existing production project has no recorded migration history. Any production migration must be reviewed against the actual catalog, tested in the disposable PostgreSQL 17 workflow, and have a tested rollback plan. The existing AETHR staging project is a separate project and is not a Flashcards staging database.

## Separate advisor findings — not changed by FC-009B

The Supabase Security Advisor also reported:

- \`public.touch_updated_at()\` has a mutable search path. FC-007A contains a review-only hardening proposal, not an applied production change.
- \`public.handle_new_user()\` is a SECURITY DEFINER function reported executable by \`anon\` and \`authenticated\`. It belongs to the separate signup/profile subsystem and needs its own careful trigger/RPC review.
- Leaked Password Protection is disabled in Supabase Auth and needs a separate settings review.

These findings were not modified. In particular, no signup/profile function, Auth setting, or shared profile object was changed.

## Verification limits

- Read-only inspection of the production project catalog, policies, grants, table columns, trigger metadata, migration list, and Supabase Security Advisor.
- Reviewed \`cloud.js\`, \`index.html\`, the existing FC-007A proposal, the FC-008E migration, and synthetic PostgreSQL test harness.
- No real deck rows, cards, profile rows, emails, or user records were queried.
- No raw unauthenticated REST request was issued; conclusions about anonymous access are based on effective role privileges and the live RLS policy.
- No production SQL, policy, grant, Auth setting, data, or deployment was changed.

## References

- [Supabase Securing your API](https://supabase.com/docs/guides/api/securing-your-api) — grants and RLS are separate access-control layers.
- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security) — policies restrict rows, not columns.
- [Supabase Column Level Security](https://supabase.com/docs/guides/database/postgres/column-level-security) — column privileges are available but advanced; a narrow RPC/view is the preferred public contract here.
- [Supabase Views](https://supabase.com/docs/guides/database/views) — views can expose a deliberately limited projection; security-invoker behavior must be considered.
- [Supabase Data API exposure change](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically) — existing tables retain their current grants; the actual live grants were queried rather than assumed.
