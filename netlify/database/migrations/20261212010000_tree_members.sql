CREATE TABLE tree_members (
  owner TEXT PRIMARY KEY CHECK (owner ~ '^0x[0-9a-f]{64}$'),
  nickname TEXT CHECK (char_length(nickname) BETWEEN 2 AND 24),
  avatar TEXT NOT NULL DEFAULT '' CHECK (avatar='' OR avatar ~ '^0x[0-9a-f]{64}$'),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0)
);
CREATE UNIQUE INDEX tree_member_names ON tree_members(lower(nickname)) WHERE nickname IS NOT NULL;
