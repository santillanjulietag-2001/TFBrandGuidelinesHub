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

export const categoryCoverSchema = z.union([
  z.object({
    storageKey: z.string().regex(/^(pages|covers)\/[A-Za-z0-9-]+$/),
    contentType: z.enum(["image/jpeg", "image/png", "image/gif", "image/webp", "image/svg+xml"]),
  }),
  z.object({
    assetId: z.string().min(1).max(80),
  }),
]);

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

export const pictureDisplaySizeSchema = z.enum(["small", "medium", "large"]);

export type PictureDisplaySize = z.infer<typeof pictureDisplaySizeSchema>;

export const guidelineImageSchema = z.object({
  id: z.string().min(1).max(80),
  storageKey: z.string().regex(/^pages\/[A-Za-z0-9-]+$/),
  originalName: z.string().min(1).max(180),
  contentType: z.enum(["image/jpeg", "image/png", "image/gif", "image/webp", "video/mp4", "video/quicktime"]),
  blockId: z.string().min(1).max(80).optional(),
  displaySize: pictureDisplaySizeSchema.optional(),
});

export const guidelineGroupSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(40),
  note: z.string().trim().max(600).optional(),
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
  groupId: z.string().min(1).max(80).optional(),
  blockId: z.string().min(1).max(80).optional(),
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
  columns: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
});

export type GuidelineBlock = z.infer<typeof guidelineBlockSchema>;

const guidelineBlockTypes = ["title", "text", "assets", "pictures", "combinations"] as const;

function layoutBlockId(sectionId: string, suffix: string): string {
  return (sectionId + "-" + suffix).slice(0, 80);
}

function laidOutBlock(id: string, type: GuidelineBlock["type"], body: string, columns?: number): GuidelineBlock {
  if ((type === "text" || type === "pictures" || type === "assets") && (columns === 2 || columns === 3)) {
    return { id, type, body, columns };
  }
  return { id, type, body };
}

export function layoutBlocks(section: {
  id: string;
  title?: string;
  kind?: string;
  body?: string;
  blocks?: Array<{ id?: string; type?: string; body?: string; columns?: number }>;
  images?: unknown[];
  files?: unknown[];
  combinations?: unknown[];
}): GuidelineBlock[] {
  const pageTitle = (section.title ?? "").trim().slice(0, 120);
  const incoming = section.blocks ?? [];
  if (incoming.length === 0) {
    const blocks: GuidelineBlock[] = [
      { id: layoutBlockId(section.id, "title"), type: "title", body: pageTitle },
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
  let titles = 0;
  let texts = 0;
  let pictures = 0;
  let assets = 0;
  let hasCombinations = false;
  for (const block of incoming) {
    if (!block || !guidelineBlockTypes.includes(block.type as (typeof guidelineBlockTypes)[number])) {
      continue;
    }
    const type = block.type as GuidelineBlock["type"];
    const id = block.id && block.id.length <= 80 ? block.id : layoutBlockId(section.id, type + "-" + next.length);
    if (type === "title") {
      if (titles >= 8) {
        continue;
      }
      titles += 1;
      next.push(laidOutBlock(id, type, (block.body ?? "").trim().slice(0, 120), block.columns));
    } else if (type === "text") {
      if (texts >= 8) {
        continue;
      }
      texts += 1;
      next.push(laidOutBlock(id, type, (block.body ?? "").slice(0, 32000), block.columns));
    } else if (type === "pictures") {
      if (pictures >= 8) {
        continue;
      }
      pictures += 1;
      next.push(laidOutBlock(id, type, "", block.columns));
    } else if (type === "assets") {
      if (assets >= 8) {
        continue;
      }
      assets += 1;
      next.push(laidOutBlock(id, type, "", block.columns));
    } else if (!hasCombinations) {
      hasCombinations = true;
      next.push(laidOutBlock(id, type, "", block.columns));
    }
  }
  if (titles === 0) {
    next.unshift({ id: layoutBlockId(section.id, "title"), type: "title", body: pageTitle });
  } else {
    const firstTitle = next.find((block) => block.type === "title");
    if (firstTitle && !firstTitle.body && pageTitle) {
      firstTitle.body = pageTitle;
    }
  }
  if ((section.files?.length ?? 0) > 0 && assets === 0) {
    next.push({ id: layoutBlockId(section.id, "assets"), type: "assets", body: "" });
  }
  if ((section.images?.length ?? 0) > 0 && pictures === 0) {
    next.push({ id: layoutBlockId(section.id, "pictures"), type: "pictures", body: "" });
  }
  if ((section.kind === "combinations" || (section.combinations?.length ?? 0) > 0) && !hasCombinations) {
    next.push({ id: layoutBlockId(section.id, "combinations"), type: "combinations", body: "" });
  }
  return next.slice(0, 16);
}

function ownedByBlock<T extends { blockId?: string }>(
  items: T[],
  blocks: Array<{ id: string; type: string }>,
  blockId: string,
  type: string,
): T[] {
  const ids = blocks.filter((block) => block.type === type).map((block) => block.id);
  const firstId = ids[0] ?? "";
  return items.filter((item) => {
    if (item.blockId && ids.includes(item.blockId)) {
      return item.blockId === blockId;
    }
    return blockId === firstId;
  });
}

export function imagesForBlock<T extends { blockId?: string }>(
  images: T[],
  blocks: Array<{ id: string; type: string }>,
  blockId: string,
): T[] {
  return ownedByBlock(images, blocks, blockId, "pictures");
}

export function filesForBlock<T extends { blockId?: string }>(
  files: T[],
  blocks: Array<{ id: string; type: string }>,
  blockId: string,
): T[] {
  return ownedByBlock(files, blocks, blockId, "assets");
}

export const guidelineSectionSchema = z.object({
  id: z.string().min(1).max(80),
  title: z.string().max(120),
  kind: z.enum(["files", "text", "combinations"]).default("text"),
  body: z.string().max(32000).default(""),
  images: z.array(guidelineImageSchema).max(12).default([]),
  files: z.array(guidelineFileSchema).default([]),
  combinations: z.array(guidelineCombinationSchema).max(30).default([]),
  groups: z.array(guidelineGroupSchema).max(40).default([]),
  blocks: z.array(guidelineBlockSchema).max(16).optional(),
  parentId: z.string().min(1).max(80).optional(),
});

export const guidelinePageSchema = z.object({
  intro: z.string().max(16000),
  sections: z.array(guidelineSectionSchema).max(30),
});

export const moveSectionsSchema = z.object({
  toCategoryId: z.string().min(1).max(80),
  sectionIds: z.array(z.string().min(1).max(80)).min(1).max(30),
  index: z.number().int().min(0),
  sections: z.array(guidelineSectionSchema).max(30).optional(),
});

export type GuidelinePage = z.infer<typeof guidelinePageSchema>;

export const assetRenameSchema = z.object({
  name: z.string().trim().min(1).max(180),
});

export const noteTargetTypeSchema = z.enum(["asset", "category", "section"]);

export const noteWriteSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  targetType: noteTargetTypeSchema,
  targetId: z.string().trim().min(1).max(80),
  categoryId: z.string().trim().max(80).optional(),
  mentionIds: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  assigneeId: z.string().trim().min(1).max(80).nullable().optional(),
});

