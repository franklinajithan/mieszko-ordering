# Supplier follow-ups and evidence intake — 22 December 2026

Base: a49a0b76afef94a94f1f6418995d94c4581134c6. Existing claims, settlement and approved split receipt workflows preserved.

## Implemented
- Feature-gated Supplier claim follow-ups queue from the Invoice Desk, across permitted stores only, sorted by stale claim, overdue, due today, unassigned date and upcoming. Active and all sent claims views; capped at the first 100 rows with visible indication. Global queue intentionally has no export because store export permissions may differ.
- Per-invoice follow-up view with status, actual sent gross, attributed verified credit and remaining gross, date and notes. Office approvers can record manually observed supplier replies (acknowledged, disputed, rejected, promised credit/replacement, reported replacement) and externally sent follow-up. Promise or report is not a credit, stock action, or claim closure.
- Append-only revisioned follow-up records tied to exact recorded sent claim versions, named reviewer, note, date, concurrency and replays guarded under existing invoice-line lock. Revised receipt/draft blocks new follow-up on stale sent version, retaining previous history. No automatic email or scheduled message.
- New additive migration wired into release allowlist, checkout preflight and disposable fixture. Enable MRMS_CLAIM_FOLLOWUPS_ENABLED=1 only after staging approval and migration and runtime-role grant review; claim-credit table must be present.
- Receiving evidence form now generates copyable shop query by selected actual invoice item, store, supplier, billed and reported affected quantity. Requests physical quantity and barcode or reason-specific evidence. Does not fabricate missing codes or send WhatsApp messages. Photo previews, clipboard file fallback and empty/file-limit validation keep existing three-photo/2 MB caps; exact duplicate bytes within a submission rejected server-side. Same image can still support distinct issue lines.

## Verified
- 18/18 focused tests across six files including prior catalogue, split reconciliation and claim-credit tests. Follow-up SQL fixture uses actual PGlite and minimal synthetic role function; migration replay, partial credit, active queue, overdue, stale counts, idempotent retry, conflicting revisions and cross-store deny tested. Evidence-intake and exact content duplicate model covered.
- Focused strict TypeScript passed for new model, DB source and tests with repository-compatible DB type stub. Changed TS/TSX files transpile with zero diagnostics. Release shell syntax and existing offline release harness passed with synthetic checkout and mock commands.
- Full application build, browser clipboard behavior, production PostgreSQL concurrency, runtime grants, end-to-end Hayes/Watford or live integrations not verified this turn. No changes to office data or live services.

## Remaining
Authoritative catalogue search and approval/rescan, full multi-source and VAT reconciliation, post-issue supplemental evidence, OCR and complete reports, verified replacement/reversal/authorised settlement policy, background imports/scheduling, live source mappings and approvals, full regression and production qualification. All 59 requirements and 19 original acceptance scenarios are not yet passed.
