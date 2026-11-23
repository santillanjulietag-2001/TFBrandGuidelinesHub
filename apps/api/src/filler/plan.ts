import { layoutBlocks, type GuidelinePage } from "@tfhub/shared";

export type FillerPage = {
  categoryId: string;
  name: string;
  document: GuidelinePage;
};

export type FillerImage = {
  id: string;
  storageKey: string;
  originalName: string;
  contentType: "image/jpeg" | "image/png" | "image/gif" | "image/webp";
};

export type FillerChange = {
  categoryId: string;
  action: "add" | "update" | "remove";
  title: string;
  body: string;
  imageSlots?: number;
  images?: FillerImage[];
  force?: boolean;
  intro?: string;
};

export type FillerFolder = {
  categoryId: string;
  name: string;
};

export type FillerAssetClear = {
  categoryId: string;
  name: string;
};

export type FillerPlan = {
  understood: boolean;
  reply: string;
  changes: FillerChange[];
  clearAssets?: FillerAssetClear[];
};

export type FillerDraftChange = {
  page: string;
  action: "add" | "update" | "remove";
  title: string;
  body: string;
  part?: "section" | "intro";
};

export type FillerDraft = (input: {
  message: string;
  pages: { name: string; intro: string; sections: { title: string; body: string }[] }[];
}) => Promise<{ reply: string; changes: FillerDraftChange[] } | null>;

const dontsTitle = "Do’s and don’ts";

export function planFiller(message: string, pages: FillerPage[], folders?: FillerFolder[]): FillerPlan {
  const spanish = isSpanish(message);
  const folded = fold(message);
  const places = folders ?? pages.map((page) => ({ categoryId: page.categoryId, name: page.name }));
  if (wantsEveryAsset(folded)) {
    return planAssetClear(spanish, message, folded, places);
  }
  if (pages.length === 0) {
    return {
      understood: true,
      reply: spanish
        ? "Todavía no hay páginas de guía. Sube el manual o crea una página en una carpeta."
        : "There are no guideline pages yet. Upload the manual, or write a page in a folder.",
      changes: [],
    };
  }
  const listed = orderedTitles(message);
  const clear = clearsAllSections(folded);
  if (listed.length > 0 || clear) {
    const scope = scopeOf(folded, pages);
    if (scope.kind === "ask") {
      return {
        understood: true,
        reply: spanish
          ? "¿En qué página? Puedes decir el nombre de una carpeta, por ejemplo Colors."
          : "Which page? You can name a folder, for example Color.",
        changes: [],
      };
    }
    return planReplacement(spanish, scope.pages, listed, clear);
  }
  if (isIntroRequest(folded) && !/\b(secci\w*|section|apartado)\b/.test(folded)) {
    return planIntro(spanish, message, pages);
  }
  const rules = rulesOf(message);
  const verbatim = verbatimBody(message);
  const explanation = verbatim ? null : explanationBody(message);
  const written = verbatim ?? explanation;
  let action = actionOf(folded);
  const title = titleOf(message, pages);
  if (!action && title && written) {
    action = "update";
  }
  if (!action) {
    return { understood: false, reply: unclear(spanish), changes: [] };
  }
  if (!title) {
    return {
      understood: true,
      reply: spanish
        ? "¿Cómo se llama la sección? Por ejemplo: una sección de Do’s and don’ts."
        : "What should the section be called? For example: a Do’s and don’ts section.",
      changes: [],
    };
  }
  const scope = scopeOf(folded, pages, title);
  if (scope.kind === "ask") {
    return {
      understood: true,
      reply: spanish
        ? "¿En qué páginas? Puedes decir «en todas las páginas» o el nombre de una carpeta, por ejemplo Typography."
        : "Which pages? You can say “on every page” or name a folder, for example Typography.",
      changes: [],
    };
  }
  const body = action === "remove" ? "" : written ? written : rules.length > 0 ? bodyFromRules(rules) : starterBody();
  const chosen = scope.pages;
  const changes: FillerChange[] = [];
  const added: string[] = [];
  const updated: string[] = [];
  const removed: string[] = [];
  const already: string[] = [];
  const missing: string[] = [];
  const blocked: string[] = [];
  const full: string[] = [];

  for (const page of chosen) {
    const existing = page.document.sections.some((section) => sameTitle(section.title, title));
    if (action === "add") {
      if (existing && (written || rules.length > 0)) {
        changes.push({ categoryId: page.categoryId, action: "update", title, body });
        updated.push(page.name);
        continue;
      }
      if (existing) {
        already.push(page.name);
        continue;
      }
      if (page.document.sections.length >= 30) {
        full.push(page.name);
        continue;
      }
      changes.push({ categoryId: page.categoryId, action, title, body });
      added.push(page.name);
      continue;
    }
    if (action === "update") {
      if (!existing) {
        missing.push(page.name);
        continue;
      }
      if (!written && rules.length === 0) {
        continue;
      }
      changes.push({ categoryId: page.categoryId, action, title, body });
      updated.push(page.name);
      continue;
    }
    const section = page.document.sections.find((item) => sameTitle(item.title, title));
    if (!section) {
      missing.push(page.name);
      continue;
    }
    if (section.images.length > 0 || section.files.length > 0 || section.combinations.length > 0) {
      blocked.push(page.name);
      continue;
    }
    changes.push({ categoryId: page.categoryId, action, title, body: "" });
    removed.push(page.name);
  }

  if (action === "update" && !written && rules.length === 0) {
    return {
      understood: true,
      reply: spanish
        ? "Dime qué debe decir, o pega el texto después de dos puntos. Por ejemplo: cambia la sección " + title + " a: Do not stretch the mark."
        : "Tell me what it should say, or paste the text after a colon. For example: change the " + title + " section to: Do not stretch the mark.",
      changes: [],
    };
  }

  return {
    understood: true,
    reply: describe(spanish, title, action, {
      added,
      updated,
      removed,
      already,
      missing,
      blocked,
      full,
      wroteRules: rules.length > 0 && !written && action !== "remove",
      usedTheirText: Boolean(verbatim) && action !== "remove",
      usedExplanation: Boolean(explanation) && action !== "remove",
    }),
    changes,
  };
}

