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

export const assetStatusSchema = z.enum(["draft", "published", "archived"]);
export const categoryVisibilitySchema = z.enum(["visible", "hidden"]);

export const loginRequestSchema = z.object({
  email: z.string().min(3),
  password: z.string().min(1),
});

export const registerRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z
    .string()
    .trim()
    .min(3)
    .max(180)
    .refine((value) => value.includes("@")),
  password: z.string().min(8).max(200),
});

export const categoryWriteSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(8000).optional(),
  icon: z.string().max(40).optional(),
  visibility: categoryVisibilitySchema.optional(),
  parentId: z.string().nullable().optional(),
});

export const categoryUpdateSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(8000).optional(),
  icon: z.string().max(40).optional(),
  visibility: categoryVisibilitySchema.optional(),
});

export const reorderCategoriesSchema = z.object({
  parentId: z.string().nullable(),
  orderedIds: z.array(z.string()).min(1),
});

export const moveCategorySchema = z.object({
  parentId: z.string().nullable(),
  index: z.number().int().min(0),
});

export const subBrandWriteSchema = z.object({
  name: z.string().min(1).max(80),
});

export const colorValueSchema = z.object({
  label: z.string().trim().min(1).max(40),
  value: z.string().trim().min(1).max(80),
});

export const guidelineImageSchema = z.object({
  id: z.string().min(1).max(80),
  storageKey: z.string().regex(/^pages\/[A-Za-z0-9-]+$/),
  originalName: z.string().min(1).max(180),
  contentType: z.enum(["image/jpeg", "image/png", "image/gif", "image/webp"]),
});

export const guidelineFileSchema = z.object({
  id: z.string().min(1).max(80),
  storageKey: z.string().regex(/^pages\/[A-Za-z0-9-]+$/).optional(),
  assetId: z.string().min(1).max(80).optional(),
  originalName: z.string().min(1).max(180),
  contentType: z.string().min(1).max(120),
  sizeBytes: z.number().int().nonnegative(),
  colors: z.array(colorValueSchema).max(12).optional().default([]),
  styles: z.array(z.string().trim().min(1).max(40)).max(24).optional().default([]),
}).refine((file) => Boolean(file.storageKey) !== Boolean(file.assetId), {
  message: "A file comes from an upload or from the library.",
});

export const guidelineCombinationSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().max(120).default(""),
  note: z.string().max(4000).default(""),
  colorIds: z.array(z.string().min(1).max(80)).max(4).default([]),
});

export const guidelineBlockSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.enum(["title", "text", "assets", "pictures", "combinations"]),
  body: z.string().max(32000).default(""),
});

export type GuidelineBlock = z.infer<typeof guidelineBlockSchema>;

const guidelineBlockTypes = ["title", "text", "assets", "pictures", "combinations"] as const;

function layoutBlockId(sectionId: string, suffix: string): string {
  return (sectionId + "-" + suffix).slice(0, 80);
}

export function layoutBlocks(section: {
  id: string;
  kind?: string;
  body?: string;
  blocks?: Array<{ id?: string; type?: string; body?: string }>;
  images?: unknown[];
  files?: unknown[];
  combinations?: unknown[];
}): GuidelineBlock[] {
  const incoming = section.blocks ?? [];
  if (incoming.length === 0) {
    const blocks: GuidelineBlock[] = [
      { id: layoutBlockId(section.id, "title"), type: "title", body: "" },
      { id: layoutBlockId(section.id, "text"), type: "text", body: (section.body ?? "").slice(0, 32000) },
    ];
    if (section.kind === "files") {
      blocks.push({ id: layoutBlockId(section.id, "assets"), type: "assets", body: "" });
    } else if (section.kind === "combinations") {
      blocks.push({ id: layoutBlockId(section.id, "combinations"), type: "combinations", body: "" });
    } else {
      blocks.push({ id: layoutBlockId(section.id, "pictures"), type: "pictures", body: "" });
    }
    if (section.kind !== "files" && (section.files?.length ?? 0) > 0) {
      blocks.push({ id: layoutBlockId(section.id, "assets"), type: "assets", body: "" });
    }
    if (section.kind !== "text" && (section.images?.length ?? 0) > 0) {
      blocks.push({ id: layoutBlockId(section.id, "pictures"), type: "pictures", body: "" });
    }
    if (section.kind !== "combinations" && (section.combinations?.length ?? 0) > 0) {
      blocks.push({ id: layoutBlockId(section.id, "combinations"), type: "combinations", body: "" });
    }
    return blocks;
  }

  const next: GuidelineBlock[] = [];
  let hasTitle = false;
  let texts = 0;
  const seen = { assets: false, pictures: false, combinations: false };
  for (const block of incoming) {
    if (!block || !guidelineBlockTypes.includes(block.type as (typeof guidelineBlockTypes)[number])) {
      continue;
    }
    const type = block.type as GuidelineBlock["type"];
    const id = block.id && block.id.length <= 80 ? block.id : layoutBlockId(section.id, type + "-" + next.length);
    if (type === "title") {
      if (hasTitle) {
        continue;
      }
      hasTitle = true;
      next.push({ id, type, body: "" });
    } else if (type === "text") {
      if (texts >= 8) {
        continue;
      }
      texts += 1;
      next.push({ id, type, body: (block.body ?? "").slice(0, 32000) });
    } else if (!seen[type]) {
      seen[type] = true;
      next.push({ id, type, body: "" });
    }
  }
  if (!hasTitle) {
    next.unshift({ id: layoutBlockId(section.id, "title"), type: "title", body: "" });
  }
  if ((section.files?.length ?? 0) > 0 && !seen.assets) {
    next.push({ id: layoutBlockId(section.id, "assets"), type: "assets", body: "" });
  }
  if ((section.images?.length ?? 0) > 0 && !seen.pictures) {
    next.push({ id: layoutBlockId(section.id, "pictures"), type: "pictures", body: "" });
  }
  if ((section.kind === "combinations" || (section.combinations?.length ?? 0) > 0) && !seen.combinations) {
    next.push({ id: layoutBlockId(section.id, "combinations"), type: "combinations", body: "" });
  }
  return next.slice(0, 16);
}

