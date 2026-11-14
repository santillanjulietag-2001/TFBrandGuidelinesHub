import cors from "@fastify/cors";
import { pingDatabase } from "@tfhub/db";
import { healthResponseSchema } from "@tfhub/shared";
import Fastify, { type FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import type { FileStorage } from "./storage/file-storage.ts";

export type AppDependencies = {
  sqlite: DatabaseSync;
  storage: FileStorage;
  webOrigin: string;
};

export function buildApp(dependencies: AppDependencies): FastifyInstance {
  const app = Fastify({ logger: false });

  app.register(cors, {
    origin: [dependencies.webOrigin, "http://localhost:5173", "http://127.0.0.1:5173"],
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

  return app;
}