export async function resolveFiller(
  message: string,
  pages: FillerPage[],
  draft?: FillerDraft,
  imageCount = 0,
  folders?: FillerFolder[],
): Promise<FillerPlan> {
  const finish = (plan: FillerPlan) => placePastedImages(plan, message, pages, imageCount);
  const local = planFiller(message, pages, folders);
  if (local.clearAssets) {
    return local;
  }
  const mode = modelMode(message, local);
  if (!draft || mode === "skip") {
    return finish(local);
  }
  let drafted: { reply: string; changes: FillerDraftChange[] } | null = null;
  try {
    drafted = await draft({
      message,
      pages: pages.map((page) => ({
        name: page.name,
        intro: page.document.intro.slice(0, 400),
        sections: page.document.sections.slice(0, 12).map((section) => ({
          title: section.title,
          body: section.body.slice(0, 400),
        })),
      })),
    });
  } catch {
    drafted = null;
  }
  if (!drafted) {
    return finish(local);
  }
  if (mode === "polish") {
    const improved = local.changes.map((change) => {
      if (change.action !== "add") {
        return change;
      }
      const page = pages.find((item) => item.categoryId === change.categoryId);
      const match = page
        ? drafted.changes.find((item) => item.action === "add" && (sameTitle(item.page, page.name) || sameTitle(item.page, "all")) && sameTitle(item.title, change.title) && item.body.trim().length > 40)
        : undefined;
      return match ? { ...change, body: match.body.trim().slice(0, 4000) } : change;
    });
    const usedModel = improved.some((change, index) => change.body !== local.changes[index]?.body);
    return finish({
      ...local,
      reply: usedModel && drafted.reply.trim() ? drafted.reply.trim() : local.reply,
      changes: improved,
    });
  }
  const modeled = planFromDraft(drafted, pages, message);
  if (modeled && modeled.changes.length > 0) {
    return finish(modeled);
  }
  if (modeled && local.changes.length === 0 && modeled.reply.trim()) {
    return finish(modeled);
  }
  return finish(local);
}

export type ApplyResult = "added" | "updated" | "removed" | "exists" | "missing" | "full" | "has-files";

export function applyFillerChange(document: GuidelinePage, change: FillerChange): { document: GuidelinePage; result: ApplyResult } {
  if (change.intro !== undefined) {
    const next = structuredClone(document);
    next.intro = change.intro.slice(0, 16000);
    return { document: next, result: "updated" };
  }
  const next = structuredClone(document);
  const index = next.sections.findIndex((section) => sameTitle(section.title, change.title));
  if (change.action === "add") {
    if (index >= 0) {
      return { document, result: "exists" };
    }
    if (next.sections.length >= 30) {
      return { document, result: "full" };
    }
    const taken = new Set(next.sections.map((section) => section.id));
    const images = (change.images ?? []).slice(0, 12);
    const section: GuidelinePage["sections"][number] = {
      id: uniqueSectionId(change.title, taken),
      title: change.title.slice(0, 120),
      kind: "text",
      body: change.body.slice(0, 32000),
      images,
      files: [],
      combinations: [],
      groups: [],
    };
    if (images.length > 0) {
      section.blocks = layoutBlocks(section);
    }
    next.sections.push(section);
    return { document: next, result: "added" };
  }
  if (index < 0) {
    return { document, result: "missing" };
  }
  const section = next.sections[index];
  if (!section) {
    return { document, result: "missing" };
  }
  if (change.action === "remove") {
    if (!change.force && (section.images.length > 0 || section.files.length > 0 || section.combinations.length > 0)) {
      return { document, result: "has-files" };
    }
    next.sections.splice(index, 1);
    return { document: next, result: "removed" };
  }
  if (change.body || !change.images?.length) {
    section.body = change.body.slice(0, 32000);
    const text = section.blocks?.find((block) => block.type === "text");
    if (text) {
      text.body = section.body;
    }
  }
  if (change.images?.length) {
    const room = 12 - section.images.length;
    if (room > 0) {
      section.images.push(...change.images.slice(0, room));
    }
    section.blocks = layoutBlocks(section);
  }
  return { document: next, result: "updated" };
}

const maxSectionImages = 12;

