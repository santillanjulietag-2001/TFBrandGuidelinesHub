CREATE TABLE assistant_faqs (
  id text PRIMARY KEY NOT NULL,
  question text NOT NULL,
  sort_order integer NOT NULL,
  created_at integer NOT NULL
);

CREATE TABLE assistant_asks (
  id text PRIMARY KEY NOT NULL,
  question text NOT NULL,
  origin text NOT NULL CHECK (origin IN ('faq', 'typed')),
  faq_id text,
  created_at integer NOT NULL
);
