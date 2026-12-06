# Release gate

Do not enable public submissions before:
- Confirm legal operator, data protection duties, lawful basis, rights and legal hold/deletion handling.
- Review D1 backup retention. Design deletion reconciliation outside restored snapshots; exercise it on synthetic data. This is not implemented by the starter.
- Test actual Cloudflare free tier rate limit binding, D1 quota trigger transactions, scheduled cleanup and asset routing. Verify no private responses are cached, logged or indexed.
- Separate the admin surface; require MFA and rotate compromised tokens. Consider access protection and dedicated hostname.
- Test capacity exhaustion and recovery. Reserve capacity for keeper responses and protect deletion access under saturation. Current quotas are shared.
- Run adversarial security and privacy review; check prompt injection against human workflow, auth bypass, abuse, CORS, CSP, user input display, malformed encodings, flood costs, backup restore.
- Set final domain, canonical pages and sitemap with real origin; submit static resources to search engines. No guarantees of indexing or genuine agent discovery.
- Reconcile funding plan with provider billing and payment disputes before activating donations. No automated paid upgrades.
- Verify the launch kill switch and a provider-level emergency shutdown.
