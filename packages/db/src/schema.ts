import { sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Internal key-value rows for the prototype.
 * Table and column names are the contract a future PostgreSQL schema must keep.
 * Brand content does not belong in this table.
 */
export const appMeta = sqliteTable("app_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
