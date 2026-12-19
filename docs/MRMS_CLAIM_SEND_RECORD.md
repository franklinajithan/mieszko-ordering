# Record an externally sent claim

1. Open the invoice, then **Receiving issues and evidence**. Review the current count and claim draft version; download the unsent claim text if needed.
2. Verify the supplier recipient, amount and evidence in your office mail app. The actual email must be sent there by office staff.
3. After checking Sent, choose **Record an email already sent outside MRMS**, enter the date and a stable Sent-message reference, and confirm the exact draft version. No email body or mailbox access is required.
4. The evidence, office reviewer, timestamp and version are retained. The same recorded version is excluded from the unsent text. If a new version is needed, check the earlier send record before contacting the supplier again. Stale counts or draft versions cannot get new send records; conflicting evidence cannot be overwritten.

This is a manual send record, not mail-provider confirmation, credit-note receipt, settlement, payment or a booking. Database migration 2026-12-19-mrms-claim-dispatch-evidence.sql must follow the claim draft migration.
