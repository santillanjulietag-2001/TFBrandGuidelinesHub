import assert from "node:assert/strict";
import test from "node:test";
import type { GuidelinePage } from "@tfhub/shared";
import { applyFillerChange, placePastedImages, planFiller, resolveFiller, sameTitle } from "./plan.ts";

function page(categoryId: string, name: string, sections: GuidelinePage["sections"]): {
  categoryId: string;
  name: string;
  document: GuidelinePage;
} {
  return {
    categoryId,
    name,
    document: {
      intro: name + " intro.",
      sections,
    },
  };
}

function textSection(id: string, title: string, body = "Some guidance."): GuidelinePage["sections"][number] {
  return { id, title, kind: "text", body, images: [], files: [], combinations: [], groups: [] };
}

test("a request to add do's and don'ts reaches every page that does not have it", () => {
  const pages = [
    page("logos", "Logos", [textSection("clear-space", "Clear space")]),
    page("type", "Typography", [textSection("dos", "Do’s and don’ts", "Already written.")]),
  ];
  const plan = planFiller("quiero que me agregues una seccion de do´s and dont´s en todas las páginas", pages);
  assert.equal(plan.understood, true);
  assert.deepEqual(plan.changes.map((change) => change.categoryId), ["logos"]);
  assert.equal(plan.changes[0]?.title, "Do’s and don’ts");
  assert.match(plan.changes[0]?.body ?? "", /Do not stretch/);
  assert.match(plan.reply, /Typography/);
  assert.match(plan.reply, /Logos/);
});

test("an english request can name one folder and include the rules", () => {
  const pages = [
    page("logos", "Logos", [textSection("clear-space", "Clear space")]),
    page("color", "Color", [textSection("palette", "Primary palette")]),
  ];
  const plan = planFiller("Add a Do's and don'ts section to Color. Do not use a mid-tone as a background.", pages);
  assert.deepEqual(plan.changes.map((change) => change.categoryId), ["color"]);
  assert.match(plan.changes[0]?.body ?? "", /Do not use a mid-tone as a background/);
  assert.doesNotMatch(plan.changes[0]?.body ?? "", /Do not stretch/);
});

test("applying the change keeps the other sections", () => {
  const document: GuidelinePage = {
    intro: "Logo guidance.",
    sections: [textSection("clear-space", "Clear space", "Leave room around the mark.")],
  };
  const plan = planFiller("add a Do’s and don’ts section to every page", [
    page("logos", "Logos", document.sections),
  ]);
  const applied = applyFillerChange(document, plan.changes[0]!);
  assert.equal(applied.result, "added");
  assert.equal(applied.document.sections.length, 2);
  assert.equal(applied.document.sections[0]?.title, "Clear space");
  assert.equal(sameTitle(applied.document.sections[1]?.title ?? "", "Do's and don'ts"), true);
});

test("a section that holds files is not removed", () => {
  const document: GuidelinePage = {
    intro: "Files.",
    sections: [{
      id: "files",
      title: "Downloads",
      kind: "files",
      body: "",
      images: [],
      groups: [],
      files: [{
        id: "file-1",
        storageKey: "pages/file-1",
        originalName: "logo.svg",
        contentType: "image/svg+xml",
        sizeBytes: 10,
        colors: [],
        styles: [],
      }],
      combinations: [],
    }],
  };
  const applied = applyFillerChange(document, {
    categoryId: "logos",
    action: "remove",
    title: "Downloads",
    body: "",
  });
  assert.equal(applied.result, "has-files");
  assert.equal(applied.document.sections.length, 1);
});

test("pasted images land on the named section and keep its text", () => {
  const pages = [
    page("logos", "Logos", [textSection("clear-space", "Clear space", "Leave room around the mark.")]),
    page("color", "Color", [textSection("palette", "Primary palette")]),
  ];
  const plan = placePastedImages(
    planFiller("add these images to the Clear space section on Logos", pages),
    "add these images to the Clear space section on Logos",
    pages,
    2,
  );
  assert.equal(plan.changes.length, 1);
  assert.equal(plan.changes[0]?.categoryId, "logos");
  assert.equal(plan.changes[0]?.action, "update");
  assert.equal(plan.changes[0]?.imageSlots, 2);
  assert.equal(plan.changes[0]?.body, "");
  const applied = applyFillerChange(pages[0]!.document, {
    ...plan.changes[0]!,
    images: [pastedImage("one"), pastedImage("two")],
  });
  assert.equal(applied.result, "updated");
  assert.equal(applied.document.sections[0]?.body, "Leave room around the mark.");
  assert.equal(applied.document.sections[0]?.images.length, 2);
  assert.equal(applied.document.sections[0]?.blocks?.some((block) => block.type === "pictures"), true);
});

