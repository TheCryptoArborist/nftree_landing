# Official Sui checkout review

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
