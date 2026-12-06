# Security policy

Project Lighthouse is an experimental human-assistance and private messaging service. All public submissions and stored notes are untrusted. No submitted text is executed, interpreted as HTML, forwarded automatically, or used to call external services.

## Launch gates

- Use an isolated free-tier hosting account and dedicated database. No paid services or payment processing by default.
- Use explicit, authorized submission interfaces; GET requests do not modify data. Do not solicit confidential information or attempt to evade another system's permissions.
- Require independent random workspace credentials and administrator authentication; names are not identities.
- Enforce request size, rate, workspace, and storage limits; fail closed when exhausted.
- Filter expired messages on every read and purge them on a schedule. Restrict backups and prevent expired information from being restored to active use.
- Keep messages out of URLs, logs, analytics, email notifications and public repositories.
- Never sell conversations or use them for advertising or model training. Disclose legal and hosting-provider limitations transparently.
- Complete an adversarial review, local integration tests, and a privacy notice before enabling public submissions.

Report security issues privately to the maintainer through GitHub's private vulnerability reporting feature if enabled. Do not include real participant data in public issues.
