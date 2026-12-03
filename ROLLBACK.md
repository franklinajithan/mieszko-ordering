# MRMS rollback compatibility

The MRMS integration branch has no approved production release. The existing promotion deployment has its own scoped rollback procedure. Its image conversion applies to the legacy promotion renderer and must be reviewed separately from an MRMS web release.

An MRMS rollback must be tested in an isolated environment against the exact application versions and database migrations in the candidate release. The identity and store authorization migrations are additive. Retain their tables during a web rollback to avoid losing account, session and audit history. A previous build without authentication needs an equivalent access restriction before it can serve the office deployment.

Before release approval, verify that the previous web build can read the resulting image and report storage, and that extraction state and persistent files remain accessible across activation and rollback. The rollback target must identify the previous application build and persistent paths. Test the web service restart and health check without restarting extraction workers. Database restoration requires a separate, explicit recovery decision.

See the existing promotion-specific workflow for the legacy image rollback procedure. [Promotion deployment](docs/PROMOTION_DEPLOYMENT.md)
