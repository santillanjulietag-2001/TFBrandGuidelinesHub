import { randomUUID } from "node:crypto";
import {
  createCategory,
  createColorPalette,
  getAsset,
  getGuidelinePage,
  getSampleBrand,
  listAssets,
  listCategories,
  replaceAssetFile,
  saveGuidelinePage,
  syncCombinationAssets,
  updateCategory,
  type AppDatabase,
} from "@tfhub/db";
import { guidelinePageSchema, type GuidelinePage } from "@tfhub/shared";
import { z } from "zod";
import type { FileStorage } from "../storage/file-storage.ts";
import { topicOf } from "./parse-manual.ts";
import { solidPng, stripPng } from "./swatch-png.ts";

const PALETTE_NAME = "Brand palette";

const swatchSchema = z.object({
  name: z.string().trim().min(1).max(80),
  hex: z.string().regex(/^[0-9A-Fa-f]{6}$/),
  rgb: z.string().trim().max(40).default(""),
  cmyk: z.string().trim().max(40).default(""),
  pantone: z.string().trim().max(40).optional(),
});

export const brandManualApplySchema = z.object({
  pages: z.array(z.object({
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(8000).default(""),
    document: guidelinePageSchema,
    swatches: z.array(swatchSchema).max(24).default([]),
  })).min(1).max(12),
});

export type BrandManualApply = z.infer<typeof brandManualApplySchema>;

type Swatch = BrandManualApply["pages"][number]["swatches"][number];

type PaletteState = "created" | "existing" | "none";

export async function applyImportedPages(
  db: AppDatabase,
  storage: FileStorage,
  userId: string,
  pages: BrandManualApply["pages"],
): Promise<{ pages: { id: string; name: string; palette: PaletteState }[] }> {
  const brand = await getSampleBrand(db);
  if (!brand) {
    throw new Error("The brand is not ready yet.");
  }
  const saved: { id: string; name: string; palette: PaletteState }[] = [];
  for (const page of pages) {
    const folders = await listCategories(db, brand.id);
    const folder = await ensureFolder(db, brand.id, folders, page.name, page.description);
    const previous = await getGuidelinePage(db, folder.id);
    let document = withKeptFiles(plainDocument(page.document), previous?.document ?? null);
    const parsed = guidelinePageSchema.safeParse(document);
    if (!parsed.success) {
      throw new Error("The " + page.name + " page does not match the guideline format.");
    }
    document = parsed.data;
    const palette = await attachPalette(db, storage, {
      brandId: brand.id,
      categoryId: folder.id,
      userId,
      swatches: page.swatches,
      document,
    });
    document = palette.document;
    await saveGuidelinePage(db, folder.id, JSON.stringify(document));
    await syncCombinationAssets(db, folder.id, userId);
    saved.push({ id: folder.id, name: folder.name, palette: palette.state });
  }
  return { pages: saved };
}

async function ensureFolder(
  db: AppDatabase,
  brandId: string,
  folders: Awaited<ReturnType<typeof listCategories>>,
  name: string,
  description: string,
) {
  const roots = folders.filter((folder) => folder.parentId === null);
  const wanted = name.trim().toLowerCase();
  const existing = roots.find((folder) => folder.name.trim().toLowerCase() === wanted)
    ?? roots.find((folder) => topicOf(folder.name) === name);
  if (!existing) {
    return createCategory(db, {
      brandId,
      parentId: null,
      name,
      description,
      icon: "",
      visibility: "visible",
    });
  }
  if (description && description !== existing.description) {
    await updateCategory(db, existing.id, {
      name: existing.name,
      description,
      icon: existing.icon,
      visibility: existing.visibility,
    });
  }
  return existing;
}

function plainDocument(document: GuidelinePage): GuidelinePage {
  return {
    intro: document.intro,
    sections: document.sections
      .filter((section) => section.id !== "existing-files")
      .slice(0, 28)
      .map((section) => ({
        id: section.id,
        title: section.title,
        kind: "text" as const,
        body: section.body,
        images: [],
        files: [],
        combinations: [],
        groups: [],
      })),
  };
}

function withKeptFiles(document: GuidelinePage, previous: string | null): GuidelinePage {
  const kept = keptSection(previous);
  if (!kept || document.sections.length >= 30) {
    return document;
  }
  return { ...document, sections: [...document.sections, kept] };
}

