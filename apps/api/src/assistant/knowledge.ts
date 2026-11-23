import {
  getSampleBrand,
  listAssets,
  listAssistantSources,
  listCategories,
  listGuidelineDocuments,
  type AppDatabase,
} from "@tfhub/db";
import { guidelinePageSchema } from "@tfhub/shared";
import type { KnowledgeChunk, LibraryCandidate } from "./answer.ts";

type CategoryRow = {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  visibility: string;
};

export type AssistantPage = {
  categoryId: string;
  name: string;
  sections: { title: string }[];
};

export async function loadAssistantMaterial(db: AppDatabase): Promise<{
  pages: AssistantPage[];
  chunks: KnowledgeChunk[];
  library: LibraryCandidate[];
}> {
  const brand = await getSampleBrand(db);
  if (!brand) {
    return { pages: [], chunks: [], library: [] };
  }
  const categories = (await listCategories(db, brand.id)) as CategoryRow[];
  const visible = visibleCategoryIds(categories);
  const byId = new Map(categories.map((category) => [category.id, category]));
  const pages: AssistantPage[] = [];
  const chunks: KnowledgeChunk[] = [];
  const library: LibraryCandidate[] = [];
  const seenAssets = new Set<string>();

  for (const row of await listGuidelineDocuments(db)) {
    if (!visible.has(row.categoryId)) {
      continue;
    }
    const category = byId.get(row.categoryId);
    if (!category) {
      continue;
    }
    let parsed;
    try {
      parsed = guidelinePageSchema.safeParse(JSON.parse(row.document));
    } catch {
      continue;
    }
    if (!parsed.success) {
      continue;
    }
    const sections: { title: string }[] = [];
    const intro = plain(parsed.data.intro);
    if (intro) {
      sections.push({ title: "Introduction" });
      chunks.push({
        label: category.name + " · Introduction",
        text: intro,
        categoryId: category.id,
        sectionId: null,
      });
    }
    for (const section of parsed.data.sections) {
      const title = section.title.trim() || "Section";
      const text = plain([
        section.body,
        ...(section.blocks ?? []).map((block) => block.body),
        ...section.combinations.map((combo) => [combo.label, combo.note].filter(Boolean).join(". ")),
        ...section.files.flatMap((file) => {
          const group = file.groupId ? section.groups.find((item) => item.id === file.groupId)?.name : "";
          return group ? [file.originalName + " (" + group + ")"] : [];
        }),
      ].join("\n"));
      for (const file of section.files) {
        const id = file.assetId ?? "file:" + file.id;
        if (seenAssets.has(id)) {
          continue;
        }
        seenAssets.add(id);
        library.push({
          id,
          name: file.originalName,
          categoryId: category.id,
          sectionId: section.id,
          assetId: file.assetId ?? null,
          contentType: file.contentType,
        });
      }
      if (!text) {
        continue;
      }
      sections.push({ title });
      chunks.push({
        label: category.name + " · " + title,
        text,
        categoryId: category.id,
        sectionId: section.id,
      });
    }
    if (sections.length > 0) {
      pages.push({ categoryId: category.id, name: category.name, sections });
    }
  }

  pages.sort((left, right) => {
    const a = byId.get(left.categoryId);
    const b = byId.get(right.categoryId);
    return (a?.sortOrder ?? 0) - (b?.sortOrder ?? 0) || left.name.localeCompare(right.name);
  });

  for (const source of await listAssistantSources(db)) {
    const text = source.textContent.trim();
    if (!text) {
      continue;
    }
    const pageId = source.storageKey.startsWith("assistant-pages/") ? source.storageKey.slice("assistant-pages/".length) : "";
    const label = pageId ? "Page · " + source.name : "File · " + source.name;
    for (const part of splitText(text)) {
      chunks.push({ label, text: part, categoryId: pageId || null, sectionId: null });
    }
  }

  const assets = await listAssets(db, brand.id);
  for (const asset of assets) {
    if (asset.status !== "published" || asset.tags.includes("download")) {
      continue;
    }
    if (asset.categoryId && !visible.has(asset.categoryId)) {
      continue;
    }
    if (!asset.categoryId || seenAssets.has(asset.id)) {
      continue;
    }
    seenAssets.add(asset.id);
    library.push({
      id: asset.id,
      name: asset.palette?.role === "member" ? asset.name : asset.file?.originalName || asset.name,
      categoryId: asset.categoryId,
      sectionId: null,
      assetId: asset.id,
      contentType: asset.file?.contentType ?? "",
      createdAt: asset.createdAt instanceof Date ? asset.createdAt.toISOString() : undefined,
    });
  }

  return { pages, chunks, library };
}

function visibleCategoryIds(categories: CategoryRow[]): Set<string> {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const visible = new Set<string>();
  for (const category of categories) {
    let current: CategoryRow | undefined = category;
    const seen = new Set<string>();
    let ok = true;
    while (current) {
      if (seen.has(current.id) || current.visibility !== "visible") {
        ok = false;
        break;
      }
      seen.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    if (ok) {
      visible.add(category.id);
    }
  }
  return visible;
}

export function guidelineText(document: string): string {
  let parsed;
  try {
    parsed = guidelinePageSchema.safeParse(JSON.parse(document));
  } catch {
    return "";
  }
  if (!parsed.success) {
    return "";
  }
  const parts: string[] = [];
  const intro = plain(parsed.data.intro);
  if (intro) {
    parts.push(intro);
  }
  for (const section of parsed.data.sections) {
    const title = section.title.trim();
    const text = plain([
      section.body,
      ...(section.blocks ?? []).map((block) => block.body),
      ...section.combinations.map((combo) => [combo.label, combo.note].filter(Boolean).join(". ")),
      ...section.files.flatMap((file) => {
        const group = file.groupId ? section.groups.find((item) => item.id === file.groupId)?.name : "";
        return group ? [file.originalName + " (" + group + ")"] : [];
      }),
    ].join("\n"));
    if (title || text) {
      parts.push([title, text].filter(Boolean).join("\n"));
    }
  }
  return parts.join("\n\n").trim();
}

function plain(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function splitText(value: string): string[] {
  const clean = value.replace(/\s+/g, " ").trim();
  const parts: string[] = [];
  let index = 0;
  while (index < clean.length && parts.length < 40) {
    parts.push(clean.slice(index, index + 1400));
    index += 1200;
  }
  return parts;
}
