import { createHash, randomBytes, randomUUID } from "node:crypto";
import { hash, verify, type Algorithm } from "@node-rs/argon2";

const ARGON2ID = 2 as Algorithm;

const COOKIE_NAME = "tfhub_admin";
const ACCESS_COOKIE = "tfhub_access";
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const ACCESS_SECONDS = 400 * 24 * 60 * 60;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, {
    algorithm: ARGON2ID,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return verify(passwordHash, password);
}

export function newSessionToken(): { token: string; tokenHash: string; expiresAt: Date } {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + SESSION_MS),
  };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function readCookie(cookieHeader: string | undefined, name = COOKIE_NAME): string | undefined {
  if (!cookieHeader) {
    return undefined;
  }
  for (const part of cookieHeader.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === name) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return undefined;
}

export function sessionCookie(token: string, secure: boolean): string {
  const parts = [
    COOKIE_NAME + "=" + encodeURIComponent(token),
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    "Max-Age=" + Math.floor(SESSION_MS / 1000),
  ];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export const accessCookieName = ACCESS_COOKIE;

export function accessCookie(token: string, secure: boolean): string {
  const parts = [
    ACCESS_COOKIE + "=" + encodeURIComponent(token),
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    "Max-Age=" + ACCESS_SECONDS,
  ];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function clearSessionCookie(secure: boolean): string {
  const parts = [COOKIE_NAME + "=", "HttpOnly", "Path=/", "SameSite=Lax", "Max-Age=0"];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function newId(): string {
  return randomUUID();
}
