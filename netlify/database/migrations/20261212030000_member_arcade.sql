ALTER TABLE tree_members ADD COLUMN arcade jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(arcade)='array' AND jsonb_array_length(arcade)<=5);
