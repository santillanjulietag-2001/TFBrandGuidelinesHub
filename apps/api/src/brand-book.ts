import type { DatabaseSync } from "node:sqlite";
import type { AppDatabase } from "@tfhub/db";
import { getGuidelinePage, getSampleBrand, listCategories, saveGuidelinePage } from "@tfhub/db";
import { BRAND_GUIDELINE_PAGES, BRAND_GUIDELINE_VERSION, guidelinePageSchema } from "@tfhub/shared";

const MARKER_KEY = "brand_book_pages";

const FOLDER_DESCRIPTIONS: Record<string, string> = {
  Logos: "The Fork symbol, lock-ups, colour, sizing and partner rules.",
  Color: "Pea, the supporting greens, the complementary palette and how to combine them.",
  Typography: "Valizas, Montserrat, and the hero, headline and helpful system.",
  "Graphic Device": "The shapes of the brand: how they are built, how radiating and singular forms are used, and the files to download.",
  "Tone of Voice": "The voice, the principles, the house rules and how the tone flexes for B2C, B2B and internal.",
};

export async function applyBrandBookPages(db: AppDatabase, sqlite: DatabaseSync): Promise<void> {
  const brand = await getSampleBrand(db);
  if (!brand) {
    return;
  }

  const folders = await listCategories(db, brand.id);
  const now = Date.now();
  const updateDescription = sqlite.prepare(
    "UPDATE categories SET description = ?, updated_at = ? WHERE id = ? AND description = ''",
  );

  for (const folder of folders) {
    const document = BRAND_GUIDELINE_PAGES[folder.name];
    if (!document) {
      continue;
    }
    const description = FOLDER_DESCRIPTIONS[folder.name];
    if (description) {
      updateDescription.run(description, now, folder.id);
    }
    if (await getGuidelinePage(db, folder.id)) {
      continue;
    }
    const parsed = guidelinePageSchema.safeParse(document);
    if (!parsed.success) {
      throw new Error("The " + folder.name + " page does not match the guideline format.");
    }
    await saveGuidelinePage(db, folder.id, JSON.stringify(parsed.data));
  }

  sqlite
    .prepare(
      "INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run(MARKER_KEY, BRAND_GUIDELINE_VERSION);
}
