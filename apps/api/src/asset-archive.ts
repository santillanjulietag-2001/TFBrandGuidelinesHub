import { getAsset, listAssetDownloadFiles, type AppDatabase } from "@tfhub/db";
import type { FastifyReply } from "fastify";
import { zipEntryName, zipStored } from "./archive.ts";
import { contentDisposition } from "./file-response.ts";
import type { FileStorage } from "./storage/file-storage.ts";

export async function sendAssetArchive(
  reply: FastifyReply,
  db: AppDatabase,
  storage: FileStorage,
  assetId: string,
): Promise<FastifyReply> {
  const asset = await getAsset(db, assetId);
  const files = asset ? await listAssetDownloadFiles(db, assetId) : null;
  if (!asset || !files || files.length === 0) {
    return reply.code(404).send({ message: "This asset has no files to download." });
  }
  const used = new Set<string>();
  let bytes: Uint8Array;
  try {
    const entries = [];
    for (const file of files) {
      entries.push({
        name: zipEntryName(file.originalName, used),
        bytes: await storage.read(file.storageKey),
      });
    }
    bytes = zipStored(entries);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The zip could not be built.";
    return reply.code(400).send({ message });
  }
  reply.header("x-content-type-options", "nosniff");
  reply.header("content-type", "application/zip");
  reply.header("content-disposition", contentDisposition("attachment", archiveFileName(asset.name)));
  return reply.send(Buffer.from(bytes));
}

function archiveFileName(name: string): string {
  const cleaned = name.trim().replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").slice(0, 80) || "download";
  const base = cleaned.toLowerCase().endsWith(".zip") ? cleaned.slice(0, -4).trim() || "download" : cleaned;
  return base + ".zip";
}
