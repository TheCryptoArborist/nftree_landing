# Official checkout history

See [the current authorization review](payment-authorization-review.md) for the dual-signature candidate. The notes below describe earlier releases.

## Original Sui checkout review

The site release keeps the approved manifest empty. It cannot take payment,
register a signing key or list an NFT. No production marketplace contract
exists in this release. The wallet dashboard shows an estimate based on the
last verified buyer binding. Refresh the dashboard after changing attribution.

## Trust boundaries

- Admit only audited companion listings mapped to the expected original
  object IDs. Require documented unsold provenance and custody. The initial
  catalog supports up to 49 reviewed offers. Fixed listings cost 25 SUI.
  Individual asks must be positive multiples of 200 MIST so both exact splits
  are possible. Legacy pools, external sales and resales stay independent.
- A listing-specific personal message permits viewing a review only. After
  verifying it, re-read the offer and buyer's current binding. Store a
  short-lived snapshot with the nonce and exact payout legs. Review expiry is
  capped at 110 seconds and the buyer's attribution expiry. No commission
  is earned from this record.
- Before activation, establish an isolated Ed25519 order signer and pin
  its public key in the audited manifest and paused market. Never accept
  order bytes to sign from the browser. Re-read the snapshot, listing,
  referral and expiry before issuing an order. Enforce one issuance per
  nonce. Compare the full BCS payload with Move's Order. Both sale types
  require authorization. If compromised, pause and retire the key.
- A separate buyer-approved wallet transaction would be required. The
  contract checks the order signature, buyer, original, current listing,
  revision, price and time, pays all legs and delivers the original NFT.
  No transaction signing or submission UI is enabled.
- Connect a trusted mainnet checkpoint consumer before launch. Call
  reconcile with the digest and sale event index. Retry unavailable data,
  investigate mismatches and advance the cursor only after durable receipt
  storage. Receipt and commission insertion share one SQL statement.
  Keep the original reviews for delayed receipts. Define retention for unused
  reviews before activation. No settlement worker runs in this release.

## Verification still required

On NFTree.net only, check both referral panels, estimate expiry, exact price
splits, no listed inventory, rejection of forged listings, and existing routes.
Before handling funds require independent security review, control proofs
for all four destinations, explicit deployment and inventory authorization,
and approved verification of signature parity, substitution, replay, expiry,
stale prices, cancellation, payout conservation, delivery and reconciliation.
Never use a real sale as a smoke test.

## Buyer review release

The Marketplace preview uses the existing 25 SUI example and a private
toggle. It never submits a referral, connects a wallet or reserves a listing.
The actual official listing path requires a connected account and a signed
personal message. The client checks the catalog, challenge, quote and each
payout leg, then removes the breakdown when the review expires. The disabled
purchase button has no handler. The server manifest stays empty. The hardened
v2 contract and order services are separate work and cannot be enabled by
changing that button.

For an authorized NFTree.net production build, preserve the commit subject
“Add payment-disabled NFTree buyer checkout review” to run the 59 existing
inventory checks and 22 buyer checks. These cover synthetic data and the empty
catalog. They cannot prove wallet behavior or on-chain settlement.

After approval and publication, open https://nftree.net/marketplace/ and
choose Preview checkout. Check keyboard navigation, narrow screens, dismissal,
reopening and both splits. The displayed pre-gas total must stay at 25 SUI.
Confirm there is no signature prompt. Check TradePort cards keep their external
action and no official listings are available. Before payment activation use
synthetic inventory exclusively on the approved NFTree.net builder to exercise
wallet cancellation and switching, delayed responses, expiry and recovery.
