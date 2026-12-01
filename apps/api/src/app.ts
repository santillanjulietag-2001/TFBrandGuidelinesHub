import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { pingDatabase, type AppDatabase } from "@tfhub/db";
import { healthResponseSchema } from "@tfhub/shared";
import Fastify, { type FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { registerAdminRoutes } from "./routes/admin.ts";
import { registerCollaborationRoutes } from "./routes/collaboration.ts";
import type { AssistantCompletion } from "./assistant/model.ts";
import type { FillerDraft } from "./filler/plan.ts";
import { registerAssistantRoutes } from "./routes/assistant.ts";
import { registerFillerRoutes } from "./routes/filler.ts";
import { registerHomeRoutes } from "./routes/home.ts";
import { registerLibraryRoutes } from "./routes/library.ts";
import type { FileStorage } from "./storage/file-storage.ts";
import { handleWebRequest } from "./web-files.ts";
import type { MailConfig, MailSender } from "./mail.ts";

export type AppDependencies = {
  sqlite: DatabaseSync;
  db: AppDatabase;
  storage: FileStorage;
  webOrigin: string;
  cookieSecure: boolean;
  webRoot?: string;
  complete?: AssistantCompletion;
  fill?: FillerDraft;
  mail?: MailConfig;
  sendMail?: MailSender;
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

  registerCollaborationRoutes(app, { db: dependencies.db });
  registerAdminRoutes(app, {
    db: dependencies.db,
    cookieSecure: dependencies.cookieSecure,
    storage: dependencies.storage,
    webOrigin: dependencies.webOrigin,
    mail: dependencies.mail ?? {
      smtpHost: "",
      smtpPort: 587,
      smtpUser: "",
      smtpPassword: "",
      mailFrom: "",
    },
    sendMail: dependencies.sendMail,
  });
  registerLibraryRoutes(app, {
    db: dependencies.db,
    storage: dependencies.storage,
    cookieSecure: dependencies.cookieSecure,
  });
  registerAssistantRoutes(app, {
    db: dependencies.db,
    storage: dependencies.storage,
    complete: dependencies.complete,
  });
  registerFillerRoutes(app, {
    db: dependencies.db,
    storage: dependencies.storage,
    draft: dependencies.fill,
  });
  registerHomeRoutes(app, {
    db: dependencies.db,
    storage: dependencies.storage,
  });

  if (dependencies.webRoot) {
    const webRoot = dependencies.webRoot;
    app.setNotFoundHandler((request, reply) => handleWebRequest(webRoot, request, reply));
  }

  return app;
}
