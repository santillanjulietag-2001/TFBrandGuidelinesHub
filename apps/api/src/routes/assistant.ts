import { randomUUID } from "node:crypto";
import { findValidSession, createAssistantFaq, createAssistantSource, deleteAssistantFaq, deleteAssistantSource, getAssistantFaq, getGuidelinePage, getSampleBrand, listAssets, listAssistantAsks, listAssistantFaqs, listAssistantSources, listCategories, listGuidelineDocuments, readAppMeta, recordAssistantAsk, updateAssistantFaq, writeAppMeta, type AppDatabase } from "@tfhub/db";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { hashToken, readCookie } from "../auth/passwords.ts";
import { resolveAssistant } from "../assistant/answer.ts";
import type { AssistantCompletion } from "../assistant/model.ts";
import { excludedAssistantPageIds, guidelineText, loadAssistantMaterial, pageCardSections, pageSourceText, setAssistantPageIncluded, type AssistantPage } from "../assistant/knowledge.ts";
import { buildQuestionReport } from "../assistant/questions.ts";
import { readUploadedText } from "../assistant/read-file-text.ts";
import type { FileStorage } from "../storage/file-storage.ts";

const maxFileBytes = 20 * 1024 * 1024;
const pageSourceType = "application/x-tfhub-page";

const messageSchema = z.object({
  message: z.string().trim().min(1).max(500),
  faqId: z.string().trim().min(1).max(80).optional(),
});

const faqSchema = z.object({
  question: z.string().trim().min(1).max(500),
});

const greetingSchema = z.object({
  greeting: z.string().trim().min(1).max(4000),
});

const assistantGreetingKey = "assistant_greeting";
const defaultAssistantGreeting = "Ask me about the brand. I'll look through the published pages and the files added for me, and show you the exact lines.";

const pageSchema = z.object({
  categoryId: z.string().trim().min(1).max(80),
});

const pageInclusionSchema = z.object({
  included: z.boolean(),
});

type AssistantOptions = {
  db: AppDatabase;
  storage: FileStorage;
  complete?: AssistantCompletion;
};