export const guidelineSectionSchema = z.object({
  id: z.string().min(1).max(80),
  title: z.string().max(120),
  kind: z.enum(["files", "text", "combinations"]).default("text"),
  body: z.string().max(32000).default(""),
  images: z.array(guidelineImageSchema).max(12).default([]),
  files: z.array(guidelineFileSchema).max(40).default([]),
  combinations: z.array(guidelineCombinationSchema).max(30).default([]),
  blocks: z.array(guidelineBlockSchema).max(16).optional(),
});

export const guidelinePageSchema = z.object({
  intro: z.string().max(16000),
  sections: z.array(guidelineSectionSchema).max(30),
});

export type GuidelinePage = z.infer<typeof guidelinePageSchema>;

export const assetRenameSchema = z.object({
  name: z.string().trim().min(1).max(180),
});

export const assetFeaturedSchema = z.object({
  featured: z.boolean(),
});

export const assetSimplifiedSchema = z.object({
  includeInSimplified: z.boolean(),
});

export const assetCreatorSchema = z.object({
  creator: z.string().trim().max(180),
});

export const assetFileCopySchema = z.object({
  sourceId: z.string().min(1).max(80),
});

export const fontStyleWriteSchema = z.object({
  id: z.string().trim().regex(/^[A-Za-z0-9-]{1,80}$/),
  style: z.string().trim().min(1).max(40),
});

export function normalizeAssetLink(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.href.length > 2000) {
    return null;
  }
  return url.href;
}

export const assetWriteSchema = z.object({
  name: z.string().trim().min(1).max(180),
  creator: z.string().trim().max(180).optional(),
  description: z.string().max(8000).optional(),
  usageInstructions: z.string().max(8000).optional(),
  categoryId: z.string().nullable().optional(),
  subBrandId: z.string().nullable().optional(),
  status: assetStatusSchema.optional(),
  includeInSimplified: z.boolean().optional(),
  featured: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  colors: z.array(colorValueSchema).max(12).optional(),
  fonts: z.array(fontStyleWriteSchema).max(24).optional(),
  link: z.string().max(2000).optional(),
}).superRefine((asset, context) => {
  const ids = new Set<string>();
  for (const font of asset.fonts ?? []) {
    if (ids.has(font.id)) {
      context.addIssue({ code: "custom", message: "Each font style needs its own id.", path: ["fonts"] });
      return;
    }
    ids.add(font.id);
  }
  if (asset.link !== undefined && normalizeAssetLink(asset.link) === null) {
    context.addIssue({ code: "custom", message: "Use an http or https link.", path: ["link"] });
  }
});

export type AssetWrite = z.infer<typeof assetWriteSchema>;
export type CategoryWrite = z.infer<typeof categoryWriteSchema>;

export { defaultHomeScreen, homeCardSchema, homeScreenInputSchema } from "./home-screen.ts";
export type { HomeCard, HomeScreenInput } from "./home-screen.ts";
export { BRAND_GUIDELINE_PAGES, BRAND_GUIDELINE_VERSION } from "./brand-guidelines.ts";
export type { BrandGuidelineDocument } from "./brand-guidelines.ts";
