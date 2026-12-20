-- Additive installation. Stop on contention or a pre-existing conflicting object.
DO $creator_names$
BEGIN
PERFORM set_config('lock_timeout','2s',true);
CREATE TABLE public.nftree_referral_names (
  name text COLLATE "C" NOT NULL CHECK (name ~ '^[A-Za-z][A-Za-z0-9]{2,23}$'),
  name_key text COLLATE "C" GENERATED ALWAYS AS (lower(name)) STORED PRIMARY KEY,
  code text UNIQUE NOT NULL REFERENCES public.nftree_affiliates(code),
  claimed_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.nftree_referral_names FROM PUBLIC;
CREATE FUNCTION public.nftree_keep_referral_names() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Claimed names cannot be changed or reassigned';
END;
$$;
CREATE TRIGGER nftree_keep_names BEFORE UPDATE OR DELETE OR TRUNCATE
  ON public.nftree_referral_names FOR EACH STATEMENT
  EXECUTE FUNCTION public.nftree_keep_referral_names();
END;
$creator_names$;
