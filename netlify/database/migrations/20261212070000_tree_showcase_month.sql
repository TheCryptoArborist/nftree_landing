ALTER TABLE tree_members ADD COLUMN showcase_month text NOT NULL DEFAULT ''
 CHECK (showcase_month='' OR (avatar<>'' AND nickname IS NOT NULL AND showcase_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'));
