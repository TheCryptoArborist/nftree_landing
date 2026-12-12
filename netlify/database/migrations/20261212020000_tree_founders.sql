-- Early profiles predate ordering. Reserve their places as a cohort.
ALTER TABLE tree_members ADD COLUMN join_order integer NOT NULL DEFAULT 0 CHECK (join_order >= 0);
CREATE UNIQUE INDEX tree_members_join_order ON tree_members(join_order) WHERE join_order > 0;
CREATE TABLE tree_registration_count (
  singleton boolean PRIMARY KEY CHECK (singleton),
  registrations integer NOT NULL CHECK (registrations BETWEEN 0 AND 2147483647)
);
INSERT INTO tree_registration_count SELECT true, count(*) FROM tree_members;
-- AFTER INSERT skips ON CONFLICT DO NOTHING. A transactional counter avoids
-- sequence gaps on rollback and serializes simultaneous successful joins.
CREATE FUNCTION assign_tree_join_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE position_number integer;
BEGIN
  UPDATE tree_registration_count SET registrations = registrations + 1
    WHERE singleton RETURNING registrations INTO STRICT position_number;
  UPDATE tree_members SET join_order = position_number WHERE owner = NEW.owner;
  RETURN NULL;
END;
$$;
CREATE TRIGGER tree_join_order AFTER INSERT ON tree_members
  FOR EACH ROW EXECUTE FUNCTION assign_tree_join_order();
