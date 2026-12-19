# Internal office handoff (SUB-03 development slice)

In Payment Book, open an immutable imported workbook, select a source row, save the working-copy review, and open **Office handoff preview**. Keep all identifiers as text. The preview shows the reviewed references, booking and claim values, source workbook/row, and matching internal delivery. One exact registered delivery must cover all references. Changed-source, same-day candidate, partial, split and duplicate references block preparation.

**Prepare internal handoff** records the selected working-copy version, approved values and exact internal delivery as an immutable snapshot, with the operator and date. A repeat of the same approval is idempotent; a newer review or changed selection invalidates the earlier preview. The original workbook and all review versions remain unchanged.

The snapshot is not a submission to either office system. Live Sheet row and column mapping, Mieszko destination access, destination-specific verified receipts, retries, and extra-quantity approval are not included. A prepared handoff must never be treated as booked, settled, or externally submitted. Apply the additive handoff migration after the working-copy review migration.