export function placePastedImages(plan: FillerPlan, message: string, pages: FillerPage[], imageCount: number): FillerPlan {
  if (imageCount <= 0) {
    return plan;
  }
  if (orderedTitles(message).length > 1 || plan.changes.filter((change) => change.action === "add").length > 1) {
    const spanish = isSpanish(message);
    return {
      ...plan,
      reply: plan.reply + (spanish
        ? " No añadí las imágenes porque el mensaje crea varias secciones."
        : " I did not add the images because the message creates several sections."),
    };
  }
  const spanish = isSpanish(message);
  const folded = fold(message);
  const action = actionOf(folded);
  if (action === "remove") {
    return {
      ...plan,
      reply: plan.reply + (spanish
        ? " No añadí las imágenes porque el mensaje pide quitar la sección."
        : " I did not add the images because the message removes the section."),
    };
  }
  const title = titleOf(message, pages);
  if (!title) {
    if (plan.changes.length > 0) {
      return {
        ...plan,
        reply: plan.reply + (spanish
          ? " No añadí las imágenes porque no dijiste en qué sección van."
          : " I did not add the images because the message does not name a section."),
      };
    }
    return {
      understood: true,
      reply: spanish
        ? "¿En qué sección van las imágenes? Por ejemplo: añade estas imágenes a la sección de Do’s and don’ts en todas las páginas."
        : "Which section should get the images? For example: add these images to the Do’s and don’ts section on every page.",
      changes: [],
    };
  }
  const scope = scopeOf(folded, pages, title);
  if (scope.kind === "ask") {
    if (plan.changes.length > 0) {
      return {
        ...plan,
        reply: plan.reply + (spanish
          ? " No añadí las imágenes porque no dijiste en qué página van."
          : " I did not add the images because the message does not name a page."),
      };
    }
    return {
      understood: true,
      reply: spanish
        ? "¿En qué páginas van las imágenes? Puedes decir «en todas las páginas» o el nombre de una carpeta."
        : "Which pages should get the images? You can say “on every page” or name a folder.",
      changes: [],
    };
  }
  const count = Math.min(imageCount, maxSectionImages);
  const rules = rulesOf(message);
  const added: { name: string; slots: number }[] = [];
  const attached: { name: string; slots: number }[] = [];
  const full: string[] = [];
  const sectionFull: string[] = [];
  const changes: FillerChange[] = [];
  for (const page of scope.pages) {
    const section = page.document.sections.find((item) => sameTitle(item.title, title));
    const planned = plan.changes.find((change) => change.categoryId === page.categoryId && sameTitle(change.title, title));
    if (!section) {
      if (page.document.sections.length >= 30) {
        sectionFull.push(page.name);
        continue;
      }
      const body = planned?.action === "add" ? planned.body : rules.length > 0 ? bodyFromRules(rules) : starterBody();
      changes.push({
        categoryId: page.categoryId,
        action: "add",
        title: planned?.title ?? title,
        body,
        imageSlots: count,
      });
      added.push({ name: page.name, slots: count });
      continue;
    }
    const room = maxSectionImages - section.images.length;
    if (room <= 0) {
      full.push(page.name);
      continue;
    }
    const slots = Math.min(count, room);
    changes.push({
      categoryId: page.categoryId,
      action: "update",
      title: section.title,
      body: planned?.action === "update" ? planned.body : "",
      imageSlots: slots,
    });
    attached.push({ name: page.name, slots });
  }
  return {
    understood: true,
    reply: imagePlacementReply(spanish, title, count, {
      added,
      attached,
      full,
      sectionFull,
      wroteRules: rules.length > 0 && added.length > 0,
      customText: added.length > 0 && changes.some((change) => change.action === "add" && change.body !== "" && change.body !== starterBody()),
    }),
    changes,
  };
}

function modelMode(message: string, plan: FillerPlan): "skip" | "rewrite" | "polish" {
  if (plan.clearAssets) {
    return "skip";
  }
  if (orderedTitles(message).length > 0 || clearsAllSections(fold(message))) {
    return "skip";
  }
  if (plan.changes.some((change) => change.intro !== undefined)) {
    return "skip";
  }
  if (plan.changes.length > 0 && plan.changes.every((change) => change.action === "remove")) {
    return "skip";
  }
  if (verbatimBody(message) && plan.changes.length > 0) {
    return "skip";
  }
  if (rulesOf(message).length > 0 && plan.changes.length > 0) {
    return "skip";
  }
  if (explanationBody(message)) {
    return "rewrite";
  }
  if (!plan.understood && fold(message).length >= 24) {
    return "rewrite";
  }
  if (plan.understood && plan.changes.length === 0 && fold(message).length >= 50) {
    return "rewrite";
  }
  if (plan.changes.some((change) => change.action === "add")) {
    return "polish";
  }
  return "skip";
}

function planFromDraft(
  drafted: { reply: string; changes: FillerDraftChange[] },
  pages: FillerPage[],
  message: string,
): FillerPlan | null {
  const changes: FillerChange[] = [];
  const introAsked = isIntroRequest(fold(message));
  for (const change of drafted.changes) {
    const body = change.body.trim().slice(0, 4000);
    const title = change.title.trim().slice(0, 120);
    if (!title) {
      continue;
    }
    if (change.part === "intro") {
      if (!introAsked || !body) {
        continue;
      }
    } else if (change.action !== "remove" && !body) {
      continue;
    }
    for (const page of targetsFor(change.page, pages, message, change)) {
      if (change.part === "intro") {
        changes.push({
          categoryId: page.categoryId,
          action: "update",
          title: "Introduction",
          body: "",
          intro: body,
        });
        continue;
      }
      const existing = page.document.sections.find((section) => sameTitle(section.title, title));
      let action = change.action;
      if (action === "update" && !existing) {
        action = "add";
      }
      if (action === "add" && existing) {
        action = "update";
      }
      if (action === "remove" && !existing) {
        continue;
      }
      if (action !== "remove" && !body) {
        continue;
      }
      changes.push({
        categoryId: page.categoryId,
        action,
        title: existing?.title ?? title,
        body: action === "remove" ? "" : body,
      });
    }
  }
  if (changes.length === 0) {
    return drafted.reply.trim()
      ? { understood: true, reply: drafted.reply.trim(), changes: [] }
      : null;
  }
  return { understood: true, reply: drafted.reply.trim() || "Done.", changes };
}

