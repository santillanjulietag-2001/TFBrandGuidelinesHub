import { z } from "zod";

/**
 * Contract shared by the API and the web app.
 * Driver names stay explicit so a future PostgreSQL or S3 adapter can be added
 * beside the current ones without changing this response shape.
 */
export const healthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.literal("tfhub-api"),
  database: z.literal("up"),
  storage: z.literal("up"),
  drivers: z.object({
    database: z.literal("sqlite"),
    storage: z.literal("local"),
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const databaseDriverSchema = z.enum(["sqlite"]);
export const storageDriverSchema = z.enum(["local"]);

export type DatabaseDriver = z.infer<typeof databaseDriverSchema>;
export type StorageDriver = z.infer<typeof storageDriverSchema>;
