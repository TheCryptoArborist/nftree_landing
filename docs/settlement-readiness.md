# NFTree payment readiness

This release adds a wallet proof page and prepares private service code. Payments remain disabled. No signing service or checkpoint job starts with the website. No contract code or payout address changes.

## Verify wallets after publication

1. Open Inventory → Payout wallets on NFTree.net or visit https://nftree.net/marketplace/payouts/ directly.
2. Each holder connects the matching Sui account for Tree Treasury, Tree Fund donation, Developer 1 or Developer 2. Check the complete address against the independently agreed payout list.
3. Sign only the NFTree.net personal message identifying that role, wallet, expiry and one-time nonce. Reject requests for transactions, keys or recovery phrases. This costs no gas. The database retains the signed message, signature, address and verification time.
4. The admin connects separately and signs a request to read dates. Confirm four dates before proceeding. A date proves past control only. Recheck after any suspected compromise. This proof grants no spending rights and cannot replace the future on-chain confirm_keys calls by all four wallets for the reviewed key generation.

## Proposed production build

Use the reviewed commit with subject `Prepare NFTree payout verification and settlement monitoring` on main only after approval. The production builder for NFTree.net gates 59 inventory checks, 24 buyer checks, 44 Move tests and 44 checkout integration checks. All 171 are pending for this release. Synthetic keys and a disposable PostgreSQL instance exercise the signer logic and simulated checkpoints. Live TLS, provider compatibility, actual wallet control and key independence require separate verification.

Confirm deployment commit and migration `20261217060000_market_readiness.sql`. It adds payout evidence and an empty settlement cursor table. Verify the payout page and disabled checkout on NFTree.net. Do not seed a cursor or activate payments. On rollback preserve both tables, all prior orders and permanent referral records.

## Before any future activation

- Require independent review of the exact contract, source, custody history, listing IDs and market manifest. Preserve the existing collection and TradePort listings. Mainnet actions and spending require separate approval.
- Provision two independent operators with separate Ed25519 signing hardware or managed keys, read-only database credentials, Sui providers and certificate chains. Keep keys outside Netlify and the browser. Each operator pins the reviewed manifest and calls signerServer with its role, database pool, client and raw Ed25519 signing adapter. Restrict access to the authorized order service using mutual TLS and SHA-256 certificate pins. Start neither listener in this release.
- In a separately reviewed release, configure signerClients with distinct HTTPS origins and pins. A request carries only a 64-character order nonce. Each signer checks all four proofs and reconstructs the committed order. Disable issuance on any mismatch or suspected key loss.
- Confirm two independently operated, archival Sui providers agree on the chain and checkpoint immediately preceding the first possible sale. Record that trusted sequence and digest for the exact chain, package and market. Require a second operator to review the anchor. Do not start at the latest checkpoint if earlier sales are possible.
- Run advanceCheckpoint one checkpoint at a time with a restricted database connection and both providers. Repeat on advancement, back off at the tip and alert on errors, growing lag or a stalled cursor. Halt issuance during unresolved divergence. Investigate the last agreed checkpoint and replay from there without skipping an event. Receipts and commissions are idempotent. The monitor compares provider evidence and does not independently validate validator quorum signatures.
- Arrange monitoring, retention, certificate rotation and incident response before enabling checkout. No hosting, key management or RPC services were ordered. Their costs remain unknown until providers and existing allowances are verified.
