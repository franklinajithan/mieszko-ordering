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
| Automation execution and worker settings | Permanent Super Admin session and exact same origin | Each worker group has an explicit MRMS setting. Report exports can read existing archives. MRMS launches its own report writers only against the private MRMS archive. |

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
| Worker execution from MRMS | CRM and promotion workers require the isolated database. Sales Report shares the existing office worker lock. Till Receive uses the configured office schedule directory and shared execution lock. |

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

The reviewed release includes all 22 office routes. The compatibility check matches reviewed source differences against `deploy/mrms-office-review.json` before activation. MRMS retains the verified password field component for the one file withheld from the export. The installed password field and the legacy downloader worker launcher stay available in the private application backup. Office routes, archives and downloads require a permanent Super Admin session. Active Promotions shows the office monitor and the isolated promotion workspace. Start, stop, resume and retry in the isolated workspace control only MRMS extraction runs.

The Ubuntu script backs up the MRMS application and database, then checks out the pinned release into a separate staging directory. It runs TypeScript, automated tests and the production build before applying the MRMS migrations. It retains the existing Next.js production environment files and the configured archive locations. The staging process binds to a separate loopback port. After a Super Admin sign-in, the script checks the application on port 3200 and prompts for the existing Basic Authentication credentials to check HTTPS on port 8444. The original site's backend listener process and the production promotion run are checked before and after activation. Only the MRMS website is restarted. Nginx is reloaded for the MRMS proxy change.

### Automation control centre

Open **CRM & Automation → Automation Control Centre**. The schedule switch is independent of **Run now**. Switching a schedule off or changing its time cancels regular runs that are still queued. Existing live runs finish in their own worker. The CRM schedule queues yesterday's files. Import progress and retry results are tracked in **Store CRM & Downloads** and **Download Queue**. Till Receive retains its separate shared schedule and its preview and confirmation controls in the Till Receive view.

For schedules controlled by this screen, install `deploy/mrms-automation/mieszko-mrms-scheduler.service` and set `MRMS_SCHEDULER_JOBS=crm,promotions,weekly-wastage` in the protected `/etc/mieszko-mrms-auth/scheduler.env`. List only the configured workers. The service loads the dedicated MRMS runtime profile; the promotion job also needs the promotion config and login environment described below. The CRM processing service must continue running to consume the enqueued files.

Stop and disable the matching **MRMS** legacy timers before starting the control centre scheduler: `mieszko-mrms-movement-enqueue.timer`, `mieszko-mrms-promotion-extraction.timer`, and `mieszko-mrms-weekly-wastage.timer`. Each schedule starts off. Once the dashboard shows the scheduler online and the job ready, select its London time, save the schedule, and confirm a run in the history. After a restart it can catch up a due slot from the same London day. Long-running tasks use their existing job status and their own locks.

### Office automation setup

Prepare the Python and Chromium runtime in the MRMS application with `bash automation/setup-linux-worker.sh`. Keep the MRMS worker connection and CRM login code in its own mode-0600 `automation/env.local.json`. The JSON accepts `DATABASE_URL` and `MIESZKO_CRM_LOGIN_CODE`. Run every office qualification against the MRMS database and confirm the store mapping and format for each feed.

| Workflow | MRMS web settings and worker |
|---|---|
| CRM Downloads, nightly queue, recover, retry and coverage | Set `MRMS_IMPORT_AUTOMATION_ENABLED=1` after the MRMS worker is ready. `.worker-runtime/venv/bin/python automation/activate-linux-worker.py --mrms --feeds normal_sales rtc wastage --start-worker --enable-nightly` installs the dedicated import service and timer for the verified feeds. Nightly runs use CRM Downloads eligibility. |
| Book Stock refresh | Add the verified Book Stock downloader to `store_defaults.feeds.book_stock` in the MRMS profile. Supply its command, parser mapping, extension, and `includes_negative_stock: true`. Book Stock jobs are manual and the movement timer excludes them. |
| Report 6, combined report downloader and Daily Wastage PDFs | Set `MRMS_REPORT_AUTOMATION_ENABLED=1` and set `DAILY_WASTAGE_WORKER_DIRECTORY=/home/backend/mieszko-mrms-v2` and `DAILY_WASTAGE_DOWNLOAD_DIRECTORY=/home/backend/.mieszko-mrms-automation/imports`. Optional Report 6 and combined downloader overrides must resolve to the same MRMS app and a directory under `/home/backend/.mieszko-mrms-automation`. |
| Weekly Wastage | Set `WEEKLY_WASTAGE_DIRECTORY=/home/backend/.mieszko-mrms-automation/weekly-wastage`, create the directory with private permissions, and prepare LibreOffice and `automation/weekly_wastage/requirements.txt` in the MRMS runtime. The MRMS service and timer in `deploy/mrms-automation` run Mondays at 08:00 UK time. The report setting also enables redownload. |
| Sales Report PDFs and ZIPs | Set `MRMS_SALES_REPORT_AUTOMATION_ENABLED=1` after confirming the existing office Sales Report script and Python runtime are installed. Manual runs use its existing archive and the same `run.lock` as the 06:00 timer. Check all seven stores, including Perivale. |
| Till Receive | Set `MRMS_TILL_RECEIVE_AUTOMATION_ENABLED=1` and `TILL_RECEIVE_STATE_DIRECTORY` to the verified writable state directory used by the existing Till Receive timer. Preview before enabling `TILL_RECEIVE_EXECUTION_ENABLED=1` for confirmed manual receiving. Scheduled receiving uses the existing timer deployment and its own execution setting. Use one scheduler and one shared lock for the stores. |
| Promotion extraction | Set `MRMS_PROMOTION_AUTOMATION_ENABLED=1`, `PROMOTION_EXTRACTION_ENABLED=1` and `PROMOTION_EXTRACTION_CONFIG` to the private seven-store JSON with each store ID and URL. Load `NEBULA_LOGIN_CODE` from a protected environment file. The MRMS promotion unit uses `/etc/mieszko-mrms-auth/promotion-worker.env` with the isolated `DATABASE_URL` and the same promotion settings. The MRMS timer runs at midnight UK time. Stopped runs keep their checkpoints until explicitly resumed. |

Set the MRMS web settings in a protected production environment file or a dedicated systemd drop-in. Use service-specific protected files for secrets. The release preserves the MRMS worker profile and runtime. Install only the required MRMS units from `deploy/mrms-automation`, then verify unit configuration before enabling their timers. Validate one store and date against the exported file before widening a feed. For Till Receive, the preview checks the store and current status without pressing Receive.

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
