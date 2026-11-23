import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { PNG } from "pngjs";
import type { AppDatabase } from "@tfhub/db";
import {
  createColorPalette,
  getAsset,
  getSampleBrand,
  listAssets,
  listCategories,
  replaceAssetFile,
  saveGuidelinePage,
} from "@tfhub/db";
import { BRAND_GUIDELINE_PAGES, guidelinePageSchema } from "@tfhub/shared";
import type { FileStorage } from "./storage/file-storage.ts";

const MARKER_KEY = "color_palettes";
const MARKER_VERSION = "2024.2";

type Swatch = {
  name: string;
  hex: string;
  rgb: string;
  cmyk: string;
  pantone?: string;
  ral?: string;
};

const PRIMARY: Swatch[] = [
  { name: "Pea", hex: "8BFF6E", rgb: "139 255 110", cmyk: "44 0 74 0", pantone: "7487 C" },
  { name: "Kale", hex: "05C15C", rgb: "5 193 92", cmyk: "78 0 86 0", pantone: "2270 C" },
  { name: "Mint", hex: "00665A", rgb: "0 102 90", cmyk: "90 35 58 28", pantone: "569 C" },
];

const SECONDARY: Swatch[] = [
  { name: "Blueberry", hex: "56D0FF", rgb: "86 208 255", cmyk: "58 0 0 0", pantone: "2985 C", ral: "250 70 30" },
  { name: "Grape", hex: "0096FF", rgb: "0 150 255", cmyk: "86 21 0 0", pantone: "2193 C", ral: "5012" },
  { name: "Blackberry", hex: "332D80", rgb: "51 45 128", cmyk: "100 88 0 0", pantone: "3581 C", ral: "5002" },
  { name: "Tangerine", hex: "FCAE18", rgb: "252 174 24", cmyk: "0 34 94 0", pantone: "7409 C", ral: "1033" },
  { name: "Carrot", hex: "F17401", rgb: "241 116 1", cmyk: "0 63 100 0", pantone: "152 C", ral: "2011" },
  { name: "Pumpkin", hex: "963E02", rgb: "150 62 2", cmyk: "0 74 96 46", pantone: "1525 C", ral: "2001" },
  { name: "Rhubarb", hex: "FFB4EC", rgb: "255 180 236", cmyk: "3 39 0 0", pantone: "230 C", ral: "340 70 30" },
  { name: "Radish", hex: "FF6ECC", rgb: "255 110 204", cmyk: "14 76 0 0", pantone: "2375 C", ral: "4005" },
  { name: "Pomegranate", hex: "80293F", rgb: "128 41 63", cmyk: "0 100 29 44", pantone: "208 C", ral: "4002" },
];

const NEUTRAL: Swatch[] = [
  { name: "Squid", hex: "020F19", rgb: "2 15 25", cmyk: "0 0 0 100", pantone: "No Pantone - Recommend use of CMYK", ral: "9017" },
  { name: "Parsnip", hex: "FFFFEC", rgb: "255 255 236", cmyk: "0 0 11 0", pantone: "No Pantone - Recommend use of CMYK", ral: "1013" },
];

const PALETTES: { name: string; sectionId: string; swatches: Swatch[] }[] = [
  { name: "Primary Palette", sectionId: "primary-palette", swatches: PRIMARY },
  { name: "Secondary Palette", sectionId: "secondary-palette", swatches: SECONDARY },
  { name: "Neutral Palette", sectionId: "neutral-palette", swatches: NEUTRAL },
];

type SavedAsset = NonNullable<Awaited<ReturnType<typeof getAsset>>>;

