# 0011 Authentication with Better Auth

**Status:** Accepted (chosen by the owner at the start of Phase 1).

## Decision

Accounts use [Better Auth](https://better-auth.com) 1.7 instead of the
workbook's NextAuth:

- Email and password sign-up, email confirmation, sign-in, password reset and
  change. Passwords are hashed with scrypt.
- Server-side sessions in PostgreSQL. The web app uses an HttpOnly cookie;
  the Flutter app sends the same session token as `Authorization: Bearer`
  (the `bearer` plugin) and keeps it in the device's secure storage.
- Two-step verification with TOTP and one-time backup codes (`twoFactor`
  plugin). The mobile app relays the short-lived challenge cookie from the
  password step back with the code.
- Rate limits stored in the database, keyed by client IP:
  sign-in 5 a minute, sign-up 5 per 10 minutes, reset and verification
  emails 3 per 10 minutes, two-step codes 5 a minute.

## Why not NextAuth

Auth.js (NextAuth) is now maintained by the Better Auth team, which
recommends Better Auth for new projects. NextAuth treats email and password
as an afterthought (no built-in verification, reset or rate limiting) and has
no bearer-token sessions for a native app, so Phase 1 would have been mostly
custom security code around it.

## Rules that follow

- **Sessions are checked against the database on every request.** The
  cookie cache is off, so a session revoked from another device, by a password
  change or by a reset stops working immediately. Pages get a fast redirect
  from `proxy.ts` (cookie present or not) but always re-check on the server.
- **Registration modes.** `REGISTRATION_MODE` is `open`, `invite` or
  `closed`; production defaults to `invite`. Invitation codes are stored only
  as SHA-256 hashes and are single use, optionally bound to one email.
  Rejections use HTTP 400: Better Auth turns a 403 during user creation into
  a fake "check your email" success (to hide which emails exist), which would
  also hide the rejection from a genuine applicant.
- **No account enumeration.** Wrong password and unknown email return the
  same response; sign-up for an existing email looks like a normal sign-up;
  reset requests always report success.
- **Breached passwords are refused** using the Have I Been Pwned range API
  (only 5 hex characters of the SHA-1 hash leave the server). If the service
  is unreachable, the password is allowed and a warning is logged, so an
  outage never blocks sign-up or password changes. Better Auth's own
  `haveIBeenPwned` plugin blocks instead, which is why it is not used.
- **Client IP.** In production only Cloudflare's `cf-connecting-ip` is
  trusted; `X-Forwarded-For` can be forged and is used locally and in tests.
- **API routes outside Better Auth** (`/api/v1/*`) accept the cookie or the
  bearer token. Cookie-authenticated writes must come from the app's own
  origin, in addition to the SameSite=Lax cookie.
- **Email.** Without `RESEND_API_KEY` the dev mailer prints messages to the
  server log. Production refuses to start sending without a provider, so
  tokens never land in logs.
- **Separation from Vault.** Nothing in account authentication can unlock
  Vault data (ADR 0008).

## Costs

- scrypt hashing is CPU-heavy: Workers Paid is required once sign-in is live
  (ADR 0002).
- `better-auth` pins `effect` through Prisma's config package; see the
  override note in ADR 0001.

## Not done yet

Passkeys, social sign-in, phone OTP, app lock on mobile, and two-step setup,
password change, device list, export and deletion inside the Flutter app
(they work on the web app).