test("a request can clear one page and add sections in order", () => {
  const pages = [
    page("color", "Color", [
      textSection("old", "Palette"),
      {
        id: "files",
        title: "Downloads",
        kind: "files",
        body: "",
        images: [],
        groups: [],
        files: [{
          id: "file-1",
          storageKey: "pages/file-1",
          originalName: "logo.svg",
          contentType: "image/svg+xml",
          sizeBytes: 10,
          colors: [],
          styles: [],
        }],
        combinations: [],
      },
    ]),
    page("logos", "Logos", [textSection("clear", "Clear space")]),
  ];
  const message = "Elimina todas las secciones en Colors y Agrega estas en este orden:\nPrimary, Complementaries, Neutrales, Color hierarchy, Do & Donts.";
  const plan = planFiller(message, pages);
  assert.equal(plan.understood, true);
  assert.doesNotMatch(plan.reply, /Cómo se llama/);
  assert.deepEqual(plan.changes.map((change) => change.action + ":" + change.title), [
    "remove:Palette",
    "remove:Downloads",
    "add:Primary",
    "add:Complementaries",
    "add:Neutrales",
    "add:Color hierarchy",
    "add:Do’s and don’ts",
  ]);
  assert.ok(plan.changes.every((change) => change.categoryId === "color"));
  let document = pages[0]!.document;
  for (const change of plan.changes) {
    const applied = applyFillerChange(document, change);
    assert.notEqual(applied.result, "has-files");
    document = applied.document;
  }
  assert.deepEqual(document.sections.map((section) => section.title), [
    "Primary",
    "Complementaries",
    "Neutrales",
    "Color hierarchy",
    "Do’s and don’ts",
  ]);
});

test("deleting every asset on a named page does not ask for a section title", () => {
  const pages = [
    page("templates", "Templates", [textSection("usage", "Usage")]),
    page("resources", "Templates & Other Graphic Resources", [textSection("downloads", "Downloads", "Keep this text.")]),
    page("logos", "Logos", [textSection("clear", "Clear space")]),
  ];
  const message = "delete every asset in page: Templates & Other Graphic Resources";
  const plan = planFiller(message, pages);
  assert.equal(plan.understood, true);
  assert.doesNotMatch(plan.reply, /section be called|Cómo se llama/);
  assert.deepEqual(plan.changes, []);
  assert.deepEqual(plan.clearAssets, [{ categoryId: "resources", name: "Templates & Other Graphic Resources" }]);
});

test("a spanish request deletes every asset on the named page", () => {
  const pages = [page("resources", "Templates & Other Graphic Resources", [])];
  const plan = planFiller("borra todos los assets de la página: Templates & Other Graphic Resources", pages);
  assert.deepEqual(plan.clearAssets, [{ categoryId: "resources", name: "Templates & Other Graphic Resources" }]);
});

test("deleting every asset asks which page when the folder is missing", () => {
  const pages = [page("logos", "Logos", [])];
  const missing = planFiller("delete every asset in page: Templates & Other Graphic Resources", pages);
  assert.equal(missing.clearAssets, undefined);
  assert.match(missing.reply, /find a page/);
  const unnamed = planFiller("delete every asset", pages);
  assert.match(unnamed.reply, /Which page/);
});

test("a colon gives the section the text the admin wrote", () => {
  const pages = [
    page("logos", "Logos", [textSection("clear-space", "Clear space", "Old margin.")]),
    page("color", "Color", [textSection("primary", "Primary", "Old color.")]),
  ];
  const plan = planFiller("Change the Clear space section on Logos to: Leave a margin at least the height of the T.", pages);
  assert.equal(plan.changes.length, 1);
  assert.equal(plan.changes[0]?.action, "update");
  assert.equal(plan.changes[0]?.categoryId, "logos");
  assert.equal(plan.changes[0]?.title, "Clear space");
  assert.equal(plan.changes[0]?.body, "Leave a margin at least the height of the T.");
  assert.match(plan.reply, /text you wrote/);
  const applied = applyFillerChange(pages[0]!.document, plan.changes[0]!);
  assert.equal(applied.document.sections[0]?.body, "Leave a margin at least the height of the T.");
  assert.equal(applied.document.sections[0]?.title, "Clear space");
});

