import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase, ensureAdmin, runMigrations, seedSampleBrand } from "@tfhub/db";
import { resolveAssistant } from "./assistant/answer.ts";
import { readModelAnswer } from "./assistant/model.ts";
import { buildApp } from "./app.ts";
import { hashPassword } from "./auth/passwords.ts";
import { createFileStorage } from "./storage/create-file-storage.ts";

test("the assistant answers from published pages and uploaded PDFs", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-assistant-"));
  const databasePath = path.join(directory, "hub.sqlite");
  runMigrations(databasePath, path.resolve(import.meta.dirname, "../../../packages/db/migrations"));
  const { db, sqlite } = createSqliteDatabase(databasePath);
  await seedSampleBrand(db);
  await ensureAdmin(db, {
    email: "admin@example.com",
    name: "Admin",
    passwordHash: await hashPassword("sample-password"),
  });
  const app = buildApp({
    sqlite,
    db,
    storage: createFileStorage("local", path.join(directory, "storage")),
    webOrigin: "http://127.0.0.1:5173",
    cookieSecure: false,
  });

  try {
    const locked = await app.inject({ method: "GET", url: "/api/admin/assistant" });
    assert.equal(locked.statusCode, 401);

    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password: "sample-password" },
    });
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";

    const categories = await app.inject({
      method: "GET",
      url: "/api/admin/categories",
      headers: { cookie: session },
    });
    const logos = (categories.json() as { id: string; name: string }[]).find((category) => category.name === "Logos");
    assert.ok(logos);
    const saved = await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + logos.id + "/page",
      headers: { cookie: session },
      payload: {
        intro: "The hero colour is Pea.",
        sections: [{ id: "concept", title: "Concept", kind: "text", body: "Pea leads the brand colour story." }],
      },
    });
    assert.equal(saved.statusCode, 200);

    const hidden = await app.inject({
      method: "POST",
      url: "/api/admin/categories",
      headers: { cookie: session },
      payload: { name: "Hidden shelf", visibility: "hidden" },
    });
    assert.equal((await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + hidden.json().id + "/page",
      headers: { cookie: session },
      payload: {
        intro: "",
        sections: [{ id: "secret", title: "Secret", kind: "text", body: "The secret lantern code is hidden." }],
      },
    })).statusCode, 200);

    const known = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "What is the hero colour?" },
    });
    assert.equal(known.statusCode, 200);
    assert.match(replyText(known.json()), /Pea/);

    const sources = await app.inject({
      method: "GET",
      url: "/api/admin/assistant",
      headers: { cookie: session },
    });
    const logosPage = (sources.json().pages as { categoryId: string; included: boolean }[]).find((page) => page.categoryId === logos.id);
    assert.equal(logosPage?.included, true);
    const turnedOff = await app.inject({
      method: "PATCH",
      url: "/api/admin/assistant/pages/" + logos.id,
      headers: { cookie: session },
      payload: { included: false },
    });
    assert.equal(turnedOff.statusCode, 200, turnedOff.body);
    const parked = await app.inject({
      method: "GET",
      url: "/api/admin/assistant",
      headers: { cookie: session },
    });
    const parkedPage = (parked.json().pages as { categoryId: string; included: boolean }[]).find((page) => page.categoryId === logos.id);
    const parkedChoice = (parked.json().pageChoices as { categoryId: string; state: string }[]).find((choice) => choice.categoryId === logos.id);
    assert.equal(parkedPage?.included, false);
    assert.equal(parkedChoice?.state, "available");
    const silenced = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "What is the hero colour?" },
    });
    assert.equal((replyText(silenced.json())).includes("Pea"), false);
    const turnedOn = await app.inject({
      method: "PATCH",
      url: "/api/admin/assistant/pages/" + logos.id,
      headers: { cookie: session },
      payload: { included: true },
    });
    assert.equal(turnedOn.statusCode, 200, turnedOn.body);
    const restored = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "What is the hero colour?" },
    });
    assert.match(replyText(restored.json()), /Pea/);

    const missing = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "quantum submarine schedule" },
    });
    assert.match(missing.json().answer as string, /isn't written/i);

    const concealed = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "secret lantern code" },
    });
    assert.equal((concealed.json().answer as string).includes("lantern"), false);

    const already = await app.inject({
      method: "POST",
      url: "/api/admin/assistant/pages",
      headers: { cookie: session },
      payload: { categoryId: logos.id },
    });
    assert.equal(already.statusCode, 409);

    assert.equal((await app.inject({
      method: "PATCH",
      url: "/api/admin/assistant/pages/" + logos.id,
      headers: { cookie: session },
      payload: { included: false },
    })).statusCode, 200);
    const broughtBack = await app.inject({
      method: "POST",
      url: "/api/admin/assistant/pages",
      headers: { cookie: session },
      payload: { categoryId: logos.id },
    });
    assert.equal(broughtBack.statusCode, 200, broughtBack.body);
    assert.equal(broughtBack.json().kind, "published");
    assert.equal(broughtBack.json().included, true);
    const hearing = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "What is the hero colour?" },
    });
    assert.match(replyText(hearing.json()), /Pea/);
    assert.equal((await app.inject({
      method: "POST",
      url: "/api/admin/assistant/pages",
      headers: { cookie: session },
      payload: { categoryId: logos.id },
    })).statusCode, 409);

    const extraPage = await app.inject({
      method: "POST",
      url: "/api/admin/assistant/pages",
      headers: { cookie: session },
      payload: { categoryId: hidden.json().id },
    });
    assert.equal(extraPage.statusCode, 200, extraPage.body);
    assert.equal(extraPage.json().kind, "published");
    assert.equal(extraPage.json().included, true);
    assert.equal((extraPage.json().sections as { title: string }[]).some((section) => section.title === "Secret"), true);
    const revealed = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "secret lantern code" },
    });
    assert.match(replyText(revealed.json()), /lantern/);

    const mark = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Parsnip lockup", status: "published", categoryId: logos.id },
    });
    assert.equal(mark.statusCode, 201);
    const markId = mark.json().id as string;
    assert.equal((await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + logos.id + "/page",
      headers: { cookie: session },
      payload: {
        intro: "The hero colour is Pea.",
        sections: [{
          id: "concept",
          title: "Concept",
          kind: "files",
          body: "Pea leads the brand colour story. Use the Parsnip lockup on a light ground.",
          files: [{
            id: "lockup",
            assetId: markId,
            originalName: "Parsnip-lockup.png",
            contentType: "image/png",
            sizeBytes: 12,
          }],
        }],
      },
    })).statusCode, 200);
    const advised = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "Which lockup should I use on Parsnip?" },
    });
    const advice = advised.json() as {
      answer: string;
      sources: { href: string | null }[];
      assets: { name: string; href: string; image: string | null }[];
    };
    assert.match(replyText(advice), /Parsnip lockup/);
    assert.match(advice.answer, /related files/i);
    assert.equal(advice.sources.some((source) => source.href === "/library/" + logos.id + "?section=concept"), true);
    const recommended = advice.assets.find((asset) => asset.name === "Parsnip-lockup.png");
    assert.ok(recommended);
    assert.equal(recommended.href, "/library/" + logos.id + "?section=concept#asset-" + markId);
    assert.equal(recommended.image, "/api/library/assets/" + markId + "/file?inline=1");

    const pdf = pdfWithText("The sample harbor green is Pea.");
    const upload = await app.inject({
      method: "POST",
      url: "/api/admin/assistant/files",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.concat([
        Buffer.from("--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"harbor.pdf\"\r\nContent-Type: application/pdf\r\n\r\n"),
        pdf,
        Buffer.from("\r\n--tfhub--\r\n"),
      ]),
    });
    assert.equal(upload.statusCode, 200, upload.body);

    const fromPdf = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "sample harbor green" },
    });
    assert.match(replyText(fromPdf.json()), /harbor green/i);

    const removed = await app.inject({
      method: "DELETE",
      url: "/api/admin/assistant/files/" + upload.json().id,
      headers: { cookie: session },
    });
    assert.equal(removed.statusCode, 204);

    const notes = await app.inject({
      method: "POST",
      url: "/api/admin/assistant/files",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from("--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"notes.txt\"\r\nContent-Type: text/plain\r\n\r\nThe cedar note says mint leads small type.\r\n--tfhub--\r\n"),
    });
    assert.equal(notes.statusCode, 200, notes.body);
    const fromNotes = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "cedar note" },
    });
    assert.match(replyText(fromNotes.json()), /mint leads small type/i);

    const shelf = await app.inject({
      method: "POST",
      url: "/api/admin/categories",
      headers: { cookie: session },
      payload: { name: "Figma shelf", visibility: "visible" },
    });
    assert.equal(shelf.statusCode, 200, shelf.body);
    const linked = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: {
        name: "Figma library",
        status: "published",
        categoryId: shelf.json().id,
        link: "https://www.figma.com/file/brand",
      },
    });
    assert.equal(linked.statusCode, 201, linked.body);
    const addedLink = await app.inject({
      method: "POST",
      url: "/api/admin/assistant/pages",
      headers: { cookie: session },
      payload: { categoryId: shelf.json().id },
    });
    assert.equal(addedLink.statusCode, 200, addedLink.body);
    assert.equal(addedLink.json().kind, "published");
    assert.equal(addedLink.json().included, true);
    assert.equal((addedLink.json().sections as { title: string }[]).some((section) => section.title === "Figma library"), true);
    const listed = await app.inject({
      method: "GET",
      url: "/api/admin/assistant",
      headers: { cookie: session },
    });
    const listedPage = (listed.json().pages as { categoryId: string; included: boolean; sections: { title: string }[] }[]).find((page) => page.categoryId === shelf.json().id);
    assert.equal(listedPage?.included, true);
    assert.equal(listedPage?.sections.some((section) => section.title === "Figma library"), true);
    assert.equal((listed.json().files as { kind?: string }[]).some((file) => file.kind === "page"), false);
    const fromLink = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "figma library" },
    });
    assert.match(replyText(fromLink.json()), /figma.com\/file\/brand/);
    assert.equal((await app.inject({
      method: "PATCH",
      url: "/api/admin/assistant/pages/" + shelf.json().id,
      headers: { cookie: session },
      payload: { included: false },
    })).statusCode, 200);
    const silencedLink = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "figma library" },
    });
    assert.equal(replyText(silencedLink.json()).includes("figma.com/file/brand"), false);

    const empty = await app.inject({
      method: "POST",
      url: "/api/admin/categories",
      headers: { cookie: session },
      payload: { name: "Empty shelf", visibility: "hidden" },
    });
    assert.equal(empty.statusCode, 200, empty.body);
    const refused = await app.inject({
      method: "POST",
      url: "/api/admin/assistant/pages",
      headers: { cookie: session },
      payload: { categoryId: empty.json().id },
    });
    assert.equal(refused.statusCode, 400);

    const binary = await app.inject({
      method: "POST",
      url: "/api/admin/assistant/files",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.concat([
        Buffer.from("--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"mark.png\"\r\nContent-Type: image/png\r\n\r\n"),
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
        Buffer.from("\r\n--tfhub--\r\n"),
      ]),
    });
    assert.equal(binary.statusCode, 400);
  } finally {
    await app.close();
    sqlite.close();
  }
});

