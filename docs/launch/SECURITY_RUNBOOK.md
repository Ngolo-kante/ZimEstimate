# Security Runbook

## Launch Baseline

- All privileged routes must require authenticated access and the correct role boundary.
- `CSRF_SECRET` must be explicitly configured; do not rely on fallback values.
- Public launch should not depend on process-local rate limiting as the only protection. Use platform throttling or a shared store for production traffic.
- Service-role Supabase usage must stay server-side only.

## Secrets

- Store all provider secrets in the deployment platform and GitHub repository secrets only.
- Rotate immediately after any supplier/admin compromise, exposed logs, or leaked preview environment.
- Keep a dated secret inventory for:
  - Supabase anon and service-role credentials
  - Gemini
  - Firecrawl
  - WhatsApp / Twilio / Telegram / Resend
  - Reminder dispatch secret
  - CSRF secret

## API Route Review Targets

- `/api/scraper/*`
- `/api/reminders/dispatch`
- `/api/notifications/dispatch`
- `/api/vision/analyze`
- `/api/admin/*`

For each target, verify:

- Authentication requirement
- Role requirement
- Rate limiting strategy
- Secret/config dependency
- Logging behavior
- Failure path safety

## Incident Response

- Disable or isolate the affected provider or route.
- Rotate relevant secrets.
- Review logs, affected records, and queued operations.
- Re-run smoke checks for auth, BOQ, supplier/admin, and messaging flows before reopening access.

## Security review, November 30, 2026

ZimEstimate uses Next.js on Vercel with Supabase Auth, PostgREST, and Storage. Its main trust boundaries are public and signed-in browsers, server routes that hold the service-role credential, and external AI and notification providers. Protected data includes projects and plans, supplier verification documents, and account contact details. The review covered the repository, the public homepage, selected read-only checks of the configured production project, and local tests. Production changes require a separate rollout.

| OWASP 2021 | Review outcome |
| --- | --- |
| A01 Broken access control | High. Migrations 070–072 restrict supplier verification and support writes, protect supplier files, and limit notification producers. Tested with document owners, reviewers, and unrelated accounts. |
| A02 Cryptographic failures | Moderate. Removed known test passwords from the current source and redacted bearer-style estimate links from analytics URLs. The production lookup found no seeded Auth IDs. Historical Git revisions still contain the retired credentials. |
| A03 Injection | Reviewed request parsing, escaped HTML messages, and the browser-to-dispatcher payload boundary. Notification messages for RFQ and supplier status now come from server-controlled templates. |
| A04 Insecure design | High. Bound AI upload size and image decoding, keyed PDF results to their reading inputs, and prevented paid messages to unverified destinations. Public AI use remains available. |
| A05 Security misconfiguration | The configured production project lacked the supplier-documents bucket. Migration 071 creates it privately. The existing CSP still permits inline scripts. |
| A06 Vulnerable components | Critical. Updated Next.js and Storybook and patched runtime and development transitive packages. The npm advisory scan went from 29 findings to zero. |
| A07 Identification and authentication failures | High. Retired the fixed-account seed and added a migration to disable legacy accounts and revoke their sessions on databases where they exist. The review did not verify production MFA or recovery settings. |
| A08 Software and data integrity failures | Prevented authenticated Data API clients from writing directly to the delivery queue. The dispatcher claims deliveries before sending. |
| A09 Security logging and monitoring failures | Removed raw BOQ model output from server logs. Production alerting, historical log contents, and incident monitoring remain unverified. |
| A10 Server-side request forgery | Reviewed the scraper's public-address validation, pinned outbound resolution, and redirect checks. Production egress controls remain unverified. |

Apply migrations 070–072 with the matching web release. Migration 070 moves pending delivery rows to `held` for review. Release a held row only after verifying its source and intended recipient. A delivery stuck in `processing` needs provider reconciliation before it is retried. Check supplier uploads and downloads with an owner, an unrelated account, and an admin. Verify public contact forms, RFQ notifications, and estimate sharing on the deployed build. SMS and WhatsApp require an Auth-verified number. Existing scheduled reminders fall back to email when the recipient has no verified number and has email reminders enabled.
