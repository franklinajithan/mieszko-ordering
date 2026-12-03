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

## Opt-in browser account flow

The browser account flow consists of `/login`, `/account`, and `POST /api/identity`. Enable it in an isolated staging environment after applying the MRMS identity migration and bootstrapping an administrator.

- Set `MRMS_AUTH_ORIGIN` to the exact public HTTPS origin, with no trailing slash.
- Provide a stable, private 32-byte hexadecimal `MRMS_AUTH_AUDIT_KEY` through the existing secret configuration. It keys the account and network digests used for login history and rate limits.
- Configure the HTTPS proxy to overwrite `X-MRMS-Client-IP` with the verified client address and restrict backend connections to that trusted proxy. The sign-in endpoint rejects a missing or invalid forwarded address. Keep `MRMS_AUTH_ALLOW_LOCAL_HTTP` unset outside the disposable loopback test environment.

Sessions expire after eight hours or seven days with Remember me. Password change verifies the old password, revokes existing sessions, clears the temporary-password flag, and starts a fresh session. Sign-out revokes the server-side digest. The account endpoint accepts only same-origin form posts. Password verification is serialized with a database lock to bound scrypt memory use, with per-account and per-network failure limits.

The staging flow protects the new account screen. Legacy routes still require reviewed authorization and service-account integration before this can serve as the office access boundary.

`/account/users` is available to active Super Admins whose temporary password has been changed. The server rechecks that role inside each management transaction. This screen supports account creation, temporary password reset, account activation, role and store assignments, and session revocation. Role or store changes revoke existing sessions. Super Admins manage their own password through the account screen, and the management form rejects changes to the acting account. The screen shows recent login and audit events with London timestamps.
