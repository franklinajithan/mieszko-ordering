# Authentication integration inventory

The integration baseline has no verified account sign-in or store-level authorization. Keep the rollout gated until a staging environment can exercise the affected pages and consumers.

## Consumers identified in GitHub

- `automation/activate-linux-worker.py` references PostgreSQL access.
- `automation/backfill-wastage-pdf.py` references PostgreSQL access.
- `automation/check-linux-worker.py` references PostgreSQL access.
- `automation/configure-linux-worker.py` references PostgreSQL access.
- `automation/item_sales_enquiry.py` references PostgreSQL access.
- `automation/linux_worker.py` references PostgreSQL access.
- `automation/manual-wastage-pdf.py` references PostgreSQL access.
- `automation/prepare-linux-worker.ps1` references PostgreSQL access.
- `automation/promotion_extraction/worker.py` references PostgreSQL access.
- `automation/run-worker.ps1` references PostgreSQL access.
- `automation/store-worker-environment.py` references PostgreSQL access.
- `automation/weekly_wastage_job.py` references PostgreSQL access.
- `automation/worker.py` references PostgreSQL access.
- `deploy/deploy-promotion-management.ps1` references PostgreSQL access.

The current PowerShell promotion release client checks `/setup` over loopback after restarting the web service. A deployment health route should expose only service readiness. Sensitive checks need separately scoped authentication. The PowerShell worker client and Linux workers must retain their existing database access during development.

Production-only Python scripts, scheduled tasks, proxy rules, API consumers and their privileges remain unverified. The GitHub source scan cannot determine whether additional clients are running on Ubuntu or Windows.

## Credential primitives

The server-side primitives use Node.js asynchronous scrypt with a random salt, a fixed versioned cost profile and constant-time digest comparison. Session tokens carry 256 bits of randomness and can be stored as SHA-256 digests. The return-path validator permits same-origin application-relative redirects.

These functions are groundwork. The login flow still requires rate and concurrency limits before password verification, uniform failure responses, HTTPS cookies, CSRF protection, persisted sessions, scoped authorization and audit records.

Apply the identity migration before the store authorization migration in isolated release qualification. The database permission function requires an active account, an unexpired and unrevoked session, a registered action and module, and an active store. Users need a store assignment and a role grant or explicit store grant. An explicit store deny takes precedence over ordinary role grants. Super Admins can use registered permissions across active stores. The application still needs to call this function from store-scoped queries and to register permissions and role grants.
