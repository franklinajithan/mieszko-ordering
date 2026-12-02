# Promotion release validation

Tests ran against disposable databases and the checked-in offline browser fixtures.

| Check | Result |
| --- | --- |
| Next.js production build | Passed |
| Standalone TypeScript check | Passed |
| ESLint | Passed with five image-element warnings |
| Vitest | 268 passed across 32 files |
| Python compilation | Passed |
| Python unittest | 75 existing and promotion tests, plus 5 staged worker tests passed |
| Focused browser and API checks | 12 passed |
| Broader browser regression run before the staged extraction increment | 174 passed, 6 failed |
| Midnight timer expression | Accepted by systemd’s calendar parser |
| Deployment Bash syntax | Passed |
| Scoped deployment patch | Accepted both checked-in Git baselines and rejected a conflicting local poster edit |
| Production-branch staging rehearsal | Scoped patch applied and Next.js build passed in an isolated checkout |

Vitest covers UK date boundaries and repeatable migrations against legacy snapshots. Promotion integration tests cover incomplete and large drafts, stale or missing revision conflicts, concurrent finalisation, Excel identifier formatting, browser recovery, catalogue selection, multi-file imports, reprinting and downloads, brands, image ZIPs, dashboards and calendar period filters.

The six failures covered two Book Stock workflows, the dashboard freshness label, and the partial-report warning in three CRM workflows. The focused suites passed separately.

The Windows PowerShell SSH wrapper and live Ubuntu deployment are unverified. Production schema compatibility, runtime job states, verified zero-deal reconciliation, scheduler controls, extraction coverage and the external HTTPS health check also remain unverified.