export function registerAssistantRoutes(app: FastifyInstance, options: AssistantOptions): void {
  app.get("/api/admin/assistant", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const material = await loadAssistantMaterial(options.db);
    const files = await listAssistantSources(options.db);
    const faqs = await listAssistantFaqs(options.db);
    const asks = await listAssistantAsks(options.db);
    const brand = await getSampleBrand(options.db);
    const categories = brand ? await listCategories(options.db, brand.id) : [];
    reply.header("cache-control", "no-store");
    const pages = await cardsForSources(options.db, material.pages, categories, files, brand?.id ?? "");
    const included = new Set(pages.filter((page) => page.included).map((page) => page.categoryId));
    return {
      pages,
      pageChoices: categories
        .map((category) => ({
          categoryId: category.id,
          name: category.name,
          state: included.has(category.id) ? "included" as const : "available" as const,
        }))
        .sort((left, right) => left.name.localeCompare(right.name)),
      files: files.flatMap((file) => file.contentType === pageSourceType ? [] : [{
        id: file.id,
        name: file.name,
        originalName: file.originalName,
        sizeBytes: file.sizeBytes,
        createdAt: file.createdAt.getTime(),
        kind: "file" as const,
      }]),
      greeting: await readGreeting(options.db),
      faqs: faqs.map(presentFaq),
      questions: buildQuestionReport(
        asks.map((ask) => ({
          question: ask.question,
          origin: ask.origin,
          faqId: ask.faqId,
          createdAt: ask.createdAt.getTime(),
        })),
        faqs.map((faq) => ({ id: faq.id, question: faq.question })),
      ),
    };
  });

  app.put("/api/admin/assistant/greeting", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const parsed = greetingSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ message: "Write an opening message of up to 4000 characters." });
    }
    await writeAppMeta(options.db, assistantGreetingKey, parsed.data.greeting);
    return { greeting: parsed.data.greeting };
  });

  app.post("/api/admin/assistant/faqs", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const parsed = faqSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ message: "Write a frequent question of up to 500 characters." });
    }
    const faqs = await listAssistantFaqs(options.db);
    if (faqs.some((faq) => sameQuestion(faq.question, parsed.data.question))) {
      return reply.code(409).send({ message: "This question is already in the list." });
    }
    const created = await createAssistantFaq(options.db, parsed.data.question);
    return presentFaq(created);
  });

  app.patch("/api/admin/assistant/faqs/:id", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const parsed = faqSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ message: "Write a frequent question of up to 500 characters." });
    }
    const id = (request.params as { id: string }).id;
    const faqs = await listAssistantFaqs(options.db);
    if (faqs.some((faq) => faq.id !== id && sameQuestion(faq.question, parsed.data.question))) {
      return reply.code(409).send({ message: "This question is already in the list." });
    }
    const updated = await updateAssistantFaq(options.db, id, parsed.data.question);
    if (!updated) {
      return reply.code(404).send({ message: "That question was not found." });
    }
    return presentFaq(updated);
  });

  app.delete("/api/admin/assistant/faqs/:id", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const id = (request.params as { id: string }).id;
    const removed = await deleteAssistantFaq(options.db, id);
    if (!removed) {
      return reply.code(404).send({ message: "That question was not found." });
    }
    reply.code(204);
    return null;
  });

  app.post("/api/admin/assistant/files", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    let uploaded;
    try {
      uploaded = await request.file({ limits: { fileSize: maxFileBytes } });
    } catch {
      return reply.code(413).send({ message: "The file is too large. The limit is 20 MB." });
    }
    if (!uploaded) {
      return reply.code(400).send({ message: "Choose a file to upload." });
    }
    const body = await uploaded.toBuffer();
    if (uploaded.file.truncated || body.byteLength > maxFileBytes) {
      return reply.code(413).send({ message: "The file is too large. The limit is 20 MB." });
    }
    const filename = safeFileName(uploaded.filename);
    const contentType = uploaded.mimetype || "application/octet-stream";
    let text: string | null;
    try {
      text = await readUploadedText(filename, contentType, body);
    } catch {
      return reply.code(400).send({ message: "This file could not be read." });
    }
    if (!text) {
      return reply.code(400).send({ message: "This file has no readable text. AskForkie can use text, PDF, Word, PowerPoint and Excel files." });
    }
    const stored = await options.storage.put({
      key: "objects/" + randomUUID(),
      body,
      contentType,
    });
    try {
      const created = await createAssistantSource(options.db, {
        name: filename.replace(/\.[^.]+$/, "") || filename,
        storageKey: stored.key,
        originalName: filename,
        contentType,
        sizeBytes: stored.size,
        textContent: text,
      });
      return presentSource(created);
    } catch (error) {
      await options.storage.delete(stored.key).catch(() => undefined);
      throw error;
    }
  });

  app.patch("/api/admin/assistant/pages/:categoryId", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const parsed = pageInclusionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ message: "Choose whether this page is a source." });
    }
    const categoryId = (request.params as { categoryId: string }).categoryId;
    const brand = await getSampleBrand(options.db);
    const categories = brand ? await listCategories(options.db, brand.id) : [];
    if (!categories.some((category) => category.id === categoryId)) {
      return reply.code(404).send({ message: "That page is not on this site." });
    }
    await setAssistantPageIncluded(options.db, categoryId, parsed.data.included);
    return { categoryId, included: parsed.data.included };
  });

  app.post("/api/admin/assistant/pages", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const parsed = pageSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ message: "Choose a page from this site." });
    }
    const brand = await getSampleBrand(options.db);
    const categories = brand ? await listCategories(options.db, brand.id) : [];
    const category = categories.find((item) => item.id === parsed.data.categoryId);
    if (!brand || !category) {
      return reply.code(404).send({ message: "That page is not on this site." });
    }
    const material = await loadAssistantMaterial(options.db);
    const published = material.pages.find((page) => page.categoryId === category.id);
    if (published?.included) {
      return reply.code(409).send({ message: "This page is already included because it is published." });
    }
    if (published) {
      await setAssistantPageIncluded(options.db, category.id, true);
      return { categoryId: category.id, name: category.name, sections: published.sections, included: true as const, kind: "published" as const };
    }
    const page = await getGuidelinePage(options.db, category.id);
    const assets = (await listAssets(options.db, brand.id)).filter((asset) => asset.categoryId === category.id);
    const sections = pageCardSections(page?.document ?? "", assets);
    const shown = sections.length > 0 ? sections : [{ title: category.name }];
    const existing = (await listAssistantSources(options.db)).find((source) => pageCategoryId(source.storageKey) === category.id);
    if (existing) {
      const excluded = await excludedAssistantPageIds(options.db);
      if (!excluded.has(category.id)) {
        return reply.code(409).send({ message: "This page is already added." });
      }
      await setAssistantPageIncluded(options.db, category.id, true);
      return { categoryId: category.id, name: category.name, sections: shown, included: true as const, kind: "published" as const };
    }
    const text = pageSourceText(category.description, guidelineText(page?.document ?? ""), assets);
    if (text.length < 20) {
      return reply.code(400).send({ message: "This page has no text for AskForkie yet." });
    }
    const body = Buffer.from(text);
    const stored = await options.storage.put({
      key: "assistant-pages/" + category.id,
      body,
      contentType: pageSourceType,
    });
    try {
      await createAssistantSource(options.db, {
        name: category.name,
        storageKey: stored.key,
        originalName: category.name,
        contentType: pageSourceType,
        sizeBytes: stored.size,
        textContent: text.slice(0, 100_000),
      });
      await setAssistantPageIncluded(options.db, category.id, true);
      return { categoryId: category.id, name: category.name, sections: shown, included: true as const, kind: "published" as const };
    } catch (error) {
      await options.storage.delete(stored.key).catch(() => undefined);
      throw error;
    }
  });

  app.delete("/api/admin/assistant/files/:id", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const id = (request.params as { id: string }).id;
    const removed = await deleteAssistantSource(options.db, id);
    if (!removed) {
      return reply.code(404).send({ message: "Source not found." });
    }
    await options.storage.delete(removed.storageKey).catch(() => undefined);
    reply.code(204);
    return null;
  });

  app.get("/api/library/assistant/faqs", async () => {
    const faqs = await listAssistantFaqs(options.db);
    return { greeting: await readGreeting(options.db), faqs: faqs.map(presentFaq) };
  });

  app.post("/api/library/assistant", async (request, reply) => {
    const parsed = messageSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ message: "Write a question of up to 500 characters." });
    }
    const faq = parsed.data.faqId ? await getAssistantFaq(options.db, parsed.data.faqId) : null;
    const fromList = Boolean(faq && faq.question === parsed.data.message);
    await recordAssistantAsk(options.db, {
      question: parsed.data.message,
      origin: fromList ? "faq" : "typed",
      faqId: fromList && faq ? faq.id : null,
    });
    const material = await loadAssistantMaterial(options.db);
    return resolveAssistant(material.chunks, material.library, parsed.data.message, options.complete);
  });
}

