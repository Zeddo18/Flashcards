# FC-010B — Leaked-password protection review

**Status:** Setting review partially complete; no Auth settings changed.  
**Inspected:** 1 December 2026  
**Supabase project:** Existing Flashcards project \`csdnqwricljioxrcwmwj\`

## Finding

Supabase Security Advisor reports \`auth_leaked_password_protection\` as WARN: leaked-password protection is disabled for this project.

Supabase's current Password Security documentation says the feature checks new passwords against the HaveIBeenPwned Pwned Passwords service and rejects known-compromised passwords. Supabase documents this feature as available on the Pro plan and above.

## Expected user impact

- New password signups and password changes may be rejected if the proposed password appears in the compromised-password dataset.
- Existing accounts are not automatically forced to reset passwords merely because the setting is enabled.
- Passwordless email OTP sign-in used by this app is not itself a password flow, so the direct impact depends on whether password authentication is also enabled for this project or its other consumers.

## Verification gap

The available Supabase connector exposes project, database, migration, SQL, and advisor operations, but not a read-only Auth configuration endpoint. The Security Advisor result is evidence that the setting is disabled; the exact Auth dashboard value, plan eligibility, and enabled password providers were not independently read from the Auth configuration.

## Recommendation

Review the setting and project plan in Supabase Dashboard → Authentication → Settings before enabling it. If the project is eligible and password sign-in is used, enable leaked-password protection after reviewing the expected signup/password-change behavior with all consumers. Do not change Auth configuration as part of this task.

## References

- [Supabase Password Security](https://supabase.com/docs/guides/auth/password-security) — password-strength controls and leaked-password protection availability.
