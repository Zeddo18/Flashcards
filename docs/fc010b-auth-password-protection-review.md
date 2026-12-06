# FC-010B — Leaked-password protection review

**Status:** PARTIAL — Pro-only feature confirmed unavailable on the current project plan; no Auth settings changed.  
**Reviewed:** 6 December 2026  
**Supabase project:** Existing Flashcards project `csdnqwricljioxrcwmwj`

## Finding

The latest Supabase Security Advisor result (4 December 2026) reports `auth_leaked_password_protection` as WARN: leaked-password protection is disabled.

Supabase Auth can check passwords against the Have I Been Pwned Pwned Passwords service and reject passwords known to have appeared in breaches. This feature is available on the Pro plan and above; it is not included in the Free plan.

## Current dashboard location

For a hosted project, review:

**Authentication → Sign In / Providers → Email**

Open the Email provider and inspect **Prevent use of leaked passwords**. The project owner attempted to enable the setting and the dashboard returned: “Configuring leaked password protection via HaveIBeenPwned.org is available on Pro Plans and up.” This confirms the current project plan is not eligible for this feature. The screenshot does not distinguish Free from another below-Pro tier, so record the exact tier only if the billing page is separately checked.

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

A project owner has confirmed the dashboard plan restriction by attempting to enable the setting. Remaining checks:
1. Whether Email/password sign-in is enabled for any consumer of this project.
2. The current Email provider values for minimum length, required characters, and email verification.
3. The exact billing tier, if needed for cost/accounting records; do not infer Free solely from the error.

No Auth configuration was changed in this task. Do not enable the feature or change password rules until the shared-project consumers and expected user impact have been reviewed.

## Completion criteria

- Record the dashboard's Pro-or-above restriction; the setting remains disabled on the current plan.
- Verify available baseline password controls and enabled Auth providers; leave the leaked-password setting disabled unless the plan changes and an explicit approval is given.
- If Pro or above and password sign-in is used: obtain approval for the Auth setting change, enable it, and rerun Security Advisor to verify the warning is cleared.
- If password sign-in is not used by any consumer: document that decision and the residual advisor warning; do not change settings just to silence the warning.


## Follow-up after owner dashboard attempt (6 December 2026)

The owner attempted to enable **Prevent use of leaked passwords** in the hosted dashboard. Supabase returned:

> Configuring leaked password protection via HaveIBeenPwned.org is available on Pro Plans and up.

This confirms that the current project's plan does not include this feature. The message alone does not identify the exact billing tier, so this document does not label the project Free without a separate billing-page check.

### Baseline settings inspection still open

The available Supabase project connector exposes database/catalog operations but not the hosted Auth provider configuration values. Therefore, the current minimum password length, required-character rule, and email-confirmation toggle cannot be independently read from the API available for this audit.

Please inspect **Authentication → Sign In / Providers → Email** in the dashboard and record these exact displayed values:

- Minimum password length.
- Required password characters / strength.
- Confirm email (email verification).
- Email provider enabled/disabled.

Do not change any values during this inspection. A screenshot of this section is sufficient; redact project identifiers or user information if visible.

### Decision

- Keep leaked-password protection disabled on the current plan.
- Do not upgrade or alter Auth settings as part of this task.
- Do not claim baseline controls are configured until the dashboard values are visible and recorded.
- Once the values are confirmed, close FC-010B as **COMPLETE — PLAN-LIMITED** if the baseline controls are acceptable, while retaining the documented residual Security Advisor warning.
