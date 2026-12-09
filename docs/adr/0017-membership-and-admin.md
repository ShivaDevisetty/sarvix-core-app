# 0017 Membership, entitlements and the admin console

**Status:** Accepted (Phase 7)

## Context

The spec asks for plans, feature entitlements, trials and complimentary
memberships, a membership preview before sign-up, and an admin console. It also
says checkout stays disabled until pricing is approved.

## Decision

### Data

- `Plan`: key, name, description, shown or hidden, order, display-only prices,
  and `entitlements` as JSON: `{ features: { key: bool }, limits: { key: number | null } }`.
  The Zod schema allows only the keys listed in `web/src/contract/membership.ts`.
- `UserMembership`: plan, source (free, trial, complimentary, paid), start and
  end, who granted it and a note. No row means Free.
- `MembershipEvent`: chosen, granted, revoked, expired.
- `AppConfig` (one row): registration policy, `checkoutEnabled`, announcement.
- `Promotion`: display only.
- `AdminAuditLog`: every admin action, kept when the admin's account goes.
- `User.role` (user or admin) and `User.disabledAt`.

### Entitlements fail closed

- A feature is included only when the plan says `true` for a key in
  `FEATURES`. Unknown keys, missing keys and plans that don't parse include
  nothing.
- **Free includes everything built so far**, so nothing regresses. Premium
  exists as a preview with the same features until pricing is approved.
- `authedRoute` runs `accessGate` before every signed-in API handler:
  - a turned-off account gets `403 account_disabled`;
  - adding or changing data in a module needs its feature
    (`403 feature_unavailable`); limits are checked on create
    (`403 limit_reached`).
- **Losing a feature never hides data.** Reading, exporting and deleting keep
  working; only adding and changing are refused.
- A trial or complimentary membership that reaches its end date returns to
  Free the next time it is read, records an event and notifies the person.

### Nothing is charged

- `checkoutEnabled` can only be turned on while the server has
  `BILLING_ENABLED=1`, so a stray admin toggle can't start charging.
- Choosing a paid plan returns `409 checkout_unavailable`. There is no payment
  provider in this phase; billing history is an empty state.

### Customer screens

- **Plan preview before sign-up** (`/auth/plans`): Free and Premium compared,
  "Continue with Free" or "Skip". The choice is kept in the browser through
  sign-up and sent once the account exists. It is shown once; "Compare plans"
  on the sign-up page brings it back.
- **Settings › Membership** (web and app): plan, features, limits and usage,
  end date, "Paid plans are coming soon", empty billing history.

### Admin console (`/admin`, web only)

- Admins only: `User.role = admin`, or an address in `ADMIN_EMAILS` (promoted
  on first visit, audited). Anyone else gets a 404 so the console isn't
  revealed.
- Admins must have two-step verification turned on (`403 admin_2fa_required`).
- Pages: dashboard (counts only), accounts (email, joined, plan, status;
  grant trial or complimentary, return to Free, sign out everywhere, turn
  sign-in off or on), plans and entitlements editor, registration policy,
  checkout switch, announcement, promotions, audit log.
- **No customer data.** No admin route reads notes, tasks, events, files,
  Vault, IDs, Fitness, Travel or Journey. `admin.test.ts` reads every admin
  route and the admin server module and fails if any of them touches a module
  model or imports a module's server code.
- Turning an account off deletes its sessions, refuses its API calls, and
  blocks new sign-ins (a Better Auth session hook).
- The admin console's registration choice wins over `REGISTRATION_MODE`.

## Consequences

- Pricing, a billing provider and paid features are separate, later decisions.
- Entitlement checks run one extra query per signed-in API request (plans are
  cached for 30 seconds).
- The admin console is web only.
