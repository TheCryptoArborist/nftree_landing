CREATE TABLE nftree_collector_profiles (
  owner TEXT PRIMARY KEY CHECK (owner ~ '^0x[0-9a-f]{64}$'),
  profile JSONB NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