export const noteStatusSchema = z.object({
  status: z.enum(["open", "done"]),
});

export const noteListSchema = z.object({
  targetType: noteTargetTypeSchema,
  targetId: z.string().trim().min(1).max(80),
});

export type NoteWrite = z.infer<typeof noteWriteSchema>;

export const assetFeaturedSchema = z.object({
  featured: z.boolean(),
});

export const assetSimplifiedSchema = z.object({
  includeInSimplified: z.boolean(),
});

export const simplifiedRecipientSchema = z.object({
  userId: z.string().trim().min(1).max(80).nullable().optional(),
  email: z.string().trim().max(180).optional(),
  name: z.string().trim().max(180).optional(),
});

export const simplifiedVersionWriteSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  expiresOn: z.string().trim().optional(),
  recipients: z.array(simplifiedRecipientSchema).max(80).optional(),
  assetIds: z.array(z.string().trim().min(1).max(80)).max(8000).optional(),
});

export const accessRequestPersonSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().max(180),
});

export const accessRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().max(180),
  note: z.string().trim().max(600).optional(),
  people: z.array(accessRequestPersonSchema).max(20).optional(),
});

export const accessRequestStatusSchema = z.object({
  status: z.enum(["pending", "approved", "declined"]),
  reason: z.string().trim().max(600).optional(),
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

export function embedStylesheetHref(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }
  const attr = trimmed.match(/href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  const imported = trimmed.match(/@import\s+(?:url\(\s*)?["']([^"']+)["']/i);
  let candidate = attr?.[1] || attr?.[2] || attr?.[3] || "";
  if (!candidate && imported) {
    candidate = imported[1] ?? "";
  }
  if (!candidate) {
    candidate = trimmed;
  }
  if (candidate.startsWith("//")) {
    candidate = "https:" + candidate;
  }
  return normalizeAssetLink(candidate);
}

export function embedLinkName(href: string): string {
  const host = (href.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split(/[/?#]/)[0] ?? "").replace(/^www\./, "");
  if (host === "use.typekit.net" || host.endsWith(".typekit.net")) {
    return "Adobe Fonts";
  }
  if (host === "fonts.googleapis.com" || host === "fonts.gstatic.com") {
    return "Google Fonts";
  }
  return host.slice(0, 80) || "Web font";
}

export function embedCode(href: string): string {
  return '<link rel="stylesheet" href="' + href + '">';
}

export const downloadWriteSchema = z.object({
  id: z.string().trim().regex(/^[A-Za-z0-9-]{1,80}$/),
  name: z.string().trim().min(1).max(80),
  href: z.string().max(4000).optional(),
}).superRefine((download, context) => {
  if (download.href !== undefined && embedStylesheetHref(download.href) === null) {
    context.addIssue({ code: "custom", message: "Use an http or https link.", path: ["href"] });
  }
}).transform((download) => ({
  id: download.id,
  name: download.name,
  ...(download.href !== undefined ? { href: embedStylesheetHref(download.href) ?? "" } : {}),
}));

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
  pack: z.boolean().optional(),
  downloads: z.array(downloadWriteSchema).max(40).optional(),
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
  const downloadIds = new Set<string>();
  for (const download of asset.downloads ?? []) {
    if (downloadIds.has(download.id)) {
      context.addIssue({ code: "custom", message: "Each downloadable file needs its own id.", path: ["downloads"] });
      return;
    }
    downloadIds.add(download.id);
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
export {
  placeSectionDrop,
  releaseSection,
  reorderWithinLevel,
  sectionArrangementKey,
  sectionParentId,
  sectionRows,
  sectionsInArrangement,
} from "./section-nest.ts";
export type { Nestable } from "./section-nest.ts";
