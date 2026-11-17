import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { pingDatabase, type AppDatabase } from "@tfhub/db";
import { healthResponseSchema } from "@tfhub/shared";
import Fastify, { type FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { registerAdminRoutes } from "./routes/admin.ts";
import { registerAssistantRoutes } from "./routes/assistant.ts";
import { registerHomeRoutes } from "./routes/home.ts";
import { registerLibraryRoutes } from "./routes/library.ts";
import type { FileStorage } from "./storage/file-storage.ts";

export type AppDependencies = {
  sqlite: DatabaseSync;
  db: AppDatabase;
  storage: FileStorage;
  webOrigin: string;
  cookieSecure: boolean;
};

export function buildApp(dependencies: AppDependencies): FastifyInstance {
  const app = Fastify({ logger: false });

  app.register(cors, {
    origin: [dependencies.webOrigin, "http://localhost:5173", "http://127.0.0.1:5173"],
    credentials: true,
  });
  app.register(multipart, {
    limits: { fileSize: Number.POSITIVE_INFINITY },
  });

  app.get("/api/health", async () => {
    pingDatabase(dependencies.sqlite);
    await dependencies.storage.ready();
    return healthResponseSchema.parse({
      ok: true,
      service: "tfhub-api",
      database: "up",
      storage: "up",
      drivers: {
        database: "sqlite",
        storage: dependencies.storage.driver,
      },
    });
  });

  registerAdminRoutes(app, {
    db: dependencies.db,
    cookieSecure: dependencies.cookieSecure,
    storage: dependencies.storage,
  });
  registerLibraryRoutes(app, {
    db: dependencies.db,
    storage: dependencies.storage,
  });
  registerAssistantRoutes(app, {
    db: dependencies.db,
    storage: dependencies.storage,
  });
  registerHomeRoutes(app, {
    db: dependencies.db,
    storage: dependencies.storage,
  });

  return app;
}
