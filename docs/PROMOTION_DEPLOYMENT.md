# Promotion web deployment

The PowerShell entry point is [deploy/deploy-promotion-management.ps1](../deploy/deploy-promotion-management.ps1). Run from a checkout of `feat/promotion-management` on a Windows machine that reaches the office network and has OpenSSH with a configured `backend` login.

```powershell
.\deploy\deploy-promotion-management.ps1 -Mode Inspect
.\deploy\deploy-promotion-management.ps1 -Mode Deploy
```

Inspect displays Git status and the web, extraction and timer states. Deploy fetches the feature branch, checks a scoped patch against the Ubuntu checkout, and stops if it overlaps production changes. Resolve conflicting paths against the checked-out production files before another attempt. Review any production-only Active Promotions, navigation and draft changes involved in the conflict.

Deploy stages the application, installs the locked dependencies, runs TypeScript, unit checks, the production build and Python validation, and backs up affected files and existing `promotion_*` tables. It applies additive SQL and validates HTTP health on port 3100 after switching builds. Check the normal HTTPS entry point on port 8443 after cutover. Staging runs as `backend`. The account needs non-interactive permission only for stopping and starting `mieszko-weekly-wastage-web.service`. Extractor units continue at their existing settings. The staged extraction pages, worker and systemd units require a separate compatibility review and deployment. This script builds with staged extraction navigation hidden and applies only the five web migrations below.

Database authentication comes from the existing Next.js production environment files. When Ubuntu uses a separate supported dotenv file, pass its existing absolute path with `-DatabaseEnvironmentFile /path/to/existing.env`. PostgreSQL clients use environment variables for connection settings. Use PostgreSQL client tools compatible with the server version.

## Migrations in deployment order

1. `2026-12-01-promotion-drafts.sql` provisions legacy-compatible draft, catalogue and image metadata tables and snapshots existing batch revisions for reprints.
2. `2026-12-01-promotion-image-assets.sql` adds immutable, deduplicated poster images.
3. `2026-12-01-promotion-register.sql` adds the daily register, archived revisions and batch finalisation fingerprints.
4. `2026-12-01-promotion-brands.sql` adds canonical brands, aliases and product relationships.
5. `2026-12-01-promotion-image-rollback.sql` provides a conversion for a rollback to the legacy image renderer.

## Rollback

```powershell
.\deploy\deploy-promotion-management.ps1 -Mode Rollback
```

The script attempts rollback automatically if cutover or a health check fails. Manual rollback restores the latest release's backed-up web files, dependencies and build. If any release file changed after deployment, manual rollback stops and reports the path for review. The additive migrations and newly written data remain in PostgreSQL. On rollback to the original web release, the script converts saved image references for the old renderer. It stops if any referenced image bytes are missing. Keep the private backup directory printed during deployment for targeted recovery.