test("a clear colour question stays on the page and a miss can ask the model", async () => {
  const colour = {
    label: "Color · Introduction",
    text: "TheFork is a green brand. Pea leads, with Kale and Mint beside it. The secondary palette adds the warm and cool colours.",
    categoryId: "color",
    sectionId: null,
  };
  const logo = {
    label: "Logos · Concept",
    text: "The logo is the beacon of the brand.",
    categoryId: "logos",
    sectionId: "concept",
  };
  let calls = 0;
  const plain = await resolveAssistant([colour, logo], [], "colores de marca", async () => {
    calls += 1;
    return { answer: "from the model", covered: true, labels: [colour.label] };
  });
  assert.equal(calls, 0);
  assert.match(plain.sources[0]?.text ?? "", /Pea/);
  assert.equal(plain.sources[0]?.label, colour.label);

  const missed = await resolveAssistant([colour], [], "horario del submarino cuantico", async () => {
    calls += 1;
    return { answer: "Eso no está en las páginas.", covered: false, labels: [] };
  });
  assert.equal(calls, 1);
  assert.equal(missed.answer, "Eso no está en las páginas.");
  assert.equal(missed.sources.length, 0);

  const failed = await resolveAssistant([colour], [], "horario del submarino cuantico", async () => {
    throw new Error("offline");
  });
  assert.match(failed.answer, /isn't written/i);
  assert.equal(readModelAnswer('```json\n{"answer":"Pea leads.","covered":true,"labels":["Color · Introduction"]}\n```')?.answer, "Pea leads.");
});

test("the assistant route asks the model only after the pages miss", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-assistant-model-"));
  const databasePath = path.join(directory, "hub.sqlite");
  runMigrations(databasePath, path.resolve(import.meta.dirname, "../../../packages/db/migrations"));
  const { db, sqlite } = createSqliteDatabase(databasePath);
  await seedSampleBrand(db);
  const calls: string[] = [];
  const app = buildApp({
    sqlite,
    db,
    storage: createFileStorage("local", path.join(directory, "storage")),
    webOrigin: "http://127.0.0.1:5173",
    cookieSecure: false,
    complete: async (input) => {
      calls.push(input.message);
      return {
        answer: "Las páginas no cubren esa pregunta.",
        covered: true,
        labels: input.excerpts[0] ? [input.excerpts[0].label] : [],
      };
    },
  });

  try {
    await ensureAdmin(db, {
      email: "admin@example.com",
      name: "Admin",
      passwordHash: await hashPassword("sample-password"),
    });
    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password: "sample-password" },
    });
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
    const categories = await app.inject({
      method: "GET",
      url: "/api/admin/categories",
      headers: { cookie: session },
    });
    const logos = (categories.json() as { id: string; name: string }[]).find((category) => category.name === "Logos");
    assert.ok(logos);
    assert.equal((await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + logos.id + "/page",
      headers: { cookie: session },
      payload: {
        intro: "The hero colour is Pea.",
        sections: [{ id: "concept", title: "Concept", kind: "text", body: "Pea leads the brand colour story." }],
      },
    })).statusCode, 200);

    const known = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "What is the hero colour?" },
    });
    assert.match(replyText(known.json()), /Pea/);
    assert.equal(calls.length, 0);

    const missing = await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "quantum submarine schedule" },
    });
    assert.equal(calls.length, 1);
    assert.match(replyText(missing.json()), /no cubren/i);
  } finally {
    await app.close();
    sqlite.close();
  }
});