function targetsFor(requested: string, pages: FillerPage[], message: string, change: FillerDraftChange): FillerPage[] {
  if (sameTitle(requested, "all")) {
    return wantsEveryPage(fold(message)) ? pages : [];
  }
  const page = pages.find((item) => sameTitle(item.name, requested));
  if (!page) {
    return [];
  }
  if (pageReferenced(message, page.name)) {
    return [page];
  }
  if (change.part === "intro") {
    return [];
  }
  const title = fold(change.title);
  if (title.length < 3 || !mentions(fold(message), title)) {
    return [];
  }
  const owners = pages.filter((item) => item.document.sections.some((section) => sameTitle(section.title, change.title)));
  return owners.length === 1 && owners[0]?.categoryId === page.categoryId ? [page] : [];
}

function pageReferenced(message: string, pageName: string): boolean {
  const folded = fold(message);
  const name = fold(pageName);
  if (name.length < 3) {
    return false;
  }
  if (mentions(folded, name)) {
    return true;
  }
  return name.length >= 4 && folded.includes(name);
}

function wantsEveryPage(folded: string): boolean {
  return /\b(todas las paginas|todos las paginas|all pages|every page|en todas|on every page|on all pages)\b/.test(folded);
}

function isIntroRequest(folded: string): boolean {
  return /\b(introduccion|introduction)\b/.test(folded);
}

function planIntro(spanish: boolean, message: string, pages: FillerPage[]): FillerPlan {
  const written = verbatimBody(message) ?? explanationBody(message);
  const scope = scopeOf(fold(message), pages);
  if (scope.kind === "ask") {
    return {
      understood: true,
      reply: spanish
        ? "¿En qué página cambio la introducción? Puedes decir el nombre de una carpeta o «en todas las páginas»."
        : "Which introduction should I change? Name the page, or say “on every page”.",
      changes: [],
    };
  }
  if (!written) {
    return {
      understood: true,
      reply: spanish
        ? "¿Qué debe decir la introducción? Escríbela después de dos puntos."
        : "What should the introduction say? Write it after a colon.",
      changes: [],
    };
  }
  const names = scope.pages.map((page) => page.name);
  return {
    understood: true,
    reply: spanish
      ? "Actualicé la introducción en " + joinNames(names, true) + "."
      : "Updated the introduction on " + joinNames(names, false) + ".",
    changes: scope.pages.map((page) => ({
      categoryId: page.categoryId,
      action: "update" as const,
      title: "Introduction",
      body: "",
      intro: written.slice(0, 4000),
    })),
  };
}

