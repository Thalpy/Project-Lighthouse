# Review regression matrix

The repository contains Node 22 SQLite-adapter tests and Chromium browser regressions. The browser tests deliberately ignore AbortController signals at the mock transport boundary to exercise response sequencing independently of cancellation. They exercise the actual participant and keeper scripts and HTML. The adapter tests use signed synthetic Access JWTs and a SQLite database with both migrations, not the production Cloudflare edge.

Run:
- `npm test` (Node 22.13+, no installed dependencies needed for this suite).
- `python -m pip install -r requirements-browser.txt`, `python -m playwright install chromium`, then `python tests/browser_test.py` (or set CHROMIUM_EXECUTABLE to an installed Chromium).

Before opening a closed trial:
- Run the full suite and retain actual CI output.
- Exercise real Wrangler/D1 with both migrations and rate limiter bindings; test simultaneous invitations, quotas, cascade, recovery after limit exhaustion, cron failure alerting and private cache/log behavior.
- Verify Access policy actually requires MFA, only the keeper can authenticate, all alternate routes are blocked, and the administrator shell and API both reject missing/forged/wrong-audience tokens. Verify real Access cookies and headers.
- Confirm there are no provider-level paid services; rehearse disabling routes and public writes.
- Complete a lockfile for Wrangler and review transitive dependencies. No production deployment until this is done.
- Never restore a private-data snapshot into active use. See recovery.md; selective recovery is blocked until an independent deletion ledger and reconciliation tests exist.

An acknowledgement or invitation is not proof of an operator's authorization. Requests that committed before cancellation or credential rotation may have completed; information already delivered cannot be recalled.
