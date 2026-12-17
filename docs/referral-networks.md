# NFTree referral networks

## Permanent buyer referrals

The original Sui wallet is the buyer account identifier. A buyer can shop
directly until they opt in. Opening a referral URL, registering to earn a
commission, signing a review or connecting a wallet cannot enroll a buyer.
The affiliate code and payout address stay independent of buyer membership.
The 4% applies to eligible official sales only. Payments stay disabled.

On the homepage or marketplace, open an invitation and confirm the permanent
choice in the browser and Sui wallet. A buyer with an existing 30-day agreement
can use View dashboard to sign permanent terms for the same referrer. Temporary
agreements expire as originally promised. A conflicting invitation must wait
until expiry. An old confirmation signature cannot authorize permanent terms.

From the original wallet dashboard, enter a second Sui address and sign the
link request. Reconnect with that wallet in the same tab and sign the identical
request within five minutes. Dismissing the prompt hides it locally until the
server challenge expires. No private keys or signatures enter browser storage.
The account and its linked wallets share a single immutable referral code.
Linking grants no wallet access. Separate bound accounts cannot merge. A
buyer with an unlinked address cannot be reliably identified as the same person.

The database rejects changes to permanent rows and payout destinations, even
through ordinary administrative writes. A privileged database owner could
alter the schema. This is application and database enforcement, not an
on-chain guarantee. Protect owner access and retain signed proof records.
No admin override is exposed.

## Release and rollback

Use the exact Git subject Bind verified NFTree buyer wallets permanently for
the official production build. The site guard runs 59 inventory checks, 24
buyer checks and 27 isolated PostgreSQL integration checks. The disposable
database uses generated identities and synthetic orders. The order guard and
v2 signer code in the fixture remain separate from the disabled production
checkout. Require the permanent binding order trigger before enabling issuance.
Never point the checks at production storage. Review migration timing before
publishing. The migration freezes temporary writes, including from older
clients. If rollback is necessary keep payments and legacy confirmation off,
retain the new tables and deploy a compatible reader. Never drop bindings.

## Enabling another network later

1. Keep the initial Sui enrollment as the v1 account anchor. To attach a new
   wallet, require both the original signer and the new signer to approve the
   same single-use link intent with domain, code, network, address and expiry.
   Verify both proofs before inserting the mapping. Reject conflicting
   assignments. Only Sui buyer linking is enabled.
2. Add the network's canonical address validation, signed message encoding,
   verification and wallet UI. Preserve case where required. Resolve by code
   and target network. Reject missing destinations and self-referrals. Never
   infer that two similar addresses belong to the same user.
3. Extend the Sui-only check on nftree_buyer_bindings for the approved
   network. Keep the composite network and address keys and original account
   reference. Require verified affiliate payout routing on that network.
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
