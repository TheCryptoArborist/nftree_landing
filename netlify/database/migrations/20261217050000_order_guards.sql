-- A reservation never credits a sale. Keep failed attempts until expiry.
CREATE TABLE nftree_primary_orders (
  nonce text PRIMARY KEY REFERENCES nftree_primary_reviews(nonce),
  buyer text NOT NULL,
  listing text NOT NULL,
  generation numeric(20,0) NOT NULL,
  issued_ms bigint NOT NULL,
  expires_ms bigint NOT NULL,
  payload_hash text NOT NULL CHECK (payload_hash ~ '^[a-f0-9]{64}$'),
  buyer_proof text NOT NULL,
  signature text,
  counter_signature text,
  CHECK ((signature IS NULL) = (counter_signature IS NULL)),
  CHECK (expires_ms > issued_ms AND expires_ms - issued_ms <= 120000)
);
CREATE INDEX nftree_order_buyer ON nftree_primary_orders(buyer,expires_ms);
CREATE INDEX nftree_order_listing ON nftree_primary_orders(listing,expires_ms);

-- A concurrent confirmation must wait for issuance, including when no
-- previous attribution row exists. Server issuance takes this same lock.
CREATE FUNCTION nftree_guard_active_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  who text;
BEGIN
  IF TG_OP = 'DELETE' THEN who := OLD.buyer; ELSE who := NEW.buyer; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.buyer,NEW.network) IS DISTINCT FROM (OLD.buyer,OLD.network) THEN
    RAISE EXCEPTION 'Cannot move attribution';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('primary/buyer/' || who,0));
  IF EXISTS (SELECT 1 FROM nftree_primary_orders WHERE buyer=who
    AND expires_ms > extract(epoch FROM clock_timestamp())*1000) THEN
    RAISE EXCEPTION 'Active sale review' USING ERRCODE='P0409';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER nftree_freeze_attribution BEFORE INSERT OR UPDATE OR DELETE ON nftree_attribution
  FOR EACH ROW EXECUTE FUNCTION nftree_guard_active_order();

-- Permanent referrals shipped before this table. Both first-time binding and
-- additional wallets take the same per-buyer lock as order issuance.
CREATE TRIGGER nftree_freeze_permanent BEFORE INSERT ON nftree_buyer_bindings
  FOR EACH ROW EXECUTE FUNCTION nftree_guard_active_order();
