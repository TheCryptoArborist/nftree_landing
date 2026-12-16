# NFTree referral networks

The public code is the stable account key. Its v1 SHA-256 input remains the
original Sui address with the original domain prefix. Keep the same URL, opens,
registration date and confirmed buyers. Existing users need no new signatures
for migration. The database trigger also covers an older function registering
during deployment. Keep the additive migration in place on a code rollback.

Only Sui mainnet is active. Requests from older clients without a network
default to sui:mainnet. Reject any other explicit network before database
access. Both challenge lookup and consumption require network, wallet and
nonce. The Sui personal message already names mainnet. Never submit a
transaction for referral enrollment. Each confirmed buyer retains the first
referrer for 30 days. Link opens are account-wide estimates.

## Enabling another network later

1. Keep the initial Sui enrollment as the v1 account anchor. To attach a new
   wallet, require both the original signer and the new signer to approve the
   same single-use link intent with domain, code, network, address and expiry.
   Consume both proofs and insert the mapping atomically. Reject conflicting
   assignments. No wallet attachment endpoint is exposed today.
2. Add the network's canonical address validation, signed message encoding,
   verification and wallet UI. Preserve case where required. Resolve by code
   and target network. Reject missing destinations and self-referrals. Never
   infer that two similar addresses belong to the same user.
3. Once all writers use the composite buyer key, promote nftree_network_buyer
   to the primary key in a migration and replace the legacy Sui-only buyer
   format check with network-specific checks. This release retains those
   constraints so rollback to the original Sui function remains possible.
4. For eligible new official sales, use 400 basis points. Exclude legacy pools
   and secondary sales. Verify the finalized event against the approved
   contract, sale, buyer, attribution at purchase, asset, recipient and amount
   before recording it. Persist the attribution snapshot at checkout first.
   Deduplicate by network, transaction and event index. Display exact atomic
   amounts grouped by network, asset and decimals. Never trust browser payout
   claims. This release has no settlement writer or payment authority.

## Release checks on NFTree.net only

Verify that the existing link resolves with or without the Sui network field.
Check rejection of other networks, replay and self-referrals. Verify signed
dashboard retrieval, the original URL, active counts and verified wallet on
both referral panels. Confirm the legacy mint and Garden Battles routes load.
Do not perform purchases or transfer NFTs.
