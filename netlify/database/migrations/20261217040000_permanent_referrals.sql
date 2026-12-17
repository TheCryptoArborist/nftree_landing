-- Earlier proofs explicitly said 30 days. Never extend them by migration.
-- A root is a self-referencing wallet. All additional wallets must inherit
-- that root's exact code. Account membership never grants payment authority.
CREATE TABLE nftree_buyer_bindings (
  network text NOT NULL CHECK(network='sui:mainnet'),
  buyer text NOT NULL CHECK(buyer ~ '^0x[a-f0-9]{64}$'),
  root_network text NOT NULL,
  root_wallet text NOT NULL,
  code text NOT NULL,
  recipient text NOT NULL,
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  nonce text UNIQUE NOT NULL CHECK(nonce ~ '^[a-f0-9]{64}$'),
  message text NOT NULL,
  buyer_signature text NOT NULL,
  root_signature text,
  PRIMARY KEY(network,buyer),
  UNIQUE(network,buyer,code),
  FOREIGN KEY(root_network,root_wallet,code) REFERENCES nftree_buyer_bindings(network,buyer,code),
  FOREIGN KEY(code,network,recipient) REFERENCES nftree_referral_wallets(code,network,address),
  CHECK(buyer<>recipient),
  CHECK((network=root_network AND buyer=root_wallet) = (root_signature IS NULL))
);
CREATE INDEX nftree_buyer_group ON nftree_buyer_bindings(root_network,root_wallet);
CREATE INDEX nftree_bound_code ON nftree_buyer_bindings(code,network);

CREATE FUNCTION nftree_binding_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' OR TG_TABLE_NAME <> 'nftree_buyer_bindings' THEN
    RAISE EXCEPTION 'Permanent referral records are immutable';
  END IF;
  IF EXISTS (SELECT FROM nftree_attribution t WHERE t.network=NEW.network
    AND t.buyer=NEW.buyer AND t.expires_at>now() AND t.code<>NEW.code)
    OR (NEW.root_signature IS NOT NULL AND NOT EXISTS (
      SELECT FROM nftree_buyer_bindings b WHERE b.network=NEW.root_network
        AND b.buyer=NEW.root_wallet AND b.root_signature IS NULL AND b.code=NEW.code))
  THEN RAISE EXCEPTION 'Conflicting referral' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER nftree_guard_binding BEFORE INSERT OR UPDATE OR DELETE ON nftree_buyer_bindings
  FOR EACH ROW EXECUTE FUNCTION nftree_binding_guard();
CREATE TRIGGER nftree_no_binding_truncate BEFORE TRUNCATE ON nftree_buyer_bindings
  FOR EACH STATEMENT EXECUTE FUNCTION nftree_binding_guard();
-- Stop older writers from creating competing temporary relationships.
CREATE TRIGGER nftree_freeze_temporary BEFORE INSERT OR UPDATE OR DELETE ON nftree_attribution
  FOR EACH STATEMENT EXECUTE FUNCTION nftree_binding_guard();
CREATE TRIGGER nftree_fixed_recipients BEFORE UPDATE OR DELETE ON nftree_referral_wallets
  FOR EACH ROW EXECUTE FUNCTION nftree_binding_guard();
CREATE TRIGGER nftree_fixed_anchor BEFORE UPDATE OF wallet,code OR DELETE ON nftree_affiliates
  FOR EACH ROW EXECUTE FUNCTION nftree_binding_guard();

CREATE VIEW nftree_effective_bindings AS
 SELECT network,buyer,code,confirmed_at,NULL::timestamptz AS expires_at,true AS permanent,
   root_network,root_wallet FROM nftree_buyer_bindings
 UNION ALL
 SELECT network,buyer,code,confirmed_at,expires_at,false,network,buyer FROM nftree_attribution t
 WHERE expires_at>now() AND NOT EXISTS (SELECT FROM nftree_buyer_bindings b
   WHERE b.network=t.network AND b.buyer=t.buyer);
ALTER TABLE nftree_affiliate_challenges ADD COLUMN root_signature text;

-- The isolated settlement candidate includes the order guard. Production
-- has no orders yet. Require the same trigger before enabling issuance.
DO $$
BEGIN
  IF to_regprocedure('nftree_guard_active_order()') IS NOT NULL THEN
    CREATE TRIGGER nftree_freeze_permanent BEFORE INSERT ON nftree_buyer_bindings
      FOR EACH ROW EXECUTE FUNCTION nftree_guard_active_order();
  END IF;
END;
$$;