function verbatimBody(message: string): string | null {
  const labeled = message.match(/\b(?:que diga(?: que)?|diga que|con este texto|con el texto|usa este texto|use this text|with this text|that says)\s*[:\-]?\s*([\s\S]{8,})$/i);
  if (labeled?.[1]) {
    return labeled[1].trim().slice(0, 4000);
  }
  const quote = message.match(/[“"]([^"”]{40,4000})[”"]/);
  if (quote?.[1]) {
    return quote[1].trim().slice(0, 4000);
  }
  if (orderedTitles(message).length > 0) {
    return null;
  }
  const colonAt = message.lastIndexOf(":");
  if (colonAt < 0) {
    return null;
  }
  const left = message.slice(0, colonAt);
  if (/\b(?:page|pagina|página|folder|carpeta|orden|order)\s*$/i.test(left)) {
    return null;
  }
  const right = message.slice(colonAt + 1).trim();
  if (right.length < 12) {
    return null;
  }
  return right.slice(0, 4000);
}

function explanationBody(message: string): string | null {
  const match = message.match(/\b(?:explica que|explique que|explicar que|explicando que|explain that|explaining that|should say that|should say|debe decir que|debe decir|debe quedar|dejando claro que|quede claro que|so that)\s+([\s\S]{12,})$/i);
  if (!match?.[1]) {
    return null;
  }
  return match[1].trim().slice(0, 4000);
}

function wantsEveryAsset(folded: string): boolean {
  const verb = /\b(delete|remove|elimin\w*|borr\w*|quit\w*)\b/.test(folded);
  const asset = /\b(assets?|archivos?)\b/.test(folded);
  if (!verb || !asset) {
    return false;
  }
  return /\b(every|all|todos|todas|cada)\b/.test(folded) || /\b(?:page|pagina|folder|carpeta)\s*:/.test(folded);
}

function planAssetClear(spanish: boolean, message: string, folded: string, folders: FillerFolder[]): FillerPlan {
  if (folders.length === 0) {
    return {
      understood: true,
      reply: spanish
        ? "Todavía no hay páginas. Crea una carpeta y vuelve a pedirlo."
        : "There are no pages yet. Create a folder, then ask again.",
      changes: [],
    };
  }
  const labeled = pageLabel(message);
  if (labeled) {
    const exact = folders.find((folder) => sameTitle(folder.name, labeled));
    if (!exact) {
      return {
        understood: true,
        reply: spanish
          ? "No encuentro una página llamada «" + labeled + "»."
          : "I can’t find a page called “" + labeled + "”.",
        changes: [],
      };
    }
    return assetClearPlan([exact]);
  }
  if (/\b(todas las paginas|todos las paginas|all pages|every page|en todas|on every page|on all pages)\b/.test(folded)) {
    return assetClearPlan(folders);
  }
  const named = longestNames(folders.filter((folder) => mentions(folded, fold(folder.name))));
  if (named.length === 0) {
    return {
      understood: true,
      reply: spanish
        ? "¿En qué página? Di el nombre de la carpeta, por ejemplo: borra todos los assets de la página Templates."
        : "Which page? Name the folder, for example: delete every asset in page: Templates.",
      changes: [],
    };
  }
  return assetClearPlan(named);
}

function assetClearPlan(folders: FillerFolder[]): FillerPlan {
  return {
    understood: true,
    reply: "",
    changes: [],
    clearAssets: folders.map((folder) => ({ categoryId: folder.categoryId, name: folder.name })),
  };
}

export function describeAssetClear(spanish: boolean, results: { name: string; count: number }[]): string {
  const cleared = results.filter((item) => item.count > 0);
  const empty = results.filter((item) => item.count === 0);
  const parts: string[] = [];
  if (spanish) {
    for (const item of cleared) {
      parts.push(item.count === 1
        ? "Quité 1 asset de " + item.name + "."
        : "Quité " + item.count + " assets de " + item.name + ".");
    }
    if (cleared.length > 0) {
      parts.push("Siguen en Deleted assets, y desde ahí se pueden restaurar.");
    }
    if (empty.length > 0) {
      parts.push(joinNames(empty.map((item) => item.name), true) + (empty.length === 1 ? " no tenía assets." : " no tenían assets."));
    }
  } else {
    for (const item of cleared) {
      parts.push(item.count === 1
        ? "Removed 1 asset from " + item.name + "."
        : "Removed " + item.count + " assets from " + item.name + ".");
    }
    if (cleared.length > 0) {
      parts.push("They stay in Deleted assets, where you can restore them.");
    }
    if (empty.length > 0) {
      parts.push(joinNames(empty.map((item) => item.name), false) + (empty.length === 1 ? " had no assets." : " had no assets."));
    }
  }
  if (parts.length === 0) {
    return spanish ? "No cambié ninguna página." : "No pages were changed.";
  }
  return parts.join(" ");
}

function pageLabel(message: string): string | null {
  const match = message.match(/\b(?:page|pagina|página|folder|carpeta)\s*:\s*(.+)$/i);
  if (!match?.[1]) {
    return null;
  }
  const label = match[1].trim().replace(/[\s.!?,;]+$/g, "").trim();
  return label.length >= 2 ? label.slice(0, 180) : null;
}

function longestNames<T extends { name: string }>(named: T[]): T[] {
  return named.filter((item) => {
    const mine = fold(item.name);
    return !named.some((other) => {
      const theirs = fold(other.name);
      return theirs.length > mine.length && theirs.includes(mine);
    });
  });
}

function actionOf(folded: string): "add" | "update" | "remove" | null {
  const add = /\b(agreg\w*|anad\w*|add|creat\w*|inclu\w*|pon\w*|insert\w*|create|include)\b/.test(folded);
  const remove = /\b(remove|delete|quit\w*|elimin\w*|borr\w*)\b/.test(folded);
  const update = /\b(cambi\w*|chang\w*|reescrib\w*|rewrite|update|edit\w*|actualiz\w*|modific\w*|corrig\w*|sustitu\w*|reemplaz\w*)\b/.test(folded);
  if (remove && !add) {
    return "remove";
  }
  if (update && !add) {
    return "update";
  }
  return add ? "add" : null;
}

function titleOf(message: string, pages: FillerPage[]): string | null {
  const quoted = message.match(/[“"]([^"”]{2,80})[”"]/);
  if (quoted?.[1] && quoted[1].trim().length < 40) {
    const title = cleanTitle(quoted[1]);
    if (acceptableTitle(title)) {
      return preferExisting(title, pages);
    }
  }
  if (/dos and donts/.test(fold(message))) {
    return dontsTitle;
  }
  const leading = message.match(/(?:the|la|el)\s+([^:.,\n]{2,80}?)\s+(?:secci[oó]n|section|apartado)\b/i);
  if (leading?.[1]) {
    const title = cleanTitle(leading[1]);
    if (acceptableTitle(title)) {
      return preferExisting(title, pages);
    }
  }
  const trailing = message.match(/(?:to|en|a|al)\s+(?:the|la|el)\s+([^:.,\n]{2,80}?)\s+(?:secci[oó]n|section|apartado)\b/i);
  if (trailing?.[1]) {
    const title = cleanTitle(trailing[1]);
    if (acceptableTitle(title)) {
      return preferExisting(title, pages);
    }
  }
  const match = message.match(/(?:secci[oó]n|section|apartado)\s+(?:de\s+|called\s+|named\s+|llamada\s+|titulada\s+|que se llame\s+)?["“]?([^:"”.,\n]{2,80})/i);
  const phrase = match?.[1] ? cleanTitle(match[1]) : "";
  const mentioned = mentionedTitle(message, pages);
  if (mentioned && (!acceptableTitle(phrase) || swallows(phrase, mentioned))) {
    return mentioned;
  }
  if (acceptableTitle(phrase)) {
    return preferExisting(phrase, pages);
  }
  return mentioned;
}

function acceptableTitle(title: string): boolean {
  return title.length >= 2 && !/^(en|on|to|in|de|the|a|an|todas|all|every|que|para)$/i.test(title);
}

function swallows(phrase: string, mentioned: string): boolean {
  const left = fold(phrase);
  const right = fold(mentioned);
  return left.includes(right) && left.length > right.length + 6;
}

function preferExisting(title: string, pages: FillerPage[]): string {
  for (const page of pages) {
    const found = page.document.sections.find((section) => sameTitle(section.title, title));
    if (found) {
      return found.title;
    }
  }
  return title;
}

function mentionedTitle(message: string, pages: FillerPage[]): string | null {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    for (const section of page.document.sections) {
      const key = fold(section.title);
      if (seen.has(key) || key.length < 3) {
        continue;
      }
      if (!mentions(fold(message), key) || !titleIsTarget(message, section.title)) {
        continue;
      }
      seen.add(key);
      found.push(section.title);
    }
  }
  const longest = found.filter((title) => {
    const mine = fold(title);
    return !found.some((other) => {
      const theirs = fold(other);
      return theirs.length > mine.length && theirs.includes(mine);
    });
  });
  return longest.length === 1 ? longest[0] ?? null : null;
}

