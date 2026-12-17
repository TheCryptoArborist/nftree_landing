-- No funds, private keys or authorization grants.
CREATE TABLE nftree_payout_evidence (
  nonce text PRIMARY KEY CHECK (nonce ~ '^[a-f0-9]{64}$'),
  wallet text NOT NULL CHECK (wallet ~ '^0x[a-f0-9]{64}$'),
  role_id smallint NOT NULL CHECK(role_id BETWEEN 0 AND 3),
  message text NOT NULL, signature text NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL CHECK(verified_at < expires_at)
);
CREATE INDEX nftree_evidence_history ON nftree_payout_evidence(wallet,verified_at DESC);
-- Each row is explicitly seeded from an independently verified anchor.
CREATE TABLE nftree_settlement_cursor (
  chain_id text NOT NULL, package_id text NOT NULL, market_id text NOT NULL,
  sequence bigint NOT NULL CHECK(sequence>=0), digest text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  failures integer NOT NULL DEFAULT 0, last_failure timestamptz,
  PRIMARY KEY(chain_id,package_id,market_id)
);
