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
  webRoot: string;
  cookieSecure: boolean;
  adminEmail: string;
  adminName: string;
  adminPassword: string;
  assistantApiKey: string;
  assistantBaseUrl: string;
  assistantModel: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPassword: string;
  mailFrom: string;
};

function assertOutsidePublicWeb(repoRoot: string, targetPath: string, label: string): void {
  const publicWeb = path.resolve(repoRoot, "apps/web/public");
  const resolved = path.resolve(targetPath);
  if (resolved === publicWeb || resolved.startsWith(publicWeb + path.sep)) {
    throw new Error(label + " must stay outside apps/web/public");
  }
}

function readSmtpPort(env: NodeJS.ProcessEnv): number {
  const raw = env.SMTP_PORT?.trim() || "587";
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_PORT must be a whole number from 1 to 65535.");
  }
  return port;
}

function readPort(env: NodeJS.ProcessEnv): number {
  const raw = env.PORT ?? env.API_PORT ?? "3001";
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a whole number from 1 to 65535.");
  }
  return port;
}

function readWebOrigin(env: NodeJS.ProcessEnv): string {
  const configured = env.WEB_ORIGIN?.trim();
  if (configured) {
    return configured;
  }
  const domain = env.RAILWAY_PUBLIC_DOMAIN?.trim();
  if (domain) {
    return "https://" + domain;
  }
  return "http://127.0.0.1:5173";
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const repoRoot = findRepoRoot(import.meta.dirname);
  const databaseDriver = databaseDriverSchema.parse(env.DATABASE_DRIVER ?? "sqlite");
  const storageDriver = storageDriverSchema.parse(env.STORAGE_DRIVER ?? "local");
  const volume = env.RAILWAY_VOLUME_MOUNT_PATH?.trim() ?? "";
  const databasePath = env.DATABASE_PATH
    ? path.resolve(repoRoot, env.DATABASE_PATH)
    : volume
      ? path.join(volume, "hub.sqlite")
      : path.resolve(repoRoot, "data/hub.sqlite");
  const storagePath = env.STORAGE_PATH
    ? path.resolve(repoRoot, env.STORAGE_PATH)
    : volume
      ? path.join(volume, "storage")
      : path.resolve(repoRoot, "data/storage");

  assertOutsidePublicWeb(repoRoot, databasePath, "DATABASE_PATH");
  assertOutsidePublicWeb(repoRoot, storagePath, "STORAGE_PATH");

  const railwayDomain = Boolean(env.RAILWAY_PUBLIC_DOMAIN?.trim());

  return {
    repoRoot,
    databaseDriver,
    databasePath,
    storageDriver,
    storagePath,
    apiHost: env.API_HOST ?? (env.PORT ? "0.0.0.0" : "127.0.0.1"),
    apiPort: readPort(env),
    webOrigin: readWebOrigin(env),
    webRoot: env.WEB_ROOT?.trim() ? path.resolve(env.WEB_ROOT.trim()) : "",
    cookieSecure: env.COOKIE_SECURE === "true" || (env.COOKIE_SECURE !== "false" && railwayDomain),
    adminEmail: env.ADMIN_EMAIL?.trim() || "admin@example.com",
    adminName: env.ADMIN_NAME?.trim() || "Julieta Santillan",
    adminPassword: env.ADMIN_PASSWORD ?? "",
    assistantApiKey: env.ASSISTANT_API_KEY?.trim() ?? "",
    assistantBaseUrl: env.ASSISTANT_BASE_URL?.trim() || "https://api.openai.com/v1",
    assistantModel: env.ASSISTANT_MODEL?.trim() || "gpt-4o-mini",
    smtpHost: env.SMTP_HOST?.trim() ?? "",
    smtpPort: readSmtpPort(env),
    smtpUser: env.SMTP_USER?.trim() ?? "",
    smtpPassword: env.SMTP_PASSWORD ?? "",
    mailFrom: env.MAIL_FROM?.trim() ?? "",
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
