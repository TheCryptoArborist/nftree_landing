# NFTree sales pool referral pilot

**Decision — hold live launch.** This candidate is disabled. It covers original Sui sales pools only. No changes to the collection, transfers, resale terms, automatic jobs or payment controls are included.

## What has been verified

The public NFTree.net pool endpoint reported four pools, 3,561 available and 25 SUI per purchase. The live browser switch was off. See status.json for the time and source. A separate browser session loaded NFTree.net with a temporary in-memory test bundle. All 25 checks in browser.json passed using simulated accounts, responses and database rows. These checks did not use Slush, PostgreSQL or a real sale. The dashboard showing zero cases is a baseline and does not establish that receipt capture works.

## Next rehearsal, subject to build approval

1. Review the patch against 7e7039c. Keep trackPoolSales false, pilotPlan null, firstCheckpoint null and sources null. Confirm there are no pending production migrations or automatic schema changes before publishing. Stop if that cannot be established.
2. Use one approved NFTree.net production build on existing credits only. The build gate expects the exact commit subject `Rehearse one-buyer tracking pilot with live capture disabled`. Run only the disposable PostgreSQL suite with synthetic transactions and readers. Never point fixtures at production. Require the full suite to pass, including `POOL PASS single pilot consent and paused receipt recovery`, rollback, duplicate capture, lost response, recovery and manual review checks.
3. Check the public mint, dashboard and disabled switch on NFTree.net. Do not sign a purchase. Retain the build ID and results. A successful rehearsal grants no authority to enable tracking.

## Conditions for a separate live decision

- Qualify two existing independently operated HTTPS GraphQL readers using the same finalized historical purchase. Compare network, checkpoint, digest, transaction, NFT event, ownership, price and exact Tree Fund coin version. Foundation gRPC and GraphQL alone count as one operator. If no independent pair qualifies, hold. Do not subscribe to another service.
- Verify production schema readiness and recovery evidence. Obtain separate authorization for any required migration and future receipt writes. Confirm no payout or transfer path is enabled.
- Choose one consenting buyer with a verified permanent referral to a different wallet and no previous signed pool review. Do not assume either the homepage or admin wallet is the buyer. Pin the normalized wallet fingerprint, UTC start and end in milliseconds, payments false and a fresh agreed starting checkpoint before opening. Record both readers' checkpoint evidence. No retroactive credits.
- Obtain explicit approval for the release, window and any real purchase, gas or other costs. Budget a pause release before opening. The proposed limit is one signed review in at most one hour. New reviews close two minutes before the end. An abandoned signed review uses the slot. This limits referral admission, not direct on-chain purchases.

## Success and stop rules

Other wallets keep the ordinary mint. The pilot buyer must see the permanent recipient before signing. After one verified 25 SUI purchase, reconcile the digest to exactly one receipt, 1 SUI pending referral and zero paid. The remaining projected amounts are 20 SUI Tree Treasury, 1.25 SUI Tree Fund and 2.75 SUI combined project dev fee. The existing pool sends the full 25 SUI to Tree Fund. No commission is transferred by tracking.

On disagreement, missing proof, timeout, unexpected signing prompt or duplicate, stop the exercise. Never repeat the purchase to repair a missing receipt. Preserve the digest and inspect Referral review on admin.nftree.net with the admin wallet. Keep signatures and wallet credentials private. Retry only receipt lookup for an accepted digest. No automatic recovery schedule is enabled by this change.

For an early pause, a reviewed release must set paused true while retaining the original plan, master tracking switch, checkpoint and readers for receipt recovery. This is not an instant kill switch. Pausing cannot revoke a signed transaction. The deadline closes admission automatically. Reconcile any pending digest before retiring the configuration. Any expansion or payout requires a new decision.