function titleIsTarget(message: string, title: string): boolean {
  const folded = fold(message);
  const name = fold(title);
  const index = folded.indexOf(name);
  if (index < 0) {
    return false;
  }
  const before = folded.slice(Math.max(0, index - 28), index);
  const after = folded.slice(index, index + name.length + 36);
  const cue = /\b(secci\w*|section|apartado|cambi\w*|chang\w*|reescrib\w*|rewrite|update|edit\w*|modific\w*|corrig\w*|debe|diga|explica\w*|explain\w*|should say|so that|texto|text)\b/;
  return cue.test(before) || cue.test(after);
}

function cleanTitle(raw: string): string {
  return raw
    .replace(/\b(en todas las p[aá]ginas|on all pages|on every page|to every page|en cada p[aá]gina|to all pages)\b.*$/i, "")
    .replace(/\s+(?:diga que|debe decir(?: que)?|explica que|explique que|explain that|should say|para que|so that|con este texto|with this text)\b.*$/i, "")
    .replace(/\s+(en|on|to|in)\s+.*$/i, "")
    .trim()
    .slice(0, 80);
}

function scopeOf(folded: string, pages: FillerPage[], title?: string | null): { kind: "pages"; pages: FillerPage[] } | { kind: "ask" } {
  if (wantsEveryPage(folded)) {
    return { kind: "pages", pages };
  }
  const named = longestNames(pages.filter((page) => mentions(folded, fold(page.name))));
  if (named.length > 0) {
    return { kind: "pages", pages: named };
  }
  if (title) {
    const owners = pages.filter((page) => page.document.sections.some((section) => sameTitle(section.title, title)));
    if (owners.length === 1) {
      return { kind: "pages", pages: owners };
    }
  }
  return { kind: "ask" };
}

function mentions(foldedMessage: string, foldedName: string): boolean {
  if (foldedName.length < 3) {
    return false;
  }
  const pattern = new RegExp("(?:^|\\b)" + foldedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:es|s)?(?:\\b|$)");
  return pattern.test(foldedMessage);
}

function clearsAllSections(folded: string): boolean {
  return /\b(todas las secciones|todos las secciones|all sections|every section)\b/.test(folded);
}

function orderedTitles(message: string): string[] {
  const marked = message.match(/(?:en este orden|in this order|en el siguiente orden|siguiente orden)\s*:\s*([^\n]+)/i);
  if (!marked?.[1]) {
    return [];
  }
  const seen = new Set<string>();
  const titles: string[] = [];
  for (const part of marked[1].replace(/\.\s*$/, "").split(",")) {
    const title = listTitle(part);
    const key = fold(title).replace(/[^a-z0-9]+/g, " ").trim();
    if (title.length < 2 || seen.has(key)) {
      continue;
    }
    seen.add(key);
    titles.push(title);
    if (titles.length >= 30) {
      break;
    }
  }
  return titles;
}

function listTitle(raw: string): string {
  const title = raw.replace(/^[\s\-–—]+/, "").replace(/[\s.;:]+$/, "").trim();
  if (/do\s*(&|and)\s*don'?t?s/i.test(title) || /dos and donts/.test(fold(title))) {
    return dontsTitle;
  }
  return title.slice(0, 80);
}

function planReplacement(spanish: boolean, chosen: FillerPage[], titles: string[], clear: boolean): FillerPlan {
  const changes: FillerChange[] = [];
  const removed: string[] = [];
  const added: string[] = [];
  const keptFiles: string[] = [];
  for (const page of chosen) {
    if (clear) {
      for (const section of page.document.sections) {
        const held = section.images.length > 0 || section.files.length > 0 || section.combinations.length > 0;
        if (held) {
          keptFiles.push(page.name);
        }
        changes.push({
          categoryId: page.categoryId,
          action: "remove",
          title: section.title,
          body: "",
          force: true,
        });
        removed.push(section.title);
      }
    }
    let room = 30 - (clear ? 0 : page.document.sections.length);
    for (const title of titles) {
      const exists = !clear && page.document.sections.some((section) => sameTitle(section.title, title));
      if (exists || room <= 0) {
        continue;
      }
      room -= 1;
      changes.push({
        categoryId: page.categoryId,
        action: "add",
        title,
        body: starterBody(),
      });
      added.push(title);
    }
  }
  return {
    understood: true,
    reply: replacementReply(spanish, chosen.map((page) => page.name), {
      removed: removed.length,
      added,
      keptFiles: [...new Set(keptFiles)],
      clear,
    }),
    changes,
  };
}

