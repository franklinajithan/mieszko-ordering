# MRMS bookkeeping pilot: office handoff

This procedure updates only a **preprovisioned, isolated MRMS bookkeeping pilot**. It does not replace the legacy site, set up a server, install a proxy or a worker, deploy promotions, write to the live Payment Book or Mieszko, send claims, or move money. A working office release is not established by the checkout check alone.

## Before the office visit

1. Qualify the final commit in a test environment and obtain approval for the exact SHA, database, host and service. Run the existing read-only `Mieszko-Deploy.ps1 -Mode Inspect` and `-Mode Status` against that office server when authorized. Resolve any existing changes, mounts, ports and web/worker ownership before a cutover.
2. Have the office administrator prepare a dedicated non-root user-systemd web unit named `mrms-bookkeeping-<pilot>.service`. Its `WorkingDirectory` must explicitly be `<release-root>/current`. An **already running and working** previous release must be inside `<release-root>/releases` and selected via that symlink. The service must use the preconfigured HTTPS proxy and must not write to legacy, shared, or production paths. Keep persistent files and service secrets outside releases. Never adapt the script by pointing it at an existing legacy checkout, unit or working directory.
3. The isolated PostgreSQL database must have the earlier MRMS identity, deliveries, authorized store permissions and invoices schema already installed. The pilot web app's `DATABASE_URL` must point at that local database via the explicit IPv4 loopback address (127.0.0.1). Prepare a private libpq service entry for the migration operator with access to back up and migrate that same database; the runtime user needs the approved grants on the new relations. Review the persistence path and backup retention. The script does not install PostgreSQL, derive credentials, or grant database privileges.
4. Keep `MRMS_AUTH_ENFORCE=1`, an HTTPS `MRMS_AUTH_ORIGIN`, and `MRMS_INVOICE_SCAN_ALLOW_EXTERNAL=0` in the existing service configuration. Enable the approved bookkeeping flags: `MRMS_DELIVERY_IMPORT_ENABLED`, `MRMS_INVOICES_ENABLED`, `MRMS_INVOICE_SCAN_ENABLED`, `MRMS_BOOKKEEPING_QUEUE_ENABLED`, `MRMS_PAYMENT_BOOK_IMPORT_ENABLED`, and `MRMS_RECEIVING_ISSUES_ENABLED`. If using frozen order comparison, qualify and enable `MRMS_ORDER_EVIDENCE_ENABLED` separately. Do not supply external scan, bank, Sheet or MSP write credentials. Keep scheduler, workers and timers unchanged.
5. Supply a reviewed local smoke verifier **outside the release**. It must accept three arguments, `<baseline|activated|rollback> <resolved-release-directory> <unit>`, return nonzero for any failed check, and keep credentials, records and cookies out of logs. It must verify authenticated HTTPS, scoped store access and app-to-database reads across the Bookkeeping inbox and enabled routes; verify an unauthenticated session cannot access them; and confirm that existing promotion traffic/worker is unaffected via read-only checks as appropriate. At baseline/rollback use the preceding release's known routes; on activation also check new routes. Use a restricted approved pilot account or recorded fixture, never put passwords or tokens on command lines. The smoke verifier is office-specific and not generated from assumptions.

## Run

From a trusted, clean checkout already at the approved SHA:

```bash
./deploy/release-mrms-bookkeeping.sh --check /path/to/approved-checkout FULL_40_CHARACTER_SHA
```

Once the office inputs above are verified, the release operator runs one activation command as the dedicated user:

```bash
./deploy/release-mrms-bookkeeping.sh --activate /path/to/approved-checkout FULL_40_CHARACTER_SHA \
  /path/to/dedicated-release-root mrms-bookkeeping-pilot.service mrms-pilot-pg \
  mrms_pilot 5432 /path/to/approved-smoke-verifier
```

Example unit/database/port values are placeholders, not observations about your office.

The script verifies the checkout and existing pilot, builds an isolated copy with no office environment variables, runs unit tests, creates a private full-format PostgreSQL backup, validates its catalogue, and applies the pinned additive migration allowlist in one transaction. It then switches only the managed application symlink, restarts only the specified pilot user unit and requires the independent smoke checks to pass. It does not alter the designated service definition, proxy, worker, timers or external records. If the target is already present, it stops for review rather than overwriting a prior attempt.

## Failure and rollback

- Before switching, the existing pilot app remains in place. Inspect the exact failure phase and the private backup directory printed by the script. Fix the prerequisite, then reconcile the staged/build directory and check the recorded commit before retrying.
- After switching, a failing restart, safety check or smoke check triggers restoration of the previous app symlink, a restart of only the approved pilot service, and rollback smoke. Do not delete the old release directories until recovery and acceptance are complete.
- Database backup validation here checks the dump's table of contents, not a full restore. Calibrate retention and separately prove a restore into an isolated database before an office cutover. Never restore by overwriting the live database automatically; successful additive migrations remain in place and restoration/recovery is an explicit administrator procedure.
- Passing the deployment gate proves that the approved pilot release responded and smoke checks passed. It does not supply the unconfirmed live Google Sheet image/reference mapping, receipt-weight rule, bank import or dual-system submission integrations.