export async function ensureColorPalettes(
  db: AppDatabase,
  sqlite: DatabaseSync,
  storage: FileStorage,
): Promise<void> {
  const marker = sqlite.prepare("SELECT value FROM app_meta WHERE key = ?").get(MARKER_KEY) as { value: string } | undefined;
  if (marker?.value === MARKER_VERSION) {
    return;
  }
  const brand = await getSampleBrand(db);
  const user = sqlite.prepare("SELECT id FROM users ORDER BY created_at ASC LIMIT 1").get() as { id: string } | undefined;
  if (!brand || !user) {
    return;
  }
  const colorFolder = (await listCategories(db, brand.id)).find((folder) => folder.name === "Color");
  if (!colorFolder) {
    return;
  }

  const linked = [];
  for (const palette of PALETTES) {
    const group = await ensurePalette(db, storage, {
      brandId: brand.id,
      categoryId: colorFolder.id,
      createdBy: user.id,
      name: palette.name,
      swatches: palette.swatches,
    });
    linked.push({ sectionId: palette.sectionId, group });
  }

  const parsed = guidelinePageSchema.safeParse(structuredClone(BRAND_GUIDELINE_PAGES.Color));
  if (!parsed.success) {
    throw new Error("The Color page does not match the guideline format.");
  }
  for (const item of linked) {
    const section = parsed.data.sections.find((entry) => entry.id === item.sectionId);
    if (!section || !item.group) {
      continue;
    }
    section.files = item.group.files;
  }
  await saveGuidelinePage(db, colorFolder.id, JSON.stringify(parsed.data));
  sqlite
    .prepare("INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(MARKER_KEY, MARKER_VERSION);
}

async function ensurePalette(
  db: AppDatabase,
  storage: FileStorage,
  input: {
    brandId: string;
    categoryId: string;
    createdBy: string;
    name: string;
    swatches: Swatch[];
  },
): Promise<{ files: PageFileLink[] } | null> {
  const existing = (await listAssets(db, input.brandId)).find(
    (asset) => asset.name === input.name && asset.palette?.role === "group",
  );
  const created = existing
    ? null
    : await createColorPalette(db, {
        brandId: input.brandId,
        categoryId: input.categoryId,
        name: input.name,
        description: "Each color is its own asset. They stay together as one palette.",
        createdBy: input.createdBy,
        swatches: input.swatches.map(colorValues),
      });
  const groupId = existing?.id ?? created?.palette.id;
  if (!groupId) {
    return null;
  }
  const group = await getAsset(db, groupId);
  if (!group || group.palette?.role !== "group") {
    return null;
  }

  const members: SavedAsset[] = [];
  for (const [index, memberId] of group.palette.memberIds.entries()) {
    const member = await getAsset(db, memberId);
    const swatch = input.swatches[index];
    if (!member || !swatch) {
      continue;
    }
    if (!member.file) {
      await storePng(db, storage, member.id, swatch.name + ".png", solidPng(swatch.hex, 800, 480));
    }
    const saved = await getAsset(db, member.id);
    if (saved) {
      members.push(saved);
    }
  }

  if (!group.file) {
    await storePng(db, storage, group.id, input.name + ".png", stripPng(input.swatches.map((swatch) => swatch.hex)));
  }
  const savedGroup = await getAsset(db, group.id);
  const files = [savedGroup, ...members].flatMap((asset) => (asset ? fileLink(asset) : []));
  return { files };
}

type PageFileLink = {
  id: string;
  assetId: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  colors: [];
  styles: [];
};

function fileLink(asset: SavedAsset): PageFileLink[] {
  if (!asset.file) {
    return [];
  }
  return [{
    id: randomUUID(),
    assetId: asset.id,
    originalName: asset.file.originalName,
    contentType: asset.file.contentType,
    sizeBytes: asset.file.sizeBytes,
    colors: [],
    styles: [],
  }];
}

function colorValues(swatch: Swatch): { name: string; colors: { label: string; value: string }[] } {
  const colors = [
    { label: "HEX", value: "#" + swatch.hex },
    { label: "RGB", value: swatch.rgb },
    { label: "CMYK", value: swatch.cmyk },
  ];
  if (swatch.pantone) {
    colors.push({ label: "Pantone", value: swatch.pantone });
  }
  if (swatch.ral) {
    colors.push({ label: "RAL", value: swatch.ral });
  }
  return { name: swatch.name, colors };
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

function solidPng(hex: string, width: number, height: number): Buffer {
  const png = new PNG({ width, height });
  fill(png, 0, 0, width, height, hex);
  return PNG.sync.write(png);
}

function stripPng(hexes: string[]): Buffer {
  const swatchWidth = 180;
  const swatchHeight = 220;
  const gap = 16;
  const pad = 24;
  const width = pad * 2 + hexes.length * swatchWidth + (hexes.length - 1) * gap;
  const height = pad * 2 + swatchHeight;
  const png = new PNG({ width, height });
  fill(png, 0, 0, width, height, "F4F1EA");
  hexes.forEach((hex, index) => {
    const x = pad + index * (swatchWidth + gap);
    fill(png, x, pad, swatchWidth, swatchHeight, hex);
  });
  return PNG.sync.write(png);
}

function fill(png: PNG, x: number, y: number, width: number, height: number, hex: string): void {
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  for (let row = y; row < y + height; row += 1) {
    for (let column = x; column < x + width; column += 1) {
      const index = (row * png.width + column) * 4;
      png.data[index] = red;
      png.data[index + 1] = green;
      png.data[index + 2] = blue;
      png.data[index + 3] = 255;
    }
  }
}
