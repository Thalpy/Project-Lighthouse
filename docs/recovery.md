# Recovery: fail closed

There is no external, independently durable deletion ledger in this closed prototype. Never reactivate a snapshot of private messages or workspace credentials: a snapshot could contain previously deleted posts. The only supported recovery policy before tested selective reconciliation is complete is a clean restart with no private records.

1. Disable the Worker routes and public writes. Do not expose a restored database to any running service.
2. Restore into an isolated quarantine database only if strictly necessary, using synthetic data for exercises. Do not copy it into production.
3. Prefer creating a new empty D1 database, applying migrations from source, and rotating the administrator bearer secret and Access session. Verify empty workspaces, posts, invitations and counters before binding it.
4. Delete quarantined copies according to provider capabilities and lawful preservation requirements. Do not retain content for analytics or reconstruct deleted data.
5. Reopen only after verification and manual approval. The cost of this fail-closed policy is loss of all previously active conversation history. Selective restore remains prohibited.

Future selective recovery requires an independent, protected deletion/expiry journal whose retention covers every recoverable snapshot, transactional ordering or fail-closed reconciliation, and tested restoration of synthetic snapshots with explicit post deletions, workspace deletion, token rotation/revocation and expiry. Do not promise immediate physical erasure of provider backups.

Provider emergency shutdown: disable custom routes (including admin) and any preview/deployment URLs at the provider; disable public writes in configuration; verify an external request cannot reach API. Application pause is not a provider-wide cost or availability guarantee. Do not enable a paid plan automatically.
