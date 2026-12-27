-- Only the signed Community leave path sets nickname to NULL.
ALTER TABLE public.tree_members ADD COLUMN left_at timestamptz;

-- Legacy departures have no known date. Never infer departure from joined_on.
UPDATE public.tree_members SET left_at = clock_timestamp() WHERE nickname IS NULL;

CREATE FUNCTION public.tree_members_mark_departure() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.nickname IS NOT NULL THEN
    NEW.left_at := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.nickname IS NOT NULL THEN
    NEW.left_at := clock_timestamp();
  ELSE
    NEW.left_at := OLD.left_at;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER tree_members_departure BEFORE INSERT OR UPDATE ON public.tree_members
  FOR EACH ROW EXECUTE FUNCTION public.tree_members_mark_departure();

ALTER TABLE public.tree_members ADD CONSTRAINT tree_members_departure_state
  CHECK ((nickname IS NULL) = (left_at IS NOT NULL));
CREATE INDEX tree_members_departures ON public.tree_members(left_at) WHERE nickname IS NULL;

CREATE FUNCTION public.tree_purge_departed_members() RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
SET lock_timeout = '2s' AS $$
DECLARE removed integer;
BEGIN
  -- Serialize against rejoining, parallel sweeps and schema changes.
  LOCK TABLE public.tree_members IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM pg_constraint WHERE contype='f'
             AND confrelid='public.tree_members'::regclass AND confdeltype IN ('c','n','d'))
     OR EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.tree_members'::regclass
                AND NOT tgisinternal AND (tgtype::integer & 8) <> 0)
     OR EXISTS (SELECT FROM pg_rewrite WHERE ev_class='public.tree_members'::regclass
                AND ev_type='4')
     OR EXISTS (SELECT FROM pg_inherits WHERE inhparent='public.tree_members'::regclass)
  THEN
    RAISE EXCEPTION 'Review Community delete dependencies before resuming retention';
  END IF;
  DELETE FROM ONLY public.tree_members
    WHERE nickname IS NULL AND left_at <= statement_timestamp() - interval '720 hours';
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END;
$$;
REVOKE ALL ON FUNCTION public.tree_purge_departed_members() FROM PUBLIC;
