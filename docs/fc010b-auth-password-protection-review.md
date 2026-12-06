# FC-010B — Leaked-password protection and baseline Auth review

**Status:** PARTIAL — Pro-only breach-password screening is unavailable on the current plan; baseline password settings are below Supabase's recommendation. No Auth settings changed.  
**Reviewed:** 6 December 2026  
**Supabase project:** Flashcards production project `csdnqwricljioxrcwmwj`

## Finding: leaked-password protection

The owner attempted to enable **Prevent use of leaked passwords** in the hosted dashboard. Supabase returned:

> Configuring leaked password protection via HaveIBeenPwned.org is available on Pro Plans and up.

This confirms that the current plan is not eligible for the HaveIBeenPwned.org Pwned Passwords integration. The message does not identify the exact billing tier, so do not label the project Free without separately checking billing.

The latest Security Advisor result (4 December 2026) reports `auth_leaked_password_protection` as WARN. Keep this residual warning documented; do not upgrade or incur cost without explicit approval.

Official reference: [Supabase Password Security](https://supabase.com/docs/guides/auth/password-security).

## Dashboard values transcribed from the owner's screenshots

| Email Auth setting | Observed value | Interpretation |
|---|---|---|
| Enable email provider | ON | Email-based sign-up and login are enabled |
| Secure email change | ON | Email changes require confirmation at old and new addresses |
| Secure password change | OFF | Recent-login reauthentication is not required for password changes |
| Require current password when updating | OFF | Current password is not required when changing a password |
| Prevent use of leaked passwords | OFF / plan restricted | Pro plan or above required |
| Minimum password length | 6 characters | Below Supabase's recommended minimum of 8 |
| Password requirements | No option selected | No additional character-class requirement is configured |
| Enable magic links and email OTP | ON | Passwordless email sign-in options are enabled |
| Email OTP expiration | 3600 seconds | One-hour validity |
| Email OTP length | 8 digits | Eight-digit email OTP |

**Not visible in the supplied screenshots:** the separate **Confirm email** setting. Do not infer its value from the Email provider being enabled or from magic-link/OTP being enabled.

## Assessment and recommended follow-up

Supabase's current password-security documentation recommends a minimum length of at least 8 characters and describes the strongest character-mix option as requiring digits, lowercase and uppercase letters, and symbols. The observed 6-character minimum and unset complexity option do not meet that recommendation.

However, changing password rules is a shared-project Auth configuration change. Before changing them, verify whether any current users or connected clients use email/password sign-in and assess signup, password-change, and sign-in behavior. Supabase documents that strengthened requirements can cause existing passwords below the new standard to be treated as weak during password sign-in. Do not silently impose a new policy.

The project owner reports both email/password and email OTP use in the shared Supabase project. However, inspection of branch `fc010b-free-plan-confirmation` at `51fe0d67f31b525c12194a254c95084afdcb3b15` found OTP and Google client flows only: no password registration/login, reset or update calls or password form. Provider configuration and owner-reported use do not establish that this Flashcards frontend implements password authentication. Identify the actual password consumer before a project-wide policy change; do not dismiss its compatibility risk merely because this frontend uses OTP.

Recommended sequence:
1. Locate the owner-reported password-authentication consumer; the inspected Flashcards frontend implements OTP and Google, not password forms. Passwordless account creation remains delegated to the SDK/service.
2. Verify the separate Confirm email toggle in the dashboard.
3. Before changing the 6-character minimum or unset complexity option, test a proposed 8-character minimum and stronger password rule against email/password signup, existing-account sign-in, password change/reset, and OTP/magic-link flows in an isolated environment. Include accounts whose existing passwords are 6–7 characters in the compatibility test; do not assume changing the minimum retroactively changes their passwords.
4. Present the test results and proposed policy for explicit owner approval before changing production Auth settings.
5. Keep leaked-password protection disabled on the current plan. Do not upgrade without explicit cost approval.
6. Re-run Security Advisor after any separately approved Auth configuration change.

## Safety and scope

- This review is based on the screenshots supplied by the project owner.
- No Auth settings were changed.
- No database objects, grants, policies, user records, or credentials were changed.
- No plan upgrade or paid service was initiated.
- The screenshot does not show the exact billing tier.
- The screenshot does not show the Confirm email value.
- The owner reports password and passwordless use in the shared project; the inspected frontend implements OTP and Google only. See the repository-level compatibility report below.

## Completion criteria

FC-010B can be marked **COMPLETE — PLAN-LIMITED** only after:
- The Pro-only limitation and residual Security Advisor warning are documented.
- The current baseline settings are recorded (done from screenshots, except Confirm email).
- The separate Confirm email setting is verified.
- Compatibility testing is completed for both supported authentication methods.
- Any proposed baseline password-policy change is separately tested and explicitly approved, or deliberately deferred with its risk documented.

Until then, status remains **PARTIAL**.

## Repository compatibility evidence — 6 December 2026

See [FC-010B authentication compatibility](fc010b-auth-compatibility.md) for the
method inventory, isolated mock results, illustrative policy comparison and live
limitations. The new test file makes no network requests and loads no production
configuration. Characterization passes explicitly document existing defects;
they are not acceptance passes for those behaviors.

No runtime Auth fix or password-policy setting is changed in this candidate.
The user-impact stop condition gates changes to the existing handlers. Password
signup/login/reset/update and real OTP/OAuth/profile round-trips remain unverified.
Do not approve a production 8-character/complexity change from these mocks.