function replacementReply(
  spanish: boolean,
  pages: string[],
  groups: { removed: number; added: string[]; keptFiles: string[]; clear: boolean },
): string {
  const where = joinNames(pages, spanish);
  const parts: string[] = [];
  if (spanish) {
    if (groups.clear && groups.removed > 0) {
      parts.push("Quité las " + groups.removed + " secciones de " + where + ".");
    } else if (groups.clear) {
      parts.push(where + " no tenía secciones.");
    }
    if (groups.keptFiles.length) {
      parts.push("También quité las que tenían imágenes o archivos, para dejar el orden que pediste.");
    }
    if (groups.added.length) {
      parts.push("Añadí, en este orden, " + joinNames(groups.added, true) + ".");
      parts.push("El texto de cada una es un punto de partida en inglés. Puedes editarlo en la página.");
    }
  } else {
    if (groups.clear && groups.removed > 0) {
      parts.push("Removed the " + groups.removed + " sections on " + where + ".");
    } else if (groups.clear) {
      parts.push(where + " had no sections.");
    }
    if (groups.keptFiles.length) {
      parts.push("I also removed the ones that had images or files, so the page follows the order you asked for.");
    }
    if (groups.added.length) {
      parts.push("Added, in this order, " + joinNames(groups.added, false) + ".");
      parts.push("Each one starts with placeholder text in English. You can edit it on the page.");
    }
  }
  if (parts.length === 0) {
    return spanish ? "No cambié ninguna página." : "No pages were changed.";
  }
  return parts.join(" ");
}

function rulesOf(message: string): string[] {
  return message
    .split(/\n+|(?<=\.)\s+(?=Do not\b)/i)
    .map((line) => line.trim().replace(/^[-*•]\s*/, ""))
    .filter((line) => /^do not\b/i.test(line))
    .slice(0, 12);
}

function bodyFromRules(rules: string[]): string {
  return ["Follow this guide so this part of the brand is displayed properly.", "", ...rules].join("\n");
}

function starterBody(): string {
  return bodyFromRules([
    "Do not stretch, distort or redraw what this page supplies.",
    "Do not invent a new version outside this guidance.",
  ]);
}

function textNote(
  spanish: boolean,
  groups: { wroteRules: boolean; usedTheirText: boolean; usedExplanation: boolean; added: string[]; updated: string[] },
): string {
  if (groups.added.length === 0 && groups.updated.length === 0) {
    return "";
  }
  if (groups.wroteRules) {
    return spanish ? "Usé las reglas que escribiste." : "I used the rules you wrote.";
  }
  if (groups.usedTheirText) {
    return spanish ? "Usé el texto que escribiste." : "I used the text you wrote.";
  }
  if (groups.usedExplanation) {
    return spanish ? "Puse tu explicación como texto de la sección." : "I used your explanation as the section text.";
  }
  if (groups.added.length === 0) {
    return "";
  }
  return spanish
    ? "El texto es un punto de partida en inglés, como el resto de las guías. Puedes editarlo en cada página."
    : "The text is a starting point in English, like the rest of the guidelines. You can edit it on each page.";
}

function describe(
  spanish: boolean,
  title: string,
  action: "add" | "update" | "remove",
  groups: {
    added: string[];
    updated: string[];
    removed: string[];
    already: string[];
    missing: string[];
    blocked: string[];
    full: string[];
    wroteRules: boolean;
    usedTheirText: boolean;
    usedExplanation: boolean;
  },
): string {
  const parts: string[] = [];
  const note = textNote(spanish, groups);
  if (spanish) {
    if (groups.added.length) {
      parts.push("Añadí la sección " + title + " en " + joinNames(groups.added, true) + ".");
    }
    if (groups.updated.length) {
      parts.push("Actualicé la sección " + title + " en " + joinNames(groups.updated, true) + ".");
    }
    if (note) {
      parts.push(note);
    }
    if (groups.removed.length) {
      parts.push("Quité la sección " + title + " de " + joinNames(groups.removed, true) + ".");
    }
    if (groups.already.length) {
      parts.push(joinNames(groups.already, true) + (groups.already.length === 1 ? " ya tenía" : " ya tenían") + " esa sección, así que no la dupliqué.");
    }
    if (groups.missing.length && action !== "add") {
      parts.push(joinNames(groups.missing, true) + (groups.missing.length === 1 ? " no tiene" : " no tienen") + " esa sección.");
    }
    if (groups.blocked.length) {
      parts.push("No quité la sección en " + joinNames(groups.blocked, true) + " porque tiene imágenes o archivos.");
    }
    if (groups.full.length) {
      parts.push(joinNames(groups.full, true) + (groups.full.length === 1 ? " ya tiene" : " ya tienen") + " el máximo de secciones.");
    }
  } else {
    if (groups.added.length) {
      parts.push("Added " + title + " to " + joinNames(groups.added, false) + ".");
    }
    if (groups.updated.length) {
      parts.push("Updated " + title + " on " + joinNames(groups.updated, false) + ".");
    }
    if (note) {
      parts.push(note);
    }
    if (groups.removed.length) {
      parts.push("Removed " + title + " from " + joinNames(groups.removed, false) + ".");
    }
    if (groups.already.length) {
      parts.push(joinNames(groups.already, false) + (groups.already.length === 1 ? " already had" : " already had") + " that section, so I left it.");
    }
    if (groups.missing.length && action !== "add") {
      parts.push(joinNames(groups.missing, false) + (groups.missing.length === 1 ? " does not have" : " do not have") + " that section.");
    }
    if (groups.blocked.length) {
      parts.push("I left the section on " + joinNames(groups.blocked, false) + " because it has images or files.");
    }
    if (groups.full.length) {
      parts.push(joinNames(groups.full, false) + (groups.full.length === 1 ? " already has" : " already have") + " the maximum number of sections.");
    }
  }
  if (parts.length === 0) {
    return spanish ? "No cambié ninguna página." : "No pages were changed.";
  }
  return parts.join(" ");
}