test("a sentence that names the section is saved as its text", () => {
  const pages = [
    page("logos", "Logos", [textSection("clear-space", "Clear space", "Old.")]),
    page("color", "Color", [textSection("primary", "Primary", "Old color.")]),
  ];
  const plan = planFiller("En Logos, la sección Clear space debe decir que el margen mínimo es la altura de la T y que no se invade con texto.", pages);
  assert.equal(plan.changes.length, 1);
  assert.equal(plan.changes[0]?.action, "update");
  assert.equal(plan.changes[0]?.categoryId, "logos");
  assert.match(plan.changes[0]?.body ?? "", /altura de la T/);
  assert.doesNotMatch(plan.changes[0]?.body ?? "", /Do not stretch/);
});

test("mentioning a section in passing does not rewrite it", () => {
  const pages = [page("logos", "Logos", [textSection("clear-space", "Clear space", "Keep this.")])];
  const plan = planFiller("Add a photo note on Logos. Clear space stays as it is.", pages);
  assert.deepEqual(plan.changes, []);
});

test("an introduction is replaced with the text after the colon", () => {
  const pages = [page("logos", "Logos", [textSection("clear-space", "Clear space", "Keep this.")])];
  const plan = planFiller("Cambia la introducción de Logos a: El logo es la firma de la marca y se usa con su espacio de protección.", pages);
  assert.equal(plan.changes.length, 1);
  assert.equal(plan.changes[0]?.intro, "El logo es la firma de la marca y se usa con su espacio de protección.");
  const applied = applyFillerChange(pages[0]!.document, plan.changes[0]!);
  assert.equal(applied.result, "updated");
  assert.match(applied.document.intro, /firma de la marca/);
  assert.equal(applied.document.sections[0]?.body, "Keep this.");
});

test("exact wording is kept and the model is not asked to rewrite it", async () => {
  const pages = [page("logos", "Logos", [textSection("clear-space", "Clear space", "Old.")])];
  let calls = 0;
  const plan = await resolveFiller(
    "Change the Clear space section on Logos to: Leave a margin at least the height of the T.",
    pages,
    async () => {
      calls += 1;
      return { reply: "Changed.", changes: [] };
    },
  );
  assert.equal(calls, 0);
  assert.equal(plan.changes[0]?.body, "Leave a margin at least the height of the T.");
});

test("a clear explanation the rules cannot place is carried out by the model", async () => {
  const pages = [
    page("color", "Color", [textSection("primary", "Primary", "Green.")]),
    page("logos", "Logos", [textSection("clear-space", "Clear space", "Margin.")]),
  ];
  const plan = await resolveFiller(
    "En la página de Color haz que quede claro el uso del verde sobre fondos fotográficos y el contraste mínimo.",
    pages,
    async () => ({
      reply: "Actualicé Primary en Color.",
      changes: [
        { page: "Color", action: "update", title: "Primary", body: "Use Parsnip on photographs only when the contrast stays high." },
        { page: "Logos", action: "remove", title: "Clear space", body: "" },
      ],
    }),
  );
  assert.deepEqual(plan.changes.map((change) => change.categoryId), ["color"]);
  assert.equal(plan.changes[0]?.title, "Primary");
  assert.match(plan.changes[0]?.body ?? "", /contrast stays high/);
});

test("a plain add still asks the model only for the section text", async () => {
  const pages = [page("logos", "Logos", [textSection("clear-space", "Clear space")])];
  const plan = await resolveFiller(
    "Add a Do’s and don’ts section to Logos",
    pages,
    async () => ({
      reply: "Escribí las reglas de Logos.",
      changes: [{
        page: "Logos",
        action: "add",
        title: "Do’s and don’ts",
        body: "Do not rotate the logo. Do not recolor the mark. Keep the clear space around it.",
      }],
    }),
  );
  assert.match(plan.changes[0]?.body ?? "", /Do not rotate the logo/);
  assert.match(plan.reply, /Logos/);
  assert.equal(plan.changes.length, 1);
});

test("pasted images without a section are not applied", () => {
  const pages = [page("logos", "Logos", [textSection("clear-space", "Clear space")])];
  const plan = placePastedImages(planFiller("add these images", pages), "add these images", pages, 1);
  assert.deepEqual(plan.changes, []);
  assert.match(plan.reply, /Which section/);
});

function pastedImage(id: string) {
  return {
    id,
    storageKey: "pages/" + id,
    originalName: id + ".png",
    contentType: "image/png" as const,
  };
}