test("frequent questions are public and the admin report ranks what people ask", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-assistant-faqs-"));
  const databasePath = path.join(directory, "hub.sqlite");
  runMigrations(databasePath, path.resolve(import.meta.dirname, "../../../packages/db/migrations"));
  const { db, sqlite } = createSqliteDatabase(databasePath);
  await seedSampleBrand(db);
  await ensureAdmin(db, {
    email: "admin@example.com",
    name: "Admin",
    passwordHash: await hashPassword("sample-password"),
  });
  const app = buildApp({
    sqlite,
    db,
    storage: createFileStorage("local", path.join(directory, "storage")),
    webOrigin: "http://127.0.0.1:5173",
    cookieSecure: false,
  });

  try {
    const locked = await app.inject({
      method: "POST",
      url: "/api/admin/assistant/faqs",
      payload: { question: "What is the hero colour?" },
    });
    assert.equal(locked.statusCode, 401);

    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password: "sample-password" },
    });
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";

    const created = await app.inject({
      method: "POST",
      url: "/api/admin/assistant/faqs",
      headers: { cookie: session },
      payload: { question: "What is the hero colour?" },
    });
    assert.equal(created.statusCode, 200, created.body);
    const faqId = created.json().id as string;

    const duplicate = await app.inject({
      method: "POST",
      url: "/api/admin/assistant/faqs",
      headers: { cookie: session },
      payload: { question: "what is the hero colour?" },
    });
    assert.equal(duplicate.statusCode, 409);

    const listed = await app.inject({ method: "GET", url: "/api/library/assistant/faqs", headers: { cookie: session } });
    assert.equal(listed.statusCode, 200);
    assert.equal(listed.json().faqs[0].question, "What is the hero colour?");
    assert.match(listed.json().greeting as string, /published pages/);

    const lockedGreeting = await app.inject({
      method: "PUT",
      url: "/api/admin/assistant/greeting",
      payload: { greeting: "Hello from the brand." },
    });
    assert.equal(lockedGreeting.statusCode, 401);
    assert.equal((await app.inject({
      method: "PUT",
      url: "/api/admin/assistant/greeting",
      headers: { cookie: session },
      payload: { greeting: "Hello from the brand." },
    })).statusCode, 200);
    const greeted = await app.inject({ method: "GET", url: "/api/library/assistant/faqs", headers: { cookie: session } });
    assert.equal(greeted.json().greeting, "Hello from the brand.");
    const formatted = "<p><strong>Hello</strong> from the brand.</p><ul><li>One line</li></ul>";
    assert.equal((await app.inject({
      method: "PUT",
      url: "/api/admin/assistant/greeting",
      headers: { cookie: session },
      payload: { greeting: formatted },
    })).statusCode, 200);
    const styled = await app.inject({ method: "GET", url: "/api/library/assistant/faqs", headers: { cookie: session } });
    assert.equal(styled.json().greeting, formatted);

    assert.equal((await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "What is the hero colour?", faqId },
    })).statusCode, 200);
    assert.equal((await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "What's the hero color?" },
    })).statusCode, 200);
    assert.equal((await app.inject({
      method: "POST",
      url: "/api/library/assistant",
      headers: { cookie: session },
      payload: { message: "Where is the logo file?" },
    })).statusCode, 200);

    const report = await app.inject({
      method: "GET",
      url: "/api/admin/assistant",
      headers: { cookie: session },
    });
    assert.equal(report.statusCode, 200);
    assert.equal(report.headers["cache-control"], "no-store");
    const questions = report.json().questions as {
      question: string;
      count: number;
      fromList: number;
      typed: number;
      typedQuestions: { question: string; count: number }[];
    }[];
    assert.equal(questions[0]?.question, "What is the hero colour?");
    assert.equal(questions[0]?.count, 2);
    assert.equal(questions[0]?.fromList, 1);
    assert.equal(questions[0]?.typed, 1);
    assert.deepEqual(questions[0]?.typedQuestions, [{ question: "What's the hero color?", count: 1 }]);
    assert.equal(questions.some((item) => item.question === "Where is the logo file?" && item.typed === 1), true);

    assert.equal((await app.inject({
      method: "DELETE",
      url: "/api/admin/assistant/faqs/" + faqId,
      headers: { cookie: session },
    })).statusCode, 204);
    const after = await app.inject({ method: "GET", url: "/api/library/assistant/faqs", headers: { cookie: session } });
    assert.deepEqual(after.json().faqs, []);
  } finally {
    await app.close();
    sqlite.close();
  }
});

function replyText(payload: unknown): string {
  const body = payload as { answer?: string; sources?: { text: string }[] };
  return [body.answer ?? "", ...(body.sources ?? []).map((source) => source.text)].join("\n");
}

function pdfWithText(text: string): Buffer {
  const escaped = text.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
  const stream = "BT /F1 18 Tf 36 100 Td (" + escaped + ") Tj ET";
  const objects = [
    "1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n",
    "2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n",
    "3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>endobj\n",
    "4 0 obj<< /Length " + stream.length + " >>stream\n" + stream + "\nendstream\nendobj\n",
    "5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (const object of objects) {
    offsets.push(body.length);
    body += object;
  }
  const xref = body.length;
  body += "xref\n0 6\n0000000000 65535 f \n";
  for (let index = 1; index <= 5; index += 1) {
    body += String(offsets[index]).padStart(10, "0") + " 00000 n \n";
  }
  body += "trailer<< /Size 6 /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF";
  return Buffer.from(body);
}
