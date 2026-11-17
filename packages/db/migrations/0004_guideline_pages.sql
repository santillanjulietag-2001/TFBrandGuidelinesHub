CREATE TABLE guideline_pages (
  category_id text PRIMARY KEY NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  document text NOT NULL,
  updated_at integer NOT NULL
);
