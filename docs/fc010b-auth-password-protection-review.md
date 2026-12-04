# FC-010B — Leaked-password protection review

**Status:** PARTIAL — setting and plan still require owner/dashboard confirmation; no Auth settings changed.  
**Reviewed:** 5 December 2026  
**Supabase project:** Existing Flashcards project `csdnqwricljioxrcwmwj`

## Finding

The latest Supabase Security Advisor result (4 December 2026) reports `auth_leaked_password_protection` as WARN: leaked-password protection is disabled.

Supabase Auth can check passwords against the Have I Been Pwned Pwned Passwords service and reject passwords known to have appeared in breaches. This feature is available on the Pro plan and above; it is not included in the Free plan.

## Current dashboard location

For a hosted project, review:

**Authentication → Sign In / Providers → Email**

Open the Email provider and inspect **Prevent use of leaked passwords**. The control may be unavailable or disabled on the Free plan. The project's billing plan was not exposed by the available project/database connector, so this review does not assume whether the project is Free or Pro.

Official references:
- [Supabase Password Security](https://supabase.com/docs/guides/auth/password-security)
- [Supabase Pricing](https://supabase.com/pricing)

## Impact and safeguards

- When enabled, Auth rejects new or changed passwords that match known compromised passwords.
- This is an Auth configuration change, not a SQL migration. It must not be changed without checking all consumers of this shared Supabase project.
- Existing accounts are not automatically forced through a bulk password reset solely because this feature is enabled. Supabase documents that users with passwords below strengthened requirements may receive a weak-password response during password sign-in.
- The Flashcards app's documented sign-in path uses email OTP; that does not establish that every other project consumer is passwordless.

If the project is on the Free plan, do not upgrade solely to clear this warning without explicit cost approval. Use the available baseline controls under the same Email provider instead:
- Set a minimum password length of at least 8 characters.
- Require a stronger character mix where password sign-in is used.
- Keep email verification enabled where appropriate, and continue using OTP/passwordless sign-in where supported.

These baseline controls do not replace breach-password checking, but they are available without the Pro-only leaked-password feature.

## Verification still required

A project owner must confirm:
1. The current Supabase billing plan (Free or paid).
2. Whether Email/password sign-in is enabled for this project or any other application sharing it.
3. The current Email provider values for minimum length, required characters, and leaked-password protection.

No Auth configuration was changed in this task. Do not enable the feature or change password rules until the shared-project consumers and expected user impact have been reviewed.

## Completion criteria

- Record the plan and enabled Auth providers from the dashboard.
- If Free: document the Pro-only limitation and verify the available baseline password controls; leave the leaked-password setting disabled.
- If Pro or above and password sign-in is used: obtain approval for the Auth setting change, enable it, and rerun Security Advisor to verify the warning is cleared.
- If password sign-in is not used by any consumer: document that decision and the residual advisor warning; do not change settings just to silence the warning.
