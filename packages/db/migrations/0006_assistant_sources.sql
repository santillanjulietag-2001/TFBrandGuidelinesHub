CREATE TABLE assistant_sources (
  id text PRIMARY KEY NOT NULL,
  name text NOT NULL,
  storage_key text NOT NULL UNIQUE,
  original_name text NOT NULL,
  content_type text NOT NULL,
  size_bytes integer NOT NULL,
  text_content text NOT NULL,
  created_at integer NOT NULL
);
