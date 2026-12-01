import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { deleteAccessForVersion, deleteAccessRequest, listAccessRequests } from "./access-requests.ts";
import type { AppDatabase } from "./client.ts";
import { simplifiedVersions } from "./schema.ts";

export type SimplifiedRecipient = {
  userId: string | null;
  email: string;
  name: string;
};

export type SimplifiedVersion = {
  id: string;
  name: string;
  token: string;
  expiresOn: string;
  assetIds: string[];
  recipients: SimplifiedRecipient[];
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
};

type VersionRow = {
  id: string;
  name: string;
  token: string;
  expiresOn: string;
  assetIds: string;
  recipients: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
};

export function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function utcDayOffset(days: number, now = new Date()): string {
  const date = new Date(now);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function simplifiedVersionActive(expiresOn: string, now = new Date()): boolean {
  return expiresOn >= utcDay(now);
}

export async function listSimplifiedVersions(db: AppDatabase): Promise<SimplifiedVersion[]> {
  const rows = await db.select().from(simplifiedVersions);
  return rows.map(presentVersion);
}

export async function getSimplifiedVersion(db: AppDatabase, id: string): Promise<SimplifiedVersion | null> {
  const rows = await db.select().from(simplifiedVersions).where(eq(simplifiedVersions.id, id));
  return rows[0] ? presentVersion(rows[0]) : null;
}

export async function findSimplifiedVersionByToken(db: AppDatabase, token: string): Promise<SimplifiedVersion | null> {
  const rows = await db.select().from(simplifiedVersions).where(eq(simplifiedVersions.token, token));
  return rows[0] ? presentVersion(rows[0]) : null;
}

export async function createSimplifiedVersion(
  db: AppDatabase,
  input: {
    name: string;
    token: string;
    expiresOn: string;
    assetIds: string[];
    recipients: SimplifiedRecipient[];
    createdBy: string;
  },
): Promise<SimplifiedVersion> {
  const now = new Date();
  const id = randomUUID();
  await db.insert(simplifiedVersions).values({
    id,
    name: input.name,
    token: input.token,
    expiresOn: input.expiresOn,
    assetIds: JSON.stringify(input.assetIds),
    recipients: JSON.stringify(input.recipients),
    createdBy: input.createdBy,
    createdAt: now,
    updatedAt: now,
  });
  const created = await getSimplifiedVersion(db, id);
  if (!created) {
    throw new Error("The simplified version could not be saved.");
  }
  return created;
}

export async function updateSimplifiedVersion(
  db: AppDatabase,
  id: string,
  patch: {
    name?: string;
    expiresOn?: string;
    assetIds?: string[];
    recipients?: SimplifiedRecipient[];
  },
): Promise<SimplifiedVersion | null> {
  const current = await getSimplifiedVersion(db, id);
  if (!current) {
    return null;
  }
  await db
    .update(simplifiedVersions)
    .set({
      name: patch.name ?? current.name,
      expiresOn: patch.expiresOn ?? current.expiresOn,
      assetIds: JSON.stringify(patch.assetIds ?? current.assetIds),
      recipients: JSON.stringify(patch.recipients ?? current.recipients),
      updatedAt: new Date(),
    })
    .where(eq(simplifiedVersions.id, id));
  return getSimplifiedVersion(db, id);
}

export async function deleteSimplifiedVersion(db: AppDatabase, id: string): Promise<boolean> {
  const current = await getSimplifiedVersion(db, id);
  if (!current) {
    return false;
  }
  await deleteAccessForVersion(db, id);
  await db.delete(simplifiedVersions).where(eq(simplifiedVersions.id, id));
  return true;
}

export async function purgeExpiredSimplifiedVersions(db: AppDatabase, now = new Date()): Promise<void> {
  const versions = await listSimplifiedVersions(db);
  const live = new Set<string>();
  for (const version of versions) {
    if (simplifiedVersionActive(version.expiresOn, now)) {
      live.add(version.id);
      continue;
    }
    await deleteSimplifiedVersion(db, version.id);
  }
  const requests = await listAccessRequests(db);
  for (const request of requests) {
    if (request.versionId && !live.has(request.versionId)) {
      await deleteAccessRequest(db, request.id);
    }
  }
}

function presentVersion(row: VersionRow): SimplifiedVersion {
  return {
    id: row.id,
    name: row.name,
    token: row.token,
    expiresOn: row.expiresOn,
    assetIds: readIds(row.assetIds),
    recipients: readRecipients(row.recipients),
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function readIds(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function readRecipients(value: string): SimplifiedRecipient[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.flatMap((item) => {
      if (!item || typeof item !== "object") {
        return [];
      }
      const record = item as { userId?: unknown; email?: unknown; name?: unknown };
      if (typeof record.email !== "string") {
        return [];
      }
      return [
        {
          userId: typeof record.userId === "string" ? record.userId : null,
          email: record.email,
          name: typeof record.name === "string" && record.name.trim() ? record.name : record.email,
        },
      ];
    });
  } catch {
    return [];
  }
}
