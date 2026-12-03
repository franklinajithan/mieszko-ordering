# MRMS 2.0 authentication release

Target branch `develop/retail-management`. Target application `/home/backend/mieszko-mrms-v2`, website `https://192.168.128.139:8444`, loopback port `3200`, database `mieszko_mrms_v2` and unit `mieszko-mrms-web.service`.

## Access and permission matrix

| Resource | Session requirement | Authorisation |
|---|---|---|
| `GET /login`, `GET /login/recovery` | Office HTTPS with Nginx Basic Authentication | Existing sessions visiting sign-in go to My account. |
| `POST /api/identity` | Sign-in and reset requests are available after Nginx Basic Authentication; account actions require a live session | Exact origin, bounded form body and a client address overwritten by the proxy. Management and role edits require a Super Admin with a permanent password. |
| `GET /account` | Live session | Own account, password change and sessions. Temporary accounts can change their password and sign out here. |
| `GET /account/users`, `/account/roles`, `/account/audit` and `GET /api/administration/audit` | Live session with a permanent password | Super Admin. The audit workbook is limited to 5,000 filtered records and exports only a truncated pseudonymous client fingerprint. |
| `/deliveries`, `/delivery-quality`, `/purchase-history`, `/invoices` and their APIs | Live session with a permanent password | Explicit store scope combined with role grants or store overrides. Import, export and review recheck access at the affected store in their data path. Original workbook and review routes can conceal an unauthorised object with the same result as a missing object. |
| Legacy catalogue, ordering, sales, promotions, wastage, reports and their APIs | Live session with a permanent password | Super Admin on the isolated release. These handlers can contain multi-store queries or read shared archives. |
| Automation execution and settings changes that affect workers | Gated | MRMS rejects worker execution and control writes, including Report 6 starts, download queue actions, Book Stock refresh, CRM coverage controls, wastage runs and redownloads. |

The complete checked-in page and API inventory is in [src/lib/auth/route-catalog.ts](../src/lib/auth/route-catalog.ts). API handlers validate the session and method independently of Proxy. The route inventory unit test detects new business routes outside the catalogue. The existing branch contains no Next.js server actions. The isolated Proxy denies non-read page methods and unknown routes. The separate production deployment continues to use its existing environment.

Users can have several roles, limited stores or all current and future active stores. The existing role codes and assignments are retained. Built-in templates are Super Admin, Administrator, Head Office Manager, Store Manager, Assistant Store Manager, Ordering Staff, Delivery Staff, Promotion Manager, Accounts and Finance, Auditor and Read Only.

The Roles and permissions screen edits grants for the four database-scoped modules. Effective grants follow the database assignment, including existing per-store overrides. A grant change revokes affected sessions. The Super Admin role is protected. Web administrators manage other accounts. The acting Super Admin cannot deactivate, demote, or reset their own account through that interface.

### Database and integrations

| Data or operation | Source |
|---|---|
| Users, roles, sessions, addresses hashed for rate limiting, audit, navigation and reset requests | Isolated MRMS PostgreSQL |
| Delivery imports, purchase history and invoices | Isolated MRMS PostgreSQL |
| Ordering, catalogue, promotion drafts, sales and stock records | MRMS database copy. Data freshness depends on the office integration. |
| Daily and weekly archive files and Item Sales Enquiry files | Existing archive settings. Check whether each configured path refers to a copied or shared archive during office qualification. |
| Promotion extraction status/history | Records visible to the MRMS database. An isolated copy alone does not establish live worker data. |
| ADM Ordering, Till Receive and promotion monitoring | The MRMS copy holds ADM and promotion rows. Till Receive and report download status read the existing office state and archive paths. |
| Worker execution from MRMS | Requires a separate scoped worker integration and office verification. |

Apply the following to the MRMS copy in dependency order. The authentication deployment uses schema markers for prerequisites and applies the final migration in the same transaction. It grants the configured MRMS application role access inside the isolated schemas.

1. `2026-12-03-mrms-identity.sql`
2. `2026-12-03-mrms-store-authorization.sql`
3. `2026-12-03-mrms-delivery-import.sql`
4. `2026-12-03-mrms-purchase-history.sql`
5. `2026-12-03-mrms-delivery-quality.sql`
6. `2026-12-03-mrms-invoices.sql`
7. `2026-12-03-mrms-invoice-reviews.sql`
8. `2026-12-03-mrms-authentication-hardening.sql`
9. `2026-12-03-mrms-office-compatibility.sql`

