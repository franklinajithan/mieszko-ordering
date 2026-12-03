# MRMS office compatibility inspection

The integration branch is under development. The office client currently implements read-only Inspect and Status modes. An approved release and deployment cutover remain pending.

The [development manifest](release-manifest.json) identifies the application commit and verification runs for this checkpoint. Production eligibility remains false until the office compatibility and release acceptance checks pass.

From Windows on the office network, run the client from a trusted checkout with OpenSSH access. Replace the example SSH alias with the office server's configured alias or SSH login and hostname. SSH verifies the previously trusted host key.

```powershell
.\deploy\Mieszko-Deploy.ps1 -Mode Inspect -Target mieszko-office
```

To query the existing web service and loopback readiness:

```powershell
.\deploy\Mieszko-Deploy.ps1 -Mode Status -Target mieszko-office
```

The standalone `deploy/health-check.sh` checks that the current loopback `/setup` route returns HTTP 200. Release qualification still needs to cover database readiness, authenticated routes, HTTPS proxy behavior and background consumers.

Inspect reports local Git changes, route and migration paths, service state, dependency versions and available catalog metadata. It runs entirely through SSH and does not create a remote report file. Keep inventory output within the office network. Check any PostgreSQL section marked unavailable using the existing local libpq configuration. The script samples persistent directories and process executable names. Confirm actual worker ownership, persistent mounts, backup locations and external consumers before approving deployment.

The compatibility decision requires reviewing the office inventory against the [integration baseline](docs/MRMS_INTEGRATION_BASELINE.md) and the [authentication consumer inventory](docs/MRMS_AUTHENTICATION_INVENTORY.md). The identity migration is additive and has its own isolated migration check. Its presence on GitHub does not authorize applying it to production.

The initial administrator bootstrap is wired separately for a future approved release. It reads the password from a terminal with echo disabled and creates the account, role assignment and audit event in one transaction. Exercise it against an isolated database during release qualification. The web login flow remains pending.
