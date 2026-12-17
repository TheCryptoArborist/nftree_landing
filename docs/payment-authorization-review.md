# NFTree official Sui checkout security review

**Decision — keep payments disabled.** This source review covers the unpublished
companion contract and the proposed authorization release based on 355fe11.
It does not certify a deployed package or establish control of any address.
No live sale, migration, delisting, wallet signature or inventory change was
part of the review.

## Scope and findings

The reviewed package is `contracts/primary` Git tree
`67d7a6433a6d11e166c85ea4aeb76f65d86d2182`, including the Move source,
test helpers, vectors and dependency lock. The companion source is unchanged.
The original collection, legacy purchase pools, TradePort, community royalty
policy and tree-token.xyz are outside this change.

| Priority | Finding and disposition |
|---|---|
| High | The previous website still encoded single-key v1 orders while the contract required two v2 signatures. The candidate uses the same Move field order and domain on the server and in the wallet. The build checks now import the candidate directly. Confirm interoperability in the pinned VM before activation. |
| High | The reservation trigger in the original isolated setup depended on schema installation order. The new migration follows permanent enrollment and installs the buyer lock on both enrollment paths. If the migration fails, keep issuance disabled. |
| High | Permanent attribution previously relied on database rows alone at issuance. Each signer now reconstructs and verifies permanent enrollment and both signatures on linked wallets. Historical temporary agreements still rely on the validated attribution table until expiry. Protect the database against unauthorized deletion or rollback. A missing row cannot independently prove that a wallet has never enrolled. |
| High, open | Two independently controlled signers are required. The contract trusts their agreement on referral eligibility. A compromised pair could omit or redirect a referral. Neither signer service is provisioned. Pin deployment identity, mainnet chain identifier, package, market, generation, independent keys and eligible originals in reviewed releases. Separate operators, credentials and access to evidence. Require incident response and rotation exercises. |
| High, open | No authenticated checkpoint consumer or recovery cursor is running. The receipt verifier checks the pinned provider, transaction success, sale, authorizations, delivery and payout events, then records the receipt and commission atomically. Require trusted finality, durable retry, key history and quarantine of conflicts before enabling payments. |
| High, open | A provenance hash cannot establish ownership, unsold status or release rights. Keep #799, #1020 and #1027 off the official catalog until full history, kiosk authority, transfer policy, current listing, custody and owner authorization are independently verified. Never advertise an active TradePort listing as available in-house. |
| Medium, open | Database, browser and Sui clocks may differ. An expired reservation can outlive a wall-clock estimate on a lagging chain. Confirm chain time, finality and order expiry before accepting an overlapping authorization or a new binding during recovery. Require gas simulation, transaction summary, explicit buyer approval and wallet change handling before adding any submission path. |

## Contract inspection

- Setup shares a paused market, with no approved inventory or signing keys.
  Administrative functions require the capability and the fixed sender. Verify
  actual control of the admin and upgrade capabilities before any publication.
- Rotation requires a paused market and proofs for two distinct keys. It clears
  the four payout confirmations. Pausing advances the generation, invalidating
  old approvals and orders. A pause alone retains confirmations for the same
  key pair. Rotate before reopening after suspected compromise.
- Inventory admission requires two signatures over the market, generation,
  object, class, evidence, sequence and time bounds. Listing consumes the
  approval, checks the original collection type and excludes #221. Cancellation
  returns the item to the configured admin and requires fresh approval to relist.
  Completed sales retain their admission marker within this market.
- Repricing increments the listing revision. Each purchase requires the exact
  price, current revision, two signatures, buyer, expiry of at most 120 seconds,
  and unused nonce. A sale consumes the listing. The Move call splits a single
  SUI coin, destroys the zero remainder, and transfers the original NFT to
  the sender. An abort rolls back the call. Network gas remains separate.
- Prices must be positive multiples of 200 MIST. Fixed sales require 25 SUI.
  The four constants in the Move source and the browser allocation module
  match section 6 of the handoff. Only the dynamic referral leg changes by buyer.
  The contract rejects a recipient equal to the buyer. It cannot identify
  common ownership of unrelated wallets.
- The original purchase pools remain separate. No new royalty, fee or pool
  withdrawal is introduced. A Treasury allocation does not prove a buyback,
  and a reserve allocation does not prove a completed donation.

| For a 25 SUI sale | Referred | Direct |
|---|---:|---:|
| Tree Treasury | 20 | 20 |
| Tree Fund donation | 1.25 | 1.25 |
| Referral | 1 | 0 |
| Project dev fee | 2.75 | 3.75 |
| Each developer, included above | 1.375 | 1.875 |
| Total before gas | 25 | 25 |

## Release controls and verification

The production manifest, server signers and wallet pins are all null. The
authorization endpoint returns a denial before accessing the database.
The purchase review and consent are distinct personal messages. In the
synthetic integration flow the API accepts only the wallet, network, action,
nonce and consent. Each signer reconstructs the order from the committed
reservation. The response contains signatures and timing only. The wallet
rebuilds an unsigned two-command draft using locally pinned identifiers.
There is no new transaction signing or submission function.

The proposed NFTree.net production build uses the exact subject
`Integrate disabled NFTree payment authorization`. Its 161 planned checks
comprise 44 Move VM cases, 34 isolated PostgreSQL and authorization cases,
59 inventory checks and 24 buyer checks. These are pending. The fixture
uses a private socket, generated identities, synthetic transaction evidence
and no live funds. A successful run cannot establish production key control,
real provider compatibility, provenance or real-world gas costs.

On approval, the deployment adds an empty reservation table and triggers.
Confirm the release hash and migration, verify disabled authorization and
an empty official catalog on NFTree.net, and inspect both referral panels.
Do not test with a purchase. Keep the table on rollback and retain all
existing permanent bindings. Require independent review of the exact release
and explicit owner approval before any mainnet or custody action.
