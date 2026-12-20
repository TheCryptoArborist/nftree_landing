# NFTree referral review
Prepared for the existing admin settlement dashboard, pending release.

## How to review a case

1. After release, open https://admin.nftree.net/marketplace/settlements/ and use the Admin or Tree Fund account. Verify only the read-only message. Leave the homepage wallet connected. Expand **Referral review**.
2. Start with **Settlement mismatch**, then **Missing over 24h**. Search by transaction digest, wallet or receipt serial. A signed review can be abandoned before a purchase. A missing receipt alone never proves a sale.
3. Match the original purchase digest, buyer, approved pool and permanent referral binding at purchase. Confirm successful delivery within the accepted consent window and at or after the approved launch checkpoint. Use the original on-chain timestamp even for late lookups. Require independent evidence under the approved policy. Two interfaces run by one operator do not establish independence.
4. Verify delivery of the exact original NFT to the buyer and the 25 SUI coin to Tree Fund. Check the existing payment and commission records. A qualifying referred sale allocates 1 SUI to the referrer within the 25 SUI price. No payment can be released by this panel.
5. Check only the evidence you verified. Select a recommendation and reason. Record non-secret references such as a checkpoint number. Download the private JSON before switching cases, filtering, locking or leaving. Keep the file in an existing restricted location. The file contains wallet addresses, is editable and cannot authorize payment. No notes persist online.
6. Verify again to refresh. After a valid receipt is recorded through the existing controlled process, it leaves the missing list. After a discrepancy is reconciled, it leaves the mismatch list. Recommendations alone do not close cases. Keep unresolved cases on hold.

| Finding | Recommendation |
| --- | --- |
| Missing evidence or one source only | Keep on hold. Recheck the same digest later. Never ask for another purchase. |
| Valid evidence recovered | Request another verification through the existing receipt verifier. The download does not initiate a retry. |
| Conflicting recipient, amount, code, asset, payment or binding | Escalate the discrepancy. Freeze further action on that digest and compare original records. |
| Definitive failure, late sale, prelaunch sale, duplicate or ineligible purchase | Recommend rejection with the supporting reference. Preserve the original record. |

## Release and testing

The queue reads the existing tables in one repeatable-read transaction and rolls it back. It returns no stored signatures or nonces. The authorized admin report still uses its existing one-time challenge protection. No new table, provider, service, scheduled task or payment action is required. Holds can also appear in the receipts list. Do not add those counts together. Pending and paid totals exclude held and missing cases. Direct purchases remain in the regular ledger.

The 24 draft checks used simulated wallets and responses in isolated browsers on NFTree.net and its official admin subdomain. No live report request, database query or wallet signature was used. Desktop and mobile images show synthetic records. The draft includes an unrun disposable PostgreSQL test covering missing receipt selection, removal after recovery and exclusion of private proof fields. For a separately authorized release, run the existing settlement rehearsal build with the signed recovery marker on the NFTree.net builder. Check for no pending migrations before release. Confirm the new personal-message text and isolated assets match. Verify with the actual authorized wallet after release. Keep tracking and payments disabled.
