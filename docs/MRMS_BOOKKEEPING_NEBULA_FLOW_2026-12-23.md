# MRMS bookkeeping continuation (23 December 2026)

Base: `04ca2c02999439c185529ea0dddd3ea4f558a590` (office invoice-upload parser fix). This is an additive feature branch, not a replacement application or production deployment.

## Office review workflow

- Choose a store and date range in Bookkeeping, with the latest known Open deliveries only. Store and source delivery number identify the delivery; Dispatch No. is visible.
- Click a delivery row to open its actual imported spreadsheet in the grid. Review original invoice documents and extracted drafts, with invoice and delivery net totals when available.
- The eight direct tabs are Scanned Delivery, Discrepancies, Price Issues, Description Issues, Supplier Code, Weight Issues, Claims and Documents. Existing advanced delivery actions and all original sidebar destinations remain available subject to their existing permissions.
- Explicit Refresh / Recheck queues the exact Open delivery, saves the successful new observation and opens its latest copy. Failed, held, ambiguous or unavailable results do not replace evidence. Closed deliveries do not appear in the default review list.
- Documents displays the first known stored spreadsheet as 1st Copy, later observations and original invoice PDFs/images; they are not overwritten by refreshes. Legacy stored imports without a status event are labelled Unknown.
- Draft discrepancies are recomputed from the latest known scan and an existing extracted single-invoice draft. The description and supplier-code tabs show invoice-versus-scanned identifier and description differences. Unpaired scanned rows remain visible without classifying them as free goods. Comparable quantity differences do not need a readable price; weight lines stay separate from ordinary shortage candidates. Numeric checks require confirmed basis/pack information. Multiple invoice drafts need allocation review. Save the currently visible discrepancy rows as PNG (up to 50) or Excel, with both export permissions.

## Boundaries and release acceptance

The live office data, connector credentials, invoice provider, and actual worker download have not been exercised in this development environment. No supplier email or price update is made by this change. The existing claim/receipt follow-up system is preserved; automatic durable claim-draft adjustment from unregistered AI extraction, supplier sending and exact item price write-back are still pending. The live worker's manifest archive still relies on an authenticated import; no unattended closure or download is asserted here. Google Sheets connection improvements and predictive missing-delivery alerts are deferred by the owner. An authorised office operator must verify the actual deployment baseline, confirm the staged upgrade, and exercise the live workflow.

Sidebar definitions are unchanged from the existing baseline. The viewport sidebar and independently scrolling menu are improved, with a Show all menu links control; actual office role and feature configuration still controls which modules appear. Do not grant roles or turn on flags as a substitute for investigating missing navigation.