async function requireUser(request: FastifyRequest, reply: FastifyReply, db: AppDatabase) {
  const token = readCookie(request.headers.cookie);
  if (!token) {
    reply.code(401).send({ message: "Sign in required." });
    return null;
  }
  const found = await findValidSession(db, hashToken(token));
  if (!found) {
    reply.code(401).send({ message: "Sign in required." });
    return null;
  }
  return found.user;
}

async function readGreeting(db: AppDatabase): Promise<string> {
  const stored = (await readAppMeta(db, assistantGreetingKey))?.trim() ?? "";
  return stored || defaultAssistantGreeting;
}

function presentFaq(faq: { id: string; question: string }) {
  return { id: faq.id, question: faq.question };
}

function sameQuestion(left: string, right: string): boolean {
  return left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();
}

function presentSource(created: { id: string; name: string; originalName: string; contentType: string; sizeBytes: number; createdAt: Date }) {
  return {
    id: created.id,
    name: created.name,
    originalName: created.originalName,
    sizeBytes: created.sizeBytes,
    createdAt: created.createdAt.getTime(),
    kind: created.contentType === pageSourceType ? "page" as const : "file" as const,
  };
}

async function cardsForSources(
  db: AppDatabase,
  published: AssistantPage[],
  categories: { id: string; name: string; sortOrder: number }[],
  sources: { storageKey: string; contentType: string }[],
  brandId: string,
): Promise<AssistantPage[]> {
  const excluded = await excludedAssistantPageIds(db);
  const documents = new Map((await listGuidelineDocuments(db)).map((row) => [row.categoryId, row.document]));
  const assets = brandId ? await listAssets(db, brandId) : [];
  const byId = new Map(categories.map((category) => [category.id, category]));
  const pages = [...published];
  const seen = new Set(pages.map((page) => page.categoryId));
  for (const source of sources) {
    if (source.contentType !== pageSourceType) {
      continue;
    }
    const categoryId = pageCategoryId(source.storageKey);
    const category = byId.get(categoryId);
    if (!categoryId || !category || seen.has(categoryId)) {
      continue;
    }
    const sections = pageCardSections(documents.get(categoryId) ?? "", assets.filter((asset) => asset.categoryId === categoryId));
    pages.push({
      categoryId,
      name: category.name,
      sections: sections.length > 0 ? sections : [{ title: category.name }],
      included: !excluded.has(categoryId),
    });
    seen.add(categoryId);
  }
  pages.sort((left, right) => {
    const a = byId.get(left.categoryId);
    const b = byId.get(right.categoryId);
    return (a?.sortOrder ?? 0) - (b?.sortOrder ?? 0) || left.name.localeCompare(right.name);
  });
  return pages;
}

function pageCategoryId(storageKey: string): string {
  return storageKey.startsWith("assistant-pages/") ? storageKey.slice("assistant-pages/".length) : "";
}

function safeFileName(filename: string): string {
  const base = filename.replaceAll("\\", "/").split("/").pop() ?? "file";
  let cleaned = "";
  for (const char of base) {
    if (char.charCodeAt(0) >= 32) {
      cleaned += char;
    }
  }
  return cleaned.trim().slice(0, 180) || "file";
}
