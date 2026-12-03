# Changelog

## Unreleased

- Created the MRMS integration branch from the verified navigation commit, which includes the production reference and both promotion branch tips.
- Added read-only office inventory and status commands.
- Added shared navigation metadata, breadcrumbs, compact desktop mode, browser-local favourites and recent routes, and a keyboard-accessible mobile drawer.
- Added credential and session-token primitives, inventoried committed worker consumers, and staged an additive PostgreSQL identity schema with isolated migration checks.
- Added configurable delivery workbook parsing and synthetic Excel fixtures. Nebula extraction and delivery persistence are pending.
- Added a terminal-only first administrator bootstrap with concurrent initialization protection.
- Added opt-in sign-in, sign-out, password change, and revocable browser sessions.
- Added Super Admin account management with role and store assignments, resets, session revocation and audit history.
- Added store-scoped manual delivery workbook imports with original-file retention, observation history, and repeat upload detection.
- Added delivery workbook batches with independent per-file commits and counts for imports, duplicates and failures.
- Added product purchase history indexed by ItemCode, barcode, and supplier product code, with separate store permissions for prices.
- Added a store-scoped delivery data quality queue with workbook evidence, review approvals, and an append-only decision history.
- Added observed supplier mappings with first and last dates for each store, supplier, ItemCode, barcode, and case size combination.
- Added a store-scoped supplier invoice register with original XLSX retention and delivery evidence comparison.
- Added audited invoice review and manual reconciliation that requires complete matching evidence and confirmation of quantity units and VAT basis.
- Added decimal-safe unit purchase cost and VAT-exclusive margin calculations with explicit handling of missing values.
- Added a database permission check for active sessions, assigned stores, and explicit grants and denials.
- Repaired browser regression fixtures for the existing order, Book Stock, and partial CRM report workflows.
- Remediated the production dependency audit findings, retained legacy XLS support, and verified the upgraded dependencies with the system test suite.
- Recorded dependency and migration verification in the development release manifest and documented rollback qualification.
