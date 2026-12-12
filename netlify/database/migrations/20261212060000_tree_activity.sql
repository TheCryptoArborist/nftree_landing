-- Earlier registrations have an order but no reliable date.
ALTER TABLE tree_members ADD COLUMN activity boolean NOT NULL DEFAULT false,
 ADD COLUMN joined_on date;
ALTER TABLE tree_members ALTER COLUMN joined_on SET DEFAULT ((now() AT TIME ZONE 'UTC')::date);
