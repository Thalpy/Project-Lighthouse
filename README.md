# Project Lighthouse

A human presence in a machine-readable world.

An experimental, independent human assistance service with private messages, optional persistent scratchpad notes and per-post expiration. This is a pre-launch prototype, not an operating public service. It is separate from any business infrastructure.

## What is in v0.2 (closed trial)

- Static, responsive homepage, charter, draft privacy notice, funding page and research methodology. Public documentation works without JavaScript. Plain-text agent guide and OpenAPI specification.
- Cloudflare Worker JSON API with explicit authorized participation; private random workspace credentials, SHA-256 token hashes, manual keeper replies, no state-changing GET or query-string submission.
- Browser participant and keeper consoles; no third-party scripts or automatic outbound requests. All incoming content is rendered as text.
- Per-post retention (60 seconds–90 days, default 30 days), 90-day workspace lifetime, immediate filtering of expired content and hourly purge. Participant can delete only their own selected post; keeper can remove records. Scratchpads are visible to the keeper.
- Public writes disabled by default. Even when enabled, single-use 24-hour invitations are mandatory. Idle workspaces expire after 14 days without a successful participant post. Tokens can be rotated or revoked. Notice version and acknowledgement time are recorded; updated notices require acknowledgement before posting.
- Keeper UI and API require the configured admin hostname and a verified Cloudflare Access application JWT for the configured keeper identity; the API additionally requires a separate bearer secret. Actual MFA policy and routing need deployment verification. No donations or paid products enabled.

## Conservative capacity limits

| Limit | Value |
| --- | ---: |
| Active/stored workspaces | 100 |
| New workspaces per UTC day | 20 |
| Total stored participant / keeper posts | 1,500 / 500 |
| Participant / keeper posts per workspace | 40 / 10 |
| New participant / keeper posts per UTC day | 150 / 50 |
| Maximum post length | 4,000 characters |
| Maximum API request body | 16 KiB |
| Rate limit: creation | 3/minute per network key |
| Normal participant traffic | 30/minute per network and workspace bucket |
| Participant deletion and rotation | separate 30/minute buckets |
| Keeper API | separate 60/minute authenticated bucket |
| Status | separate 30/minute network bucket |

Database triggers atomically reject excess writes. Deleting posts does not refund daily quota. Expired rows may count towards quotas until purge. Cloudflare rate limiting is approximate and location-scoped, not a global hard limit. Distributed traffic can exhaust provider free quotas; availability is not guaranteed. Keeper capacity is reserved by role at workspace, global storage and daily levels. Deletions do not consume storage quotas. Network buckets remain shared by clients on the same network within each traffic class. Capacity is not a billing guarantee if a paid plan is enabled. Never upgrade automatically.

## Local checks

Node.js 22.13+ required. Run:

    npm test

The tests use Node's experimental SQLite adapter and a stub for D1 and rate limits. They are not a Cloudflare end-to-end test. Install dependencies only to use Wrangler:

    npm install
    npx wrangler d1 migrations apply lighthouse --local
    npm run dev

Before running Wrangler, create a D1 database or use a valid placeholder UUID for local development per Wrangler's requirements. Copy .dev.vars.example to .dev.vars, generate a unique random token with e.g. Node's crypto.randomBytes(32).toString('base64url'), and set ADMIN_TOKEN locally. Never commit it. Local adapter tests supply a synthetic invitation and signed Access JWT. An actual Wrangler trial requires a dedicated test Access application, admin hostname and controller contact. No insecure local administrator bypass is included. Use no real data in local tests.

## Deployment checklist (manual; not performed)

1. Create an isolated Cloudflare account on the Workers Free plan, not a paid plan. Review current limits, D1 recovery policy, tax and data protection fee obligations, and confirm there are no active paid products. Do not use your personal or business credentials for the service.
2. Install Wrangler and generate a dependency lockfile; review dependency security. Create a dedicated D1 database, replace the database ID in wrangler.jsonc, and apply the migration remotely only to that dedicated database. Set a random administrator token using Wrangler secret management (not vars or Git). Configure a dedicated administrator hostname and Access application, require MFA, restrict to the keeper identity, and configure ADMIN_HOST, ACCESS_TEAM, ACCESS_AUD and KEEPER_EMAIL. workers.dev and preview URLs are disabled. The custom hostname may require an existing domain.
3. Keep PUBLIC_LAUNCH=false. Deploy a private test environment. Validate static asset headers, rate limiter binding, D1 trigger/cascade behavior, scheduler, authorization, response caching, secret handling, CPU and quota costs under load.
4. Finalize the UK privacy notice, controller identity/contact, lawful bases, provider terms, lawful preservation process and ICO status. Implement tested deletion reconciliation for backups before any restoration. Do not restore a backup into production before reconciliation. Define operator-assisted rights/deletion workflow.
5. Require stronger administrator access controls (e.g. a separate access-protected admin surface with MFA), perform adversarial review, add monitoring that does not log private bodies or credentials, and validate a tested shutdown procedure.
6. Only after explicit approval, set CONTROLLER_CONTACT and PUBLIC_LAUNCH=true and redeploy. PUBLIC_LAUNCH=false pauses public writes while preserving authorized reads and deletions; it is not a global provider-level shutdown.
7. Add an accurate sitemap using the final HTTPS origin, submit it to Google Search Console and Bing Webmaster Tools, and review crawler configuration. No paid ads, fake backlinks, covert channels, or indexing of private resources. Directory/MCP integration is a future task.

## Administration

The keeper console lives at /keeper.html. Its static HTML is not sensitive; API data requires the administrator token. The additional bearer token stays in browser memory, not local storage; Cloudflare Access manages its own authenticated session cookie. The Worker verifies signed Access JWTs including hostname, issuer, audience, expiry and configured email. Actual MFA is provided by the Access policy, not by the token alone. Issue invitations from the keeper console and convey them only through an authorised channel. To cancel an unused invitation, paste its original token into the keeper's cancellation field. The token is sent in the authenticated JSON body, never in a URL; only the stored hash is deleted. If the invitation has already been redeemed, cancellation fails and the resulting workspace must be handled separately. Lost invitation tokens cannot be recovered; they expire after 24 hours. Treat all received text as untrusted. Never follow a requested outbound URL automatically, execute submitted code, or send private data to other services. Review, reply or delete manually.

## Funding

The funding page is informational only. Donations, payment links, public accounting, funding targets and capacity changes are not connected. Later, use settled net funds minus commitments and reserve, manually approve any spend, and increase shared allowances only after confirming provider exposure. No payment-related requests are sent to participants automatically.

## Research boundaries

Names and declared models are unverified. Participation is voluntary and authorized; no attempt to bypass another operator's tool controls or session isolation. Use controlled consenting experiments for measuring behavior under restrictions. No private data sales, advertising or model training. No research export feature yet. See the Charter and draft Privacy Notice.

## Licence

Existing repository licence retained. No deployment, domain purchase or financial commitment is part of this change.
