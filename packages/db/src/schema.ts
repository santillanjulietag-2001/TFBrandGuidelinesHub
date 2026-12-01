import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Internal key-value rows for the prototype.
 * Table and column names are the contract a future PostgreSQL schema must keep.
 */
export const appMeta = sqliteTable("app_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("Member"),
  team: text("team").notNull().default("Brand"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const brands = sqliteTable("brands", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  isSample: integer("is_sample", { mode: "boolean" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const subBrands = sqliteTable("sub_brands", {
  id: text("id").primaryKey(),
  brandId: text("brand_id")
    .notNull()
    .references(() => brands.id),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const categories = sqliteTable("categories", {
  id: text("id").primaryKey(),
  brandId: text("brand_id")
    .notNull()
    .references(() => brands.id),
  parentId: text("parent_id"),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description").notNull(),
  icon: text("icon").notNull(),
  sortOrder: integer("sort_order").notNull(),
  visibility: text("visibility").notNull(),
  cover: text("cover").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const assets = sqliteTable("assets", {
  id: text("id").primaryKey(),
  brandId: text("brand_id")
    .notNull()
    .references(() => brands.id),
  subBrandId: text("sub_brand_id").references(() => subBrands.id),
  categoryId: text("category_id").references(() => categories.id),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description").notNull(),
  usageInstructions: text("usage_instructions").notNull(),
  status: text("status").notNull(),
  includeInSimplified: integer("include_in_simplified", { mode: "boolean" }).notNull(),
  featured: integer("featured", { mode: "boolean" }).notNull(),
  createdBy: text("created_by")
    .notNull()
    .references(() => users.id),
  creator: text("creator").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  details: text("details").notNull(),
});

export const assetFiles = sqliteTable("asset_files", {
  id: text("id").primaryKey(),
  assetId: text("asset_id")
    .notNull()
    .unique()
    .references(() => assets.id),
  storageKey: text("storage_key").notNull().unique(),
  originalName: text("original_name").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  checksumSha256: text("checksum_sha256").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const tags = sqliteTable("tags", {
  id: text("id").primaryKey(),
  brandId: text("brand_id")
    .notNull()
    .references(() => brands.id),
  name: text("name").notNull(),
});

export const assistantFaqs = sqliteTable("assistant_faqs", {
  id: text("id").primaryKey(),
  question: text("question").notNull(),
  sortOrder: integer("sort_order").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const assistantAsks = sqliteTable("assistant_asks", {
  id: text("id").primaryKey(),
  question: text("question").notNull(),
  origin: text("origin").notNull(),
  faqId: text("faq_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const assistantSources = sqliteTable("assistant_sources", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  storageKey: text("storage_key").notNull().unique(),
  originalName: text("original_name").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  textContent: text("text_content").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const guidelinePages = sqliteTable("guideline_pages", {
  categoryId: text("category_id")
    .primaryKey()
    .references(() => categories.id),
  document: text("document").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const assetTags = sqliteTable("asset_tags", {
  assetId: text("asset_id")
    .notNull()
    .references(() => assets.id),
  tagId: text("tag_id")
    .notNull()
    .references(() => tags.id),
});

export const simplifiedVersions = sqliteTable("simplified_versions", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  token: text("token").notNull().unique(),
  expiresOn: text("expires_on").notNull(),
  assetIds: text("asset_ids").notNull(),
  recipients: text("recipients").notNull(),
  createdBy: text("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const accessRequests = sqliteTable("access_requests", {
  id: text("id").primaryKey(),
  versionId: text("version_id"),
  versionName: text("version_name").notNull(),
  expiresOn: text("expires_on").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  note: text("note").notNull(),
  status: text("status").notNull(),
  declineReason: text("decline_reason").notNull().default(""),
  batchId: text("batch_id").notNull().default(""),
  submittedBy: text("submitted_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const accessPasses = sqliteTable("access_passes", {
  tokenHash: text("token_hash").primaryKey(),
  requestId: text("request_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const collaborationNotes = sqliteTable("collaboration_notes", {
  id: text("id").primaryKey(),
  brandId: text("brand_id")
    .notNull()
    .references(() => brands.id),
  authorId: text("author_id")
    .notNull()
    .references(() => users.id),
  body: text("body").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  categoryId: text("category_id").notNull().default(""),
  assigneeId: text("assignee_id").references(() => users.id),
  status: text("status").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  resolvedBy: text("resolved_by").references(() => users.id),
});

export const collaborationMentions = sqliteTable("collaboration_mentions", {
  id: text("id").primaryKey(),
  noteId: text("note_id")
    .notNull()
    .references(() => collaborationNotes.id),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
});

export const collaborationReads = sqliteTable("collaboration_reads", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  noteId: text("note_id")
    .notNull()
    .references(() => collaborationNotes.id),
  readAt: integer("read_at", { mode: "timestamp_ms" }).notNull(),
});
