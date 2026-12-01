import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { AppDatabase } from "./client.ts";
import { assistantAsks, assistantFaqs } from "./schema.ts";

export type AssistantFaq = {
  id: string;
  question: string;
  sortOrder: number;
  createdAt: Date;
};

export type AssistantAsk = {
  id: string;
  question: string;
  origin: "faq" | "typed";
  faqId: string | null;
  createdAt: Date;
};

export async function listAssistantFaqs(db: AppDatabase): Promise<AssistantFaq[]> {
  return db.select().from(assistantFaqs).orderBy(asc(assistantFaqs.sortOrder), asc(assistantFaqs.createdAt));
}

export async function getAssistantFaq(db: AppDatabase, id: string): Promise<AssistantFaq | null> {
  const rows = await db.select().from(assistantFaqs).where(eq(assistantFaqs.id, id));
  return rows[0] ?? null;
}

export async function createAssistantFaq(db: AppDatabase, question: string): Promise<AssistantFaq> {
  const current = await listAssistantFaqs(db);
  const row: AssistantFaq = {
    id: randomUUID(),
    question,
    sortOrder: current.reduce((highest, faq) => Math.max(highest, faq.sortOrder), -1) + 1,
    createdAt: new Date(),
  };
  await db.insert(assistantFaqs).values(row);
  return row;
}

export async function updateAssistantFaq(db: AppDatabase, id: string, question: string): Promise<AssistantFaq | null> {
  const current = await getAssistantFaq(db, id);
  if (!current) {
    return null;
  }
  await db.update(assistantFaqs).set({ question }).where(eq(assistantFaqs.id, id));
  return { ...current, question };
}

export async function deleteAssistantFaq(db: AppDatabase, id: string): Promise<boolean> {
  const current = await getAssistantFaq(db, id);
  if (!current) {
    return false;
  }
  await db.delete(assistantFaqs).where(eq(assistantFaqs.id, id));
  return true;
}

export async function recordAssistantAsk(
  db: AppDatabase,
  input: { question: string; origin: "faq" | "typed"; faqId: string | null },
): Promise<void> {
  await db.insert(assistantAsks).values({
    id: randomUUID(),
    question: input.question,
    origin: input.origin,
    faqId: input.origin === "faq" ? input.faqId : null,
    createdAt: new Date(),
  });
}

export async function listAssistantAsks(db: AppDatabase): Promise<AssistantAsk[]> {
  const rows = await db.select().from(assistantAsks).orderBy(asc(assistantAsks.createdAt));
  return rows.map((row) => ({
    id: row.id,
    question: row.question,
    origin: row.origin === "faq" ? "faq" : "typed",
    faqId: row.faqId,
    createdAt: row.createdAt,
  }));
}
