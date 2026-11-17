import { eq } from "drizzle-orm";
import type { AppDatabase } from "./client.ts";
import { appMeta } from "./schema.ts";

export const homeScreenMetaKey = "home_screen";

export async function readAppMeta(db: AppDatabase, key: string): Promise<string | null> {
  const rows = await db.select().from(appMeta).where(eq(appMeta.key, key));
  return rows[0]?.value ?? null;
}

export async function writeAppMeta(db: AppDatabase, key: string, value: string): Promise<void> {
  const current = await readAppMeta(db, key);
  if (current === null) {
    await db.insert(appMeta).values({ key, value });
    return;
  }
  await db.update(appMeta).set({ value }).where(eq(appMeta.key, key));
}
