-- Independent of the historic partner program. No payment authority.
CREATE TABLE nftree_affiliates (
  code text PRIMARY KEY CHECK (code ~ '^[a-f0-9]{64}$'),
  wallet text UNIQUE NOT NULL CHECK (wallet ~ '^0x[a-f0-9]{64}$'),
  registered_at timestamptz NOT NULL DEFAULT now(),
  opens bigint NOT NULL DEFAULT 0
);
CREATE TABLE nftree_attribution (
  buyer text PRIMARY KEY CHECK (buyer ~ '^0x[a-f0-9]{64}$'),
  code text NOT NULL REFERENCES nftree_affiliates(code),
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX nftree_active_by_code ON nftree_attribution(code, expires_at);
CREATE TABLE nftree_affiliate_challenges (
  nonce text PRIMARY KEY,
  wallet text NOT NULL,
  purpose text NOT NULL,
  code text,
  message text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX nftree_affiliate_expiry ON nftree_affiliate_challenges(expires_at);
CREATE TABLE nftree_affiliate_limits (
  bucket text PRIMARY KEY,
  hits integer NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX nftree_limit_expiry ON nftree_affiliate_limits(expires_at);