function keptSection(previous: string | null): GuidelinePage["sections"][number] | null {
  if (!previous) {
    return null;
  }
  try {
    const parsed = guidelinePageSchema.safeParse(JSON.parse(previous));
    if (!parsed.success) {
      return null;
    }
    const images = parsed.data.sections.flatMap((section) => section.images).slice(0, 12);
    const files = parsed.data.sections.flatMap((section) => section.files).slice(0, 40);
    if (images.length === 0 && files.length === 0) {
      return null;
    }
    return {
      id: "existing-files",
      title: "Files already in this folder",
      kind: files.length > 0 ? "files" : "text",
      body: "",
      images,
      files,
      combinations: [],
      groups: [],
    };
  } catch {
    return null;
  }
}

async function attachPalette(
  db: AppDatabase,
  storage: FileStorage,
  input: {
    brandId: string;
    categoryId: string;
    userId: string;
    swatches: Swatch[];
    document: GuidelinePage;
  },
): Promise<{ state: PaletteState; document: GuidelinePage }> {
  if (input.swatches.length < 2) {
    return { state: "none", document: input.document };
  }
  const assets = await listAssets(db, input.brandId);
  const existing = assets.find((asset) =>
    asset.name === PALETTE_NAME && asset.categoryId === input.categoryId && asset.palette?.role === "group",
  );
  if (existing?.palette?.role === "group") {
    const links = await fileLinks(db, [existing.id, ...existing.palette.memberIds]);
    return { state: "existing", document: links.length > 0 ? placePalette(input.document, links) : input.document };
  }
  const created = await createColorPalette(db, {
    brandId: input.brandId,
    categoryId: input.categoryId,
    name: PALETTE_NAME,
    description: "Colours read from the brand manual.",
    createdBy: input.userId,
    swatches: input.swatches.map((swatch) => ({ name: swatch.name, colors: colorValues(swatch) })),
  });
  const hexes = input.swatches.map((swatch) => swatch.hex.toUpperCase());
  await storePng(db, storage, created.palette.id, PALETTE_NAME + ".png", stripPng(hexes));
  for (const [index, color] of created.colors.entries()) {
    const swatch = input.swatches[index];
    if (!swatch) {
      continue;
    }
    await storePng(db, storage, color.id, swatch.name + ".png", solidPng(swatch.hex.toUpperCase()));
  }
  const links = await fileLinks(db, [created.palette.id, ...created.colors.map((color) => color.id)]);
  return { state: "created", document: placePalette(input.document, links) };
}

function placePalette(
  document: GuidelinePage,
  links: GuidelinePage["sections"][number]["files"],
): GuidelinePage {
  const sections = document.sections.map((section) => ({ ...section }));
  const host = sections.find((section) => section.id !== "existing-files" && /palette|colou?r|colores/i.test(section.title));
  if (host) {
    host.kind = "files";
    host.files = links.slice(0, 40);
    return { ...document, sections };
  }
  if (sections.length >= 30) {
    return document;
  }
  sections.push({
    id: "brand-palette",
    title: "Palette",
    kind: "files",
    body: "",
    images: [],
    files: links.slice(0, 40),
    combinations: [],
    groups: [],
  });
  return { ...document, sections };
}

function colorValues(swatch: Swatch): { label: string; value: string }[] {
  const colors = [
    { label: "HEX", value: "#" + swatch.hex.toUpperCase() },
    { label: "RGB", value: swatch.rgb.trim() || rgbFromHex(swatch.hex) },
  ];
  if (swatch.cmyk.trim()) {
    colors.push({ label: "CMYK", value: swatch.cmyk.trim() });
  }
  if (swatch.pantone?.trim()) {
    colors.push({ label: "Pantone", value: swatch.pantone.trim() });
  }
  return colors;
}

function rgbFromHex(hex: string): string {
  const value = hex.toUpperCase();
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ].join(" ");
}

async function fileLinks(db: AppDatabase, ids: string[]): Promise<GuidelinePage["sections"][number]["files"]> {
  const links: GuidelinePage["sections"][number]["files"] = [];
  for (const id of ids) {
    const asset = await getAsset(db, id);
    if (!asset?.file) {
      continue;
    }
    links.push({
      id: randomUUID(),
      assetId: asset.id,
      originalName: asset.file.originalName,
      contentType: asset.file.contentType,
      sizeBytes: asset.file.sizeBytes,
      colors: [],
      styles: [],
    });
  }
  return links;
}

async function storePng(db: AppDatabase, storage: FileStorage, assetId: string, name: string, body: Buffer): Promise<void> {
  const stored = await storage.put({
    key: "objects/" + randomUUID(),
    body,
    contentType: "image/png",
  });
  await replaceAssetFile(db, assetId, {
    storageKey: stored.key,
    originalName: name,
    contentType: "image/png",
    sizeBytes: stored.size,
    checksumSha256: stored.checksumSha256,
  });
}
