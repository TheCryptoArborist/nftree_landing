-- The existing immutable code identifies the account. Keep wallet as its
-- original Sui proof anchor for v1 links and older function versions.
CREATE TABLE nftree_referral_wallets (
  code text NOT NULL REFERENCES nftree_affiliates(code),
  network text NOT NULL CHECK (network ~ '^[a-z0-9-]+:[a-zA-Z0-9_-]+$'),
  address text NOT NULL CHECK (length(address) BETWEEN 1 AND 256),
  verified_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (network, address),
  UNIQUE (code, network),
  UNIQUE (code, network, address),
  CHECK (network <> 'sui:mainnet' OR address ~ '^0x[a-f0-9]{64}$')
);

-- Cover registrations from either function version during rollout or rollback.
CREATE FUNCTION nftree_bind_sui_wallet() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO nftree_referral_wallets(code, network, address, verified_at)
  VALUES (NEW.code, 'sui:mainnet', NEW.wallet, NEW.registered_at);
  RETURN NEW;
END;
$$;
CREATE TRIGGER nftree_bind_sui_registration AFTER INSERT ON nftree_affiliates
  FOR EACH ROW EXECUTE FUNCTION nftree_bind_sui_wallet();
INSERT INTO nftree_referral_wallets(code, network, address, verified_at)
  SELECT code, 'sui:mainnet', wallet, registered_at FROM nftree_affiliates
  ON CONFLICT (network,address) DO NOTHING;

ALTER TABLE nftree_affiliate_challenges
  ADD COLUMN network text NOT NULL DEFAULT 'sui:mainnet';
ALTER TABLE nftree_attribution
  ADD COLUMN network text NOT NULL DEFAULT 'sui:mainnet';
-- Keep the old buyer key for rollback while only Sui is enabled.
CREATE UNIQUE INDEX nftree_network_buyer ON nftree_attribution(network,buyer);

-- Reserved for finalized, independently verified commission events. No
-- browser write path. Never sum native amounts across networks or assets.
CREATE TABLE nftree_referral_commissions (
  network text NOT NULL,
  transaction_id text NOT NULL CHECK (length(transaction_id) > 0),
  event_index integer NOT NULL CHECK (event_index >= 0),
  code text NOT NULL,
  recipient text NOT NULL,
  asset text NOT NULL CHECK (length(asset) > 0),
  decimals smallint NOT NULL CHECK (decimals BETWEEN 0 AND 255),
  amount_atomic numeric(78,0) NOT NULL CHECK (amount_atomic > 0 AND amount_atomic <> 'NaN'::numeric),
  settled_at timestamptz NOT NULL,
  PRIMARY KEY(network,transaction_id,event_index),
  FOREIGN KEY (code,network,recipient) REFERENCES nftree_referral_wallets(code,network,address)
);
CREATE INDEX nftree_commissions_by_account ON nftree_referral_commissions(code,network,asset);
