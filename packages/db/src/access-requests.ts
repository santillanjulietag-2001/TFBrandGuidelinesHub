import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { AppDatabase } from "./client.ts";
import { accessPasses, accessRequests } from "./schema.ts";

export type AccessRequestStatus = "pending" | "approved" | "declined";

export type AccessRequestPerson = {
  name: string;
  email: string;
};

export type AccessRequest = {
  id: string;
  versionId: string | null;
  versionName: string;
  expiresOn: string;
  name: string;
  email: string;
  note: string;
  status: AccessRequestStatus;
  declineReason: string;
  batchId: string;
  submittedBy: string;
  createdAt: Date;
  updatedAt: Date;
};

type AccessRequestRow = {
  id: string;
  versionId: string | null;
  versionName: string;
  expiresOn: string;
  name: string;
  email: string;
  note: string;
  status: string;
  declineReason: string;
  batchId: string;
  submittedBy: string;
  createdAt: Date;
  updatedAt: Date;
};

export type AccessRequestSubmission = {
  outcome: "created" | "pending" | "approved";
  requestId: string;
  people: AccessRequestPerson[];
  already: { name: string; email: string; outcome: "pending" | "approved" }[];
};

export async function listAccessRequests(db: AppDatabase): Promise<AccessRequest[]> {
  const rows = await db.select().from(accessRequests);
  return rows
    .map(presentRequest)
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
}

export async function getAccessRequest(db: AppDatabase, id: string): Promise<AccessRequest | null> {
  const rows = await db.select().from(accessRequests).where(eq(accessRequests.id, id));
  return rows[0] ? presentRequest(rows[0]) : null;
}

export async function submitAccessRequest(
  db: AppDatabase,
  input: {
    versionId: string | null;
    versionName: string;
    expiresOn: string;
    name: string;
    email: string;
    note: string;
    people?: AccessRequestPerson[];
  },
): Promise<AccessRequestSubmission> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  const note = input.note.trim();
  const teammates = cleanPeople(input.people ?? [], email);
  const now = new Date();
  const open = await findOpenRequest(db, email);
  let requestId = open?.id ?? "";
  let batchId = open?.batchId ?? "";
  let outcome: AccessRequestSubmission["outcome"] = "created";

  if (open) {
    outcome = open.status === "approved" ? "approved" : "pending";
  } else {
    requestId = randomUUID();
    if (teammates.length > 0) {
      batchId = randomUUID();
    }
    await db.insert(accessRequests).values({
      id: requestId,
      versionId: input.versionId,
      versionName: input.versionName,
      expiresOn: input.expiresOn,
      name,
      email,
      note,
      status: "pending",
      batchId,
      submittedBy: email,
      createdAt: now,
      updatedAt: now,
    });
  }

  const people: AccessRequestPerson[] = [];
  const already: AccessRequestSubmission["already"] = [];
  for (const person of teammates) {
    const existing = await findOpenRequest(db, person.email);
    if (existing) {
      already.push({
        name: person.name,
        email: person.email,
        outcome: existing.status === "approved" ? "approved" : "pending",
      });
      continue;
    }
    if (!batchId) {
      batchId = randomUUID();
      await db.update(accessRequests).set({
        batchId,
        submittedBy: email,
        updatedAt: new Date(),
      }).where(eq(accessRequests.id, requestId));
    }
    await db.insert(accessRequests).values({
      id: randomUUID(),
      versionId: input.versionId,
      versionName: input.versionName,
      expiresOn: input.expiresOn,
      name: person.name,
      email: person.email,
      note,
      status: "pending",
      batchId,
      submittedBy: email,
      createdAt: now,
      updatedAt: now,
    });
    people.push(person);
  }

  return { outcome, requestId, people, already };
}

export async function addAccessPass(db: AppDatabase, requestId: string, tokenHash: string): Promise<void> {
  await db.insert(accessPasses).values({
    tokenHash,
    requestId,
    createdAt: new Date(),
  });
}

export async function findAccessRequestByPass(db: AppDatabase, tokenHash: string): Promise<AccessRequest | null> {
  const passes = await db.select().from(accessPasses).where(eq(accessPasses.tokenHash, tokenHash));
  const pass = passes[0];
  if (!pass) {
    return null;
  }
  return getAccessRequest(db, pass.requestId);
}

export async function deleteAccessRequest(db: AppDatabase, id: string): Promise<void> {
  await db.delete(accessPasses).where(eq(accessPasses.requestId, id));
  await db.delete(accessRequests).where(eq(accessRequests.id, id));
}

export async function deleteAccessForVersion(db: AppDatabase, versionId: string): Promise<void> {
  const rows = await db.select({ id: accessRequests.id }).from(accessRequests).where(eq(accessRequests.versionId, versionId));
  for (const row of rows) {
    await deleteAccessRequest(db, row.id);
  }
}

export async function setAccessRequestStatus(
  db: AppDatabase,
  id: string,
  status: AccessRequestStatus,
  reason = "",
): Promise<AccessRequest | null> {
  const current = await getAccessRequest(db, id);
  if (!current) {
    return null;
  }
  await db.update(accessRequests).set({
    status,
    declineReason: status === "declined" ? reason.trim() : "",
    updatedAt: new Date(),
  }).where(eq(accessRequests.id, id));
  return getAccessRequest(db, id);
}

async function findOpenRequest(db: AppDatabase, email: string): Promise<AccessRequest | null> {
  const rows = await db.select().from(accessRequests).where(eq(accessRequests.email, email));
  const matches = rows
    .map(presentRequest)
    .filter((request) => request.status === "pending" || request.status === "approved")
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
  return matches.find((request) => request.status === "approved") ?? matches.find((request) => request.status === "pending") ?? null;
}

function cleanPeople(people: AccessRequestPerson[], requester: string): AccessRequestPerson[] {
  const seen = new Set<string>([requester]);
  const cleaned: AccessRequestPerson[] = [];
  for (const person of people) {
    const nextEmail = person.email.trim().toLowerCase();
    const nextName = person.name.trim();
    if (!nextName || !nextEmail || seen.has(nextEmail)) {
      continue;
    }
    seen.add(nextEmail);
    cleaned.push({ name: nextName, email: nextEmail });
  }
  return cleaned;
}

function presentRequest(row: AccessRequestRow): AccessRequest {
  return {
    id: row.id,
    versionId: row.versionId,
    versionName: row.versionName,
    expiresOn: row.expiresOn,
    name: row.name,
    email: row.email,
    note: row.note,
    status: row.status === "approved" || row.status === "declined" ? row.status : "pending",
    declineReason: row.status === "declined" ? row.declineReason.trim() : "",
    batchId: row.batchId,
    submittedBy: row.submittedBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
