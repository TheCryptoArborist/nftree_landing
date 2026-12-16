-- A signed review is neither a payment nor a commission.
ALTER TABLE nftree_affiliate_challenges ADD COLUMN review jsonb;
CREATE TABLE nftree_primary_reviews (
  nonce text PRIMARY KEY CHECK (nonce ~ '^[a-f0-9]{64}$'),
  buyer text NOT NULL CHECK (buyer ~ '^0x[a-f0-9]{64}$'),
  network text NOT NULL CHECK (network='sui:mainnet'),
  code text REFERENCES nftree_affiliates(code),
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '2 minutes')
);
CREATE INDEX nftree_review_expiry ON nftree_primary_reviews(expires_at);

CREATE TABLE nftree_primary_receipts (
  nonce text PRIMARY KEY REFERENCES nftree_primary_reviews(nonce),
  listing text NOT NULL UNIQUE,
  item text NOT NULL UNIQUE,
  digest text NOT NULL,
  event_index integer NOT NULL CHECK (event_index >= 0),
  settled_at timestamptz NOT NULL,
  UNIQUE(digest,event_index)
);