function imagePlacementReply(
  spanish: boolean,
  title: string,
  requested: number,
  groups: {
    added: { name: string; slots: number }[];
    attached: { name: string; slots: number }[];
    full: string[];
    sectionFull: string[];
    wroteRules: boolean;
    customText: boolean;
  },
): string {
  const parts: string[] = [];
  for (const [slots, names] of groupBySlots(groups.added)) {
    parts.push(spanish
      ? "Añadí la sección " + title + " con " + imagePhrase(slots, true) + " en " + joinNames(names, true) + "."
      : "Added " + title + " to " + joinNames(names, false) + ", with " + imagePhrase(slots, false) + ".");
  }
  if (groups.added.length) {
    parts.push(groups.wroteRules
      ? (spanish ? "Usé las reglas que escribiste." : "I used the rules you wrote.")
      : groups.customText
        ? (spanish ? "Usé el texto que escribiste." : "I used the text you wrote.")
        : (spanish
          ? "El texto es un punto de partida en inglés, como el resto de las guías. Puedes editarlo en cada página."
          : "The text is a starting point in English, like the rest of the guidelines. You can edit it on each page."));
  }
  for (const [slots, names] of groupBySlots(groups.attached)) {
    parts.push(spanish
      ? "Añadí " + imagePhrase(slots, true) + " a la sección " + title + " en " + joinNames(names, true) + "."
      : "Added " + imagePhrase(slots, false) + " to " + title + " on " + joinNames(names, false) + ".");
  }
  const tight = groups.attached.filter((item) => item.slots < requested);
  if (tight.length) {
    parts.push(spanish
      ? "En " + joinNames(tight.map((item) => item.name), true) + " no cabían todas: una sección admite hasta 12 imágenes."
      : "Not every image fit on " + joinNames(tight.map((item) => item.name), false) + ". A section holds up to 12 images.");
  }
  if (groups.full.length) {
    parts.push(spanish
      ? joinNames(groups.full, true) + (groups.full.length === 1 ? " ya tiene" : " ya tienen") + " el máximo de imágenes en esa sección."
      : joinNames(groups.full, false) + (groups.full.length === 1 ? " already has" : " already have") + " the maximum number of images in that section.");
  }
  if (groups.sectionFull.length) {
    parts.push(spanish
      ? joinNames(groups.sectionFull, true) + (groups.sectionFull.length === 1 ? " ya tiene" : " ya tienen") + " el máximo de secciones."
      : joinNames(groups.sectionFull, false) + (groups.sectionFull.length === 1 ? " already has" : " already have") + " the maximum number of sections.");
  }
  if (parts.length === 0) {
    return spanish ? "No cambié ninguna página." : "No pages were changed.";
  }
  return parts.join(" ");
}

function groupBySlots(items: { name: string; slots: number }[]): [number, string[]][] {
  const grouped = new Map<number, string[]>();
  for (const item of items) {
    const names = grouped.get(item.slots) ?? [];
    names.push(item.name);
    grouped.set(item.slots, names);
  }
  return [...grouped.entries()];
}

function imagePhrase(count: number, spanish: boolean): string {
  if (spanish) {
    return count === 1 ? "1 imagen" : count + " imágenes";
  }
  return count === 1 ? "1 image" : count + " images";
}

function joinNames(names: string[], spanish: boolean): string {
  if (names.length === 1) {
    return names[0] ?? "";
  }
  const last = names[names.length - 1] ?? "";
  const rest = names.slice(0, -1).join(", ");
  return rest + (spanish ? " y " : " and ") + last;
}

export function isSpanish(message: string): boolean {
  return /\b(quiero|agrega|agregar|anade|seccion|pagina|paginas|todas|quita|quit\w*|elimina|elimin\w*|cambia|tambien|por favor|anadir|borr\w*|archiv\w*|reescrib\w*|explica\w*|debe|texto|introduccion|modific\w*|corrige\w*|sustitu\w*|reemplaz\w*)\b/.test(fold(message));
}

function unclear(spanish: boolean): string {
  return spanish
    ? "Dime la página, la sección y qué debe decir. También puedo añadir o quitar una sección, cambiar la introducción, o borrar todos los assets de una página."
    : "Tell me the page, the section, and what it should say. I can also add or remove a section, change an introduction, or delete every asset on a page.";
}

export function fold(value: string): string {
  return value
    .replace(/[’‘´`']/g, "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

export function sameTitle(left: string, right: string): boolean {
  return fold(left).replace(/[^a-z0-9]+/g, " ").trim() === fold(right).replace(/[^a-z0-9]+/g, " ").trim();
}

function uniqueSectionId(title: string, taken: Set<string>): string {
  const base = fold(title).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "section";
  let id = base;
  let count = 2;
  while (taken.has(id)) {
    id = (base + "-" + count).slice(0, 80);
    count += 1;
  }
  return id;
}
