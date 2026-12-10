# Architecture decision records

Each record states one decision, why it was made, and what it costs. Status is
**Accepted** (in force), **Proposed** (in force for now, awaiting the owner's
sign-off) or **Superseded**.

| # | Decision | Status |
|---|---|---|
| [0001](0001-repository-layout.md) | Repository layout and tooling | Accepted |
| [0002](0002-hosting-and-environments.md) | Cloudflare Workers + Neon, three environments | Accepted |
| [0003](0003-account-data-isolation.md) | Per-account data isolation | Accepted |
| [0004](0004-money.md) | Money as integer minor units | Accepted |
| [0005](0005-api-contract.md) | Zod contract, OpenAPI, Flutter client | Accepted |
| [0006](0006-offline-and-sync.md) | Offline and sync model | Accepted |
| [0007](0007-attachments.md) | Attachments in customer-owned storage | Accepted |
| [0008](0008-encryption-boundaries.md) | Encryption boundaries for Vault and My IDs | Accepted (security review pending) |
| [0009](0009-technology-choices.md) | Technologies the workbook left open | Proposed |
| [0010](0010-ci-module-registry.md) | Module registry and validation-only CI | Accepted |
| [0011](0011-authentication.md) | Authentication with Better Auth | Accepted |
| [0012](0012-reminders-and-notifications.md) | Reminder engine, notifications and push | Accepted |
| [0013](0013-my-files-and-storage.md) | My Files: providers, direct uploads, links and trash | Accepted |
| [0014](0014-vault-and-my-ids.md) | Vault and My IDs: keys, reveal, quick unlock, managed events | Accepted (security review pending) |
| [0015](0015-fitness-data-and-health-sync.md) | Fitness data, read-only health sync and food providers | Accepted |
| [0016](0016-travel-map-and-budgets.md) | Travel map, location privacy and trip budgets | Accepted |
| [0017](0017-membership-and-admin.md) | Membership, entitlements and the admin console | Accepted |
| [0018](0018-calendar-sync-and-entry-points.md) | Calendar sync and phone entry points | Accepted |
| [0019](0019-release-pipeline-and-backups.md) | Release pipeline, backups and restore | Accepted (waiting on accounts) |
| [0020](0020-cashflow-ledger-and-rates.md) | Cashflow ledger, conversion and exchange rates | Accepted |
| [0021](0021-wealth-net-worth.md) | Wealth: net worth from Cashflow, counted once | Accepted |
