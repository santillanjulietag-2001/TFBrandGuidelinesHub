import fs from "node:fs";
import path from "node:path";
import type { FastifyReply, FastifyRequest } from "fastify";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json",
  ".wasm": "application/wasm",
  ".pdf": "application/pdf",
};

export function safeWebFile(root: string, pathname: string): string | null {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) {
    return null;
  }
  const relative = decoded.replace(/^\/+/, "");
  if (!relative || relative.endsWith("/")) {
    return null;
  }
  const rootResolved = path.resolve(root);
  const resolved = path.resolve(rootResolved, relative);
  if (resolved !== rootResolved && !resolved.startsWith(rootResolved + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return null;
  }
  return resolved;
}

export function sendWebFile(reply: FastifyReply, filePath: string): FastifyReply {
  const type = CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream";
  return reply.code(200).type(type).send(fs.createReadStream(filePath));
}

export function handleWebRequest(
  webRoot: string,
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  const pathname = request.url.split("?")[0] ?? "/";
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return reply.code(404).send({ message: "Not found." });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return reply.code(404).send({ message: "Not found." });
  }
  const file = safeWebFile(webRoot, pathname);
  if (file) {
    return sendWebFile(reply, file);
  }
  return sendWebFile(reply, path.join(webRoot, "index.html"));
}