The authentication migration extends the identity schema in place and preserves existing users, assignments, sessions and audit rows. It replaces the permission action check with a wider vocabulary and updates the existing store-access function under the same signature. The disposable Playwright database applies the authentication and office migrations twice.

## Office deployment

The confirmed MRMS Nginx configuration is `/etc/nginx/conf.d/mrms-v2-8444.conf`. The Windows wrapper defaults to this path. The Ubuntu script verifies the existing HTTPS challenge and retains the certificate, access directives and Basic Authentication. It updates the proxy headers for the MRMS application session checks. An existing site under `/etc/nginx/sites-enabled/` may still be selected explicitly.

Run `Export-MRMS-OfficeCompatibility.ps1` from Windows on the office network. It compares the installed application with the tested commit in `/home/backend/mrms-auth-release-20261203-164900`. Review the resulting ZIP and its manifest before supplying it for the compatibility merge. The export uses an allowlist of source formats, excludes runtime files and lists candidates withheld by its credential and data checks.

The reviewed release includes all 22 office routes. The compatibility check matches reviewed source differences against `deploy/mrms-office-review.json` before activation. MRMS retains the verified password field component for the one file withheld from the export. The installed password field and the legacy downloader worker launcher stay available in the private application backup. Office routes, archives and downloads require a permanent Super Admin session. Production report runs, Till Receive schedule changes and runs, and promotion retry writes are disabled. Active Promotions retains office progress and failed-check totals alongside the promotion observations and Excel export view.

The Ubuntu script backs up the MRMS application and database, then checks out the pinned release into a separate staging directory. It runs TypeScript, automated tests and the production build before applying the MRMS migrations. It retains the existing Next.js production environment files and the configured archive locations. The staging process binds to a separate loopback port. After a Super Admin sign-in, the script checks the application on port 3200 and prompts for the existing Basic Authentication credentials to check HTTPS on port 8444. The original site's backend listener process and the production promotion run are checked before and after activation. Only the MRMS website is restarted. Nginx is reloaded for the MRMS proxy change.

### Super Admin bootstrap and recovery

Run from the isolated release directory using the same MRMS database configuration as the web service.

```bash
cd /home/backend/mieszko-mrms-v2
bash deploy/initialize-admin.sh
```

The command asks for the username, display name and hidden password. It skips creation when the Super Admin role is already assigned. If an existing Super Admin needs recovery, use `bash deploy/initialize-admin.sh --recover`. Recovery applies to an existing Super Admin username, reactivates the account, sets a temporary password, clears the account lockout and revokes existing sessions. The first browser sign-in with the temporary password requires a change. Recovery requests from the sign-in screen are queued once per account for administrator review. Deliver temporary passwords through an agreed private channel.

### Rollback

The deployment keeps the application snapshot, the previous live application, the MRMS Nginx configuration and the MRMS database dump in the timestamped backup path printed by the script. A verification failure after activation restores the saved application, MRMS service configuration and Nginx site and restarts the MRMS service. Its additive schema stays in place so it can preserve records written during the release window.

For a manual rollback after a successful release, restore `nginx.conf` to the exact MRMS site path and validate with `sudo nginx -t` before reloading Nginx. Restore the prior application directory from `application`, retaining the failed release separately. Restore the saved unit drop-in and environment file if they existed, or remove only the two new MRMS authentication files if they did not. Run `sudo systemctl daemon-reload` and `sudo systemctl restart mieszko-mrms-web.service`. Recheck both ports and the promotion worker state. Restore `database.pgdump` initially into a separate recovery database if data recovery is required. Restoring over the live MRMS database would discard later records.

## Security qualification

- Browsers use an opaque 256-bit session identifier. Only its digest is in PostgreSQL. Passwords use the existing versioned scrypt format.
- Verified-origin mutations reject missing or foreign Origin headers. The Nginx rule overwrites external forwarding headers, and the backend binds to loopback.
- Sign-in failures are limited over a rolling 15-minute window. Account unlock leaves the independent network limit in place. Authentication and reset responses use generic messages.
- Password changes replace the current token and revoke other sessions. An administrator reset revokes existing sessions and requires a new password. A single account can revoke its other sessions or every session.
- Audit records contain actor, target, outcome and time. Login, reset and denied access can include a pseudonymous client fingerprint. Credentials, reset secrets and session tokens are excluded from audit records.
- Office HTTPS, local file ACLs, active shared archives, schema ownership and the server-local route set require office qualification. MRMS APIs have no enabled service-authentication path for production worker control.
