# MRMS 2.0: Office workspace redesign

Design around the next decision an office colleague needs to make, not around the source applications. Keep the existing routes, permissions and bookmarks. Do not infer external booking, money movement or supplier action from a local MRMS status.

## Navigation and responsibilities

| Workspace | First screen | Where the detailed work stays |
| --- | --- | --- |
| Sales Dashboard | Store sales: yesterday, last 7 closed days, last completed week, current week to date | Daily and weekly grids; Sales reports holds Normal, RTC and promotional feeds separately |
| Bookkeeping | Invoice desk, exceptions first, oldest date first with a date range and store filter | Payment Book intake, invoices, booking review, payment and credit evidence |
| Deliveries | Imported delivery workbooks and data quality | Overview, Discrepancies, Documents, Receiving & Claims; invoice and order evidence on the same delivery |
| Orders & Stock | Order readiness and Order Sheet | Saved orders, ADM orders, Book Stock, supplier codes, valid quotes and evidence; current routes retained |
| Promotion Management | Keep current screens and behavior | Posters, register, calendar and verification are unchanged in this rollout |
| Products & Suppliers | Catalogue and supplier mappings | Item/barcode/pack identity, prices, brands and departments |
| Automation & Operations | Office Operations and CRM Downloads | Imports, freshness, retries, scheduling, Till Receive, downloads and technical reporting |
| Admin | Access and configuration | Stores, roles, audit, security, and current configuration routes |

The first four are everyday office work. The later combined headings are the target grouping, not a claim that all navigation has migrated. Favourites and recently viewed links remain available. Put badge counts inside protected workspaces, not into the public shell or the sales dashboard.

## Shared interaction patterns

- Header: work area, actual store/date scope and one clear starting action. Keep the address shareable and retain the filters when changing status or page.
- Grid: Excel-style sorting, filtering, column selection and range copy. Keep browsing read-only unless a task has a review or submit screen.
- Workflow: separate receipt, invoice registration, booking, claim, credit and payment status. Label missing data, never convert an unknown to zero. Evidence and the action that clears a blocker belong next to the affected row.
- Audit: keep originals and working versions. Before any future external write, show what will change, what will not, and distinct success or retry status for each destination. A supplier email remains a draft until staff send it.

## Office workload priority

1. **Invoice desk (this change).** Default to unresolved registration references in seven days, with oldest day first. Review a single day, seven or fourteen days; show counts and go straight to the existing discrepancy workspace. Zero exceptions means only the selected imported evidence, not zero real-world deliveries.
2. **One-delivery closeout.** Bring evidence, variance sign-off, claim draft, credit and payment handoffs together under the existing delivery. Add an owner / next-action timeline after office staff verify who owns each handoff. Do not expose shop links without the required approval.
3. **Order readiness.** Preflight the store, category and dates against sales coverage, book stock age, pack size and quote validity. Show why a line is blocked and preserve what was agreed for later delivery comparisons. Live supplier portals, freight and minimums still require their own verified inputs.
4. **Navigation and accessibility pass.** Consolidate the proposed groups without removing existing links or relaxing authorization. Prioritize keyboard and phone layouts for invoice intake, delivery review and ordering before changing low-use screens. No promotion workflow changes until requested.

Office deployment and external integration verification are separate from development acceptance.
