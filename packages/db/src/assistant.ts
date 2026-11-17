import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { AppDatabase } from "./client.ts";
import { assistantSources } from "./schema.ts";

export type AssistantSource = {
  id: string;
  name: string;
  storageKey: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  textContent: string;
  createdAt: Date;
};

export async function listAssistantSources(db: AppDatabase): Promise<AssistantSource[]> {
  return db.select().from(assistantSources).orderBy(asc(assistantSources.createdAt));
}

export async function createAssistantSource(
  db: AppDatabase,
  input: {
    name: string;
    storageKey: string;
    originalName: string;
    contentType: string;
    sizeBytes: number;
    textContent: string;
  },
): Promise<AssistantSource> {
  const row: AssistantSource = {
    id: randomUUID(),
    name: input.name,
    storageKey: input.storageKey,
    originalName: input.originalName,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
    textContent: input.textContent,
    createdAt: new Date(),
  };
  await db.insert(assistantSources).values(row);
  return row;
}

export async function deleteAssistantSource(db: AppDatabase, id: string): Promise<AssistantSource | null> {
  const rows = await db.select().from(assistantSources).where(eq(assistantSources.id, id));
  const current = rows[0];
  if (!current) {
    return null;
  }
  await db.delete(assistantSources).where(eq(assistantSources.id, id));
  return current;
}
