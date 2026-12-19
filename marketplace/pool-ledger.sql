-- Candidate for isolated checkout tests only. No live migration or launch anchor.
CREATE TABLE nftree_pool_reviews (
 digest text PRIMARY KEY, nonce text UNIQUE NOT NULL, buyer text NOT NULL, pool_id text NOT NULL,
 network text NOT NULL DEFAULT 'sui:mainnet' CHECK(network='sui:mainnet'),
 code text, recipient text, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 proof text, accepted_at timestamptz,
 CHECK ((proof IS NULL)=(accepted_at IS NULL)),
 CHECK ((code IS NULL)=(recipient IS NULL)), CHECK(recipient<>buyer),
 CHECK (accepted_at IS NULL OR accepted_at BETWEEN created_at AND expires_at),
 FOREIGN KEY(code,network,recipient) REFERENCES nftree_referral_wallets(code,network,address)
);
CREATE TABLE nftree_pool_receipts (
 digest text PRIMARY KEY REFERENCES nftree_pool_reviews(digest),
 item text NOT NULL UNIQUE, coin text NOT NULL UNIQUE, sale jsonb NOT NULL,
 payment_digest text UNIQUE, settled_at timestamptz,
 CHECK ((payment_digest IS NULL)=(settled_at IS NULL))
);
-- Both channels must compete for the same original ID, even concurrently.
CREATE TABLE nftree_sold_originals(item text PRIMARY KEY);
INSERT INTO nftree_sold_originals SELECT item FROM nftree_primary_receipts;
CREATE FUNCTION nftree_claim_original() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO nftree_sold_originals VALUES(NEW.item);
 RETURN NEW;
END $$;
CREATE TRIGGER nftree_claim_pool AFTER INSERT ON nftree_pool_receipts
 FOR EACH ROW EXECUTE FUNCTION nftree_claim_original();
CREATE TRIGGER nftree_claim_selected AFTER INSERT ON nftree_primary_receipts
 FOR EACH ROW EXECUTE FUNCTION nftree_claim_original();
