import {
  getSampleBrand,
  listAssets,
  listCategories,
  listGuidelineDocuments,
  type AppDatabase,
} from "@tfhub/db";
import { guidelinePageSchema } from "@tfhub/shared";

export type SearchRecord = {
  kind: "asset" | "guide";
  id: string;
  title: string;
  detail: string;
  text: string;
  categoryId: string | null;
  sectionId: string | null;
  assetId: string | null;
  paletteId: string | null;
  status: string;
  createdAt?: string;
};

type CategoryRow = {
  id: string;
  parentId: string | null;
  name: string;
  description: string;
  visibility: string;
};

type IndexedAsset = {
  id: string;
  name: string;
  description: string;
  usageInstructions: string;
  status: string;
  categoryId: string | null;
  tags: string[];
  colors: { label: string; value: string }[];
  fonts: { style: string; file: { originalName: string } | null }[];
  downloads?: { name: string; file: { originalName: string } | null }[];
  file: { originalName: string } | null;
  palette: { role: "group"; memberIds: string[] } | { role: "member"; groupId: string } | null;
  link: string | null;
  combination: { label: string; note: string } | null;
  createdAt?: string | Date;
};

export async function searchIndex(db: AppDatabase, audience: "public" | "admin"): Promise<SearchRecord[]> {
  const brand = await getSampleBrand(db);
  if (!brand) {
    return [];
  }
  const categories = (await listCategories(db, brand.id)) as CategoryRow[];
  const visible = visibleCategoryIds(categories);
  const assets = (await listAssets(db, brand.id)) as IndexedAsset[];
  const pages = await listGuidelineDocuments(db);
  const records: SearchRecord[] = [];

  for (const category of categories) {
    if (audience === "public" && !visible.has(category.id)) {
      continue;
    }
    const page = pages.find((item) => item.categoryId === category.id);
    const parsed = page ? parsePage(page.document) : null;
    const folder = folderPath(categories, category.id);
    const flags = audience === "admin" && !visible.has(category.id) ? ["Hidden"] : [];
    records.push({
      kind: "guide",
      id: category.id,
      title: category.name,
      detail: joinDetail(folder === category.name ? "Folder" : folder, flags),
      text: clip(plain([category.name, category.description, parsed?.intro ?? ""].join(" "))),
      categoryId: category.id,
      sectionId: null,
      assetId: null,
      paletteId: null,
      status: "",
    });
    for (const section of parsed?.sections ?? []) {
      const text = clip(sectionText(section));
      if (!text) {
        continue;
      }
      records.push({
        kind: "guide",
        id: category.id + ":" + section.id,
        title: section.title || "Section",
        detail: joinDetail(folder, flags),
        text,
        categoryId: category.id,
        sectionId: section.id,
        assetId: null,
        paletteId: null,
        status: "",
      });
    }
  }

  for (const asset of assets) {
    if (asset.tags.includes("download")) {
      continue;
    }
    const hidden = Boolean(asset.categoryId && !visible.has(asset.categoryId));
    if (audience === "public" && (asset.status !== "published" || hidden)) {
      continue;
    }
    const flags: string[] = [];
    if (audience === "admin" && asset.status === "draft") {
      flags.push("Draft");
    }
    if (audience === "admin" && hidden) {
      flags.push("Hidden");
    }
    const paletteId = asset.palette?.role === "member" ? asset.palette.groupId : asset.palette?.role === "group" ? asset.id : null;
    records.push({
      kind: "asset",
      id: asset.id,
      title: asset.name.trim() || asset.file?.originalName || "Asset",
      detail: joinDetail(asset.categoryId ? folderPath(categories, asset.categoryId) : "No folder", flags),
      text: clip(assetText(asset)),
      categoryId: asset.categoryId,
      sectionId: null,
      assetId: asset.id,
      paletteId,
      status: asset.status,
      createdAt: asset.createdAt instanceof Date ? asset.createdAt.toISOString() : asset.createdAt ? String(asset.createdAt) : undefined,
    });
  }

  return records;
}

function parsePage(document: string) {
  try {
    const parsed = guidelinePageSchema.safeParse(JSON.parse(document));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function sectionText(section: {
  title: string;
  body: string;
  blocks?: { body: string }[];
  files: { originalName: string; colors: { label: string; value: string }[]; styles: string[] }[];
  images: { originalName: string }[];
  combinations: { label: string; note: string; colorIds: string[] }[];
}): string {
  return plain(
    [
      section.title,
      section.body,
      ...(section.blocks ?? []).map((block) => block.body),
      ...section.files.flatMap((file) => [file.originalName, ...file.styles, ...file.colors.flatMap((color) => [color.label, color.value])]),
      ...section.images.map((image) => image.originalName),
      ...section.combinations.flatMap((combo) => [combo.label, combo.note, ...combo.colorIds]),
    ].join(" "),
  );
}

function assetText(asset: IndexedAsset): string {
  return plain(
    [
      asset.name,
      asset.description,
      asset.usageInstructions,
      asset.file?.originalName ?? "",
      asset.link ?? "",
      ...asset.tags,
      ...asset.colors.flatMap((color) => [color.label, color.value]),
      ...asset.fonts.flatMap((font) => [font.style, font.file?.originalName ?? ""]),
      ...(asset.downloads ?? []).flatMap((item) => [item.name, item.file?.originalName ?? ""]),
      asset.combination?.label ?? "",
      asset.combination?.note ?? "",
    ].join(" "),
  );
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

function folderPath(categories: CategoryRow[], id: string): string {
  const names: string[] = [];
  const byId = new Map(categories.map((category) => [category.id, category]));
  let current = byId.get(id);
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    names.unshift(current.name);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return names.join(" / ");
}

function joinDetail(path: string, flags: string[]): string {
  return [path, ...flags].filter(Boolean).join(" · ");
}

function plain(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function clip(value: string): string {
  return value.slice(0, 4000);
}
