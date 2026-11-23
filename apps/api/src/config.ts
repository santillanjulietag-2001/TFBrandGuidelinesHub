import fs from "node:fs";
import path from "node:path";
import { findRepoRoot, loadRepoEnv } from "@tfhub/db";
import {
  databaseDriverSchema,
  storageDriverSchema,
  type DatabaseDriver,
  type StorageDriver,
} from "@tfhub/shared";

export type AppConfig = {
  repoRoot: string;
  databaseDriver: DatabaseDriver;
  databasePath: string;
  storageDriver: StorageDriver;
  storagePath: string;
  apiHost: string;
  apiPort: number;
  webOrigin: string;
  cookieSecure: boolean;
  adminEmail: string;
  adminName: string;
  adminPassword: string;
  assistantApiKey: string;
  assistantBaseUrl: string;
  assistantModel: string;
};

function assertOutsidePublicWeb(repoRoot: string, targetPath: string, label: string): void {
  const publicWeb = path.resolve(repoRoot, "apps/web/public");
  const resolved = path.resolve(targetPath);
  if (resolved === publicWeb || resolved.startsWith(publicWeb + path.sep)) {
    throw new Error(label + " must stay outside apps/web/public");
  }
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const repoRoot = findRepoRoot(import.meta.dirname);
  const databaseDriver = databaseDriverSchema.parse(env.DATABASE_DRIVER ?? "sqlite");
  const storageDriver = storageDriverSchema.parse(env.STORAGE_DRIVER ?? "local");
  const databasePath = path.resolve(repoRoot, env.DATABASE_PATH ?? "data/hub.sqlite");
  const storagePath = path.resolve(repoRoot, env.STORAGE_PATH ?? "data/storage");

  assertOutsidePublicWeb(repoRoot, databasePath, "DATABASE_PATH");
  assertOutsidePublicWeb(repoRoot, storagePath, "STORAGE_PATH");

  return {
    repoRoot,
    databaseDriver,
    databasePath,
    storageDriver,
    storagePath,
    apiHost: env.API_HOST ?? "127.0.0.1",
    apiPort: Number(env.API_PORT ?? 3001),
    webOrigin: env.WEB_ORIGIN ?? "http://127.0.0.1:5173",
    cookieSecure: env.COOKIE_SECURE === "true",
    adminEmail: env.ADMIN_EMAIL?.trim() || "admin@example.com",
    adminName: env.ADMIN_NAME?.trim() || "Julieta Santillan",
    adminPassword: env.ADMIN_PASSWORD ?? "",
    assistantApiKey: env.ASSISTANT_API_KEY?.trim() ?? "",
    assistantBaseUrl: env.ASSISTANT_BASE_URL?.trim() || "https://api.openai.com/v1",
    assistantModel: env.ASSISTANT_MODEL?.trim() || "gpt-4o-mini",
  };
}

export function loadConfig(): AppConfig {
  const repoRoot = findRepoRoot(import.meta.dirname);
  loadRepoEnv(repoRoot);
  return readConfig();
}

export function migrationsFolder(): string {
  return path.resolve(findRepoRoot(import.meta.dirname), "packages/db/migrations");
}

export function assertDirectoryAvailable(directory: string): void {
  fs.mkdirSync(directory, { recursive: true });
  fs.accessSync(directory, fs.constants.W_OK);
}
