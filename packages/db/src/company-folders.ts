import type { AppDatabase } from "./client.ts";
import { readAppMeta, writeAppMeta } from "./home.ts";

export const COMPANY_FOLDERS = [
  "Logos",
  "Color",
  "Typography",
  "Graphic Device",
  "Illustrations",
  "Art Direction",
  "Tone of Voice",
  "Guidelines in PDF",
  "Full Guidelines in Figma",
  "Michelin Co-Branding",
  "Gift Card",
] as const;

const RETIRED_FOLDERS_KEY = "retired_company_folders";

export async function retiredCompanyFolders(db: AppDatabase): Promise<Set<string>> {
  const raw = await readAppMeta(db, RETIRED_FOLDERS_KEY);
  if (!raw) {
    return new Set();
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return new Set();
    }
    return new Set(parsed.filter((item): item is string => typeof item === "string" && item.length > 0));
  } catch {
    return new Set();
  }
}

export async function retireCompanyFolders(db: AppDatabase, names: readonly string[]): Promise<void> {
  const next = names.filter((name) => (COMPANY_FOLDERS as readonly string[]).includes(name));
  if (next.length === 0) {
    return;
  }
  const retired = await retiredCompanyFolders(db);
  let changed = false;
  for (const name of next) {
    if (!retired.has(name)) {
      retired.add(name);
      changed = true;
    }
  }
  if (!changed) {
    return;
  }
  await writeAppMeta(db, RETIRED_FOLDERS_KEY, JSON.stringify([...retired]));
}
