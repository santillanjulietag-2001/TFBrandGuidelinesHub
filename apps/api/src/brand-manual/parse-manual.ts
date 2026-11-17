export type ManualLine = { text: string; size: number };

export type ImportedSwatch = {
  name: string;
  hex: string;
  rgb: string;
  cmyk: string;
  pantone?: string;
};

export type ImportedSection = {
  id: string;
  title: string;
  kind: "text";
  body: string;
  images: [];
  files: [];
  combinations: [];
};

export type ImportedPage = {
  name: string;
  description: string;
  document: {
    intro: string;
    sections: ImportedSection[];
  };
  swatches: ImportedSwatch[];
};

const TOPICS: { name: string; aliases: string[] }[] = [
  { name: "Logos", aliases: ["logo", "logos", "logotype", "logotypes", "logotipo", "logotipos", "wordmark", "brand mark", "our mark"] },
  { name: "Color", aliases: ["color", "colors", "colour", "colours", "colores", "paleta", "paleta de color", "color palette", "colour palette", "our colors", "our colours"] },
  { name: "Typography", aliases: ["typography", "typeface", "typefaces", "font", "fonts", "tipografia", "tipografias", "fuentes", "type"] },
  { name: "Graphic Device", aliases: ["graphic device", "graphic devices", "graphics", "dispositivo grafico", "recurso grafico", "grafismos", "patterns", "pattern"] },
  { name: "Illustrations", aliases: ["illustration", "illustrations", "ilustracion", "ilustraciones"] },
  { name: "Art Direction", aliases: ["art direction", "photography", "imagery", "direccion de arte", "fotografia"] },
  { name: "Tone of Voice", aliases: ["tone of voice", "brand voice", "verbal identity", "tono de voz", "voz de marca", "messaging"] },
];

const SKIPPED = new Set([
  "contents",
  "table of contents",
  "index",
  "cover",
  "colophon",
  "copyright",
  "thank you",
  "thanks",
  "agenda",
  "indice",
  "contenido",
]);

type Role = "blank" | "chapter" | "section" | "body";

type Draft = {
  name: string;
  intro: string[];
  sections: { title: string; lines: string[] }[];
};

export function pagesFromManual(input: ManualLine[]): ImportedPage[] {
  const lines = input.map((line) => ({
    text: line.text.replace(/[ \t]+/g, " ").trim(),
    size: line.size,
  }));
  const roles = assignRoles(lines);
  const drafts = groupDrafts(lines, roles);
  const pages: ImportedPage[] = [];
  for (const draft of drafts) {
    const page = finishDraft(draft);
    const amount = page.document.intro.length + page.document.sections.reduce((total, section) => total + section.body.length, 0);
    if (amount >= 40) {
      pages.push(page);
    }
  }
  return pages.slice(0, 12);
}

function assignRoles(lines: ManualLine[]): Role[] {
  const body = bodySize(lines);
  const roles: Role[] = lines.map((line) => (line.text && !isNoise(line.text) ? "body" : "blank"));
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line || roles[index] === "blank" || !looksLikeHeading(line.text) || followedByColor(lines, index)) {
      continue;
    }
    const ratio = body > 0 && line.size > 0 ? line.size / body : 1;
    if (ratio >= 1.7) {
      roles[index] = "chapter";
    } else if (ratio >= 1.15) {
      roles[index] = topicOf(line.text) ? "chapter" : "section";
    } else if (hasBreakBefore(lines, index) && hasTextAfter(lines, index)) {
      roles[index] = topicOf(line.text) || capsChapter(line.text) ? "chapter" : "section";
    }
  }
  demoteMinorChapters(lines, roles);
  return roles;
}

function groupDrafts(lines: ManualLine[], roles: Role[]): Draft[] {
  const drafts: Draft[] = [];
  const byName = new Map<string, Draft>();
  const state: { page: Draft | null; section: { title: string; lines: string[] } | null; skipping: boolean } = {
    page: null,
    section: null,
    skipping: false,
  };

  function open(name: string, heading: string): void {
    const existing = byName.get(name);
    if (existing) {
      state.page = existing;
      state.section = { title: clip(heading, 120), lines: [] };
      existing.sections.push(state.section);
      return;
    }
    const created: Draft = { name, intro: [], sections: [] };
    state.page = created;
    state.section = null;
    drafts.push(created);
    byName.set(name, created);
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const role = roles[index];
    const page = state.page;
    if (!line || role === "blank") {
      if (state.skipping || !page) {
        continue;
      }
      const target = state.section ? state.section.lines : page.intro;
      if (target.length > 0 && target[target.length - 1] !== "") {
        target.push("");
      }
      continue;
    }
    if (role === "chapter") {
      const name = pageName(line.text);
      if (SKIPPED.has(fold(name))) {
        state.skipping = true;
        continue;
      }
      state.skipping = false;
      open(name, cleanTitle(line.text));
      continue;
    }
    if (state.skipping || !page) {
      continue;
    }
    if (role === "section") {
      state.section = { title: cleanTitle(line.text), lines: [] };
      page.sections.push(state.section);
      continue;
    }
    (state.section ? state.section.lines : page.intro).push(line.text);
  }
  return drafts;
}

function finishDraft(draft: Draft): ImportedPage {
  let intro = joinBody(draft.intro).slice(0, 16000);
  const used = new Set<string>();
  const sections: ImportedSection[] = [];
  for (const section of draft.sections) {
    const body = joinBody(section.lines).slice(0, 32000);
    const title = section.title.trim();
    if (!title || !body) {
      continue;
    }
    sections.push(sectionOf(slugId(title, used), title, body));
  }
  if (intro.length > 1400) {
    const paragraphs = intro.split(/\n\n/);
    const rest = paragraphs.slice(1).join("\n\n").trim();
    intro = (paragraphs[0] ?? intro).slice(0, 16000);
    if (rest) {
      sections.unshift(sectionOf(slugId("Overview", used), "Overview", rest.slice(0, 32000)));
    }
  }
  const summary = describe(intro);
  if (sections.length === 0 && intro) {
    const lead = firstSentence(intro);
    sections.push(sectionOf(slugId(draft.name, used), draft.name, intro));
    intro = lead.length < intro.length ? lead : "";
  }
  if (!intro && sections[0] && sections.length > 1) {
    intro = firstSentence(sections[0].body) || sections[0].body.slice(0, 700);
  }
  const swatches = draft.name === "Color"
    ? swatchesFromText([intro, ...sections.map((section) => section.title + "\n" + section.body)].join("\n"))
    : [];
  return {
    name: draft.name,
    description: summary || describe(sections[0]?.body ?? ""),
    document: { intro, sections: sections.slice(0, 24) },
    swatches,
  };
}

function sectionOf(id: string, title: string, body: string): ImportedSection {
  return { id, title, kind: "text", body, images: [], files: [], combinations: [] };
}

function bodySize(lines: ManualLine[]): number {
  const long = lines.filter((line) => line.text.length >= 40 && line.size > 0).map((line) => line.size).sort((left, right) => left - right);
  const sample = long.length >= 3 ? long : lines.map((line) => line.size).filter((size) => size > 0).sort((left, right) => left - right);
  if (sample.length === 0) {
    return 12;
  }
  return sample[Math.floor(sample.length / 2)] ?? 12;
}

function demoteMinorChapters(lines: ManualLine[], roles: Role[]): void {
  let charsSince = 0;
  let seenChapter = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line) {
      continue;
    }
    if (roles[index] !== "chapter") {
      if (roles[index] === "body") {
        charsSince += line.text.length;
      }
      continue;
    }
    const minor = seenChapter && charsSince < 100 && !topicOf(line.text) && !capsChapter(line.text);
    if (minor) {
      roles[index] = "section";
      continue;
    }
    seenChapter = true;
    charsSince = 0;
  }
}

function looksLikeHeading(text: string): boolean {
  if (text.length < 2 || text.length > 72) {
    return false;
  }
  if (/[.!?;:]$/.test(text) || hexesIn(text).length > 0) {
    return false;
  }
  if (/^(hex|rgb|cmyk|pantone|pms)\b/i.test(text)) {
    return false;
  }
  const words = text.split(/\s+/);
  if (words.length > 8 || !/^[\p{Lu}\d]/u.test(text)) {
    return false;
  }
  return true;
}

function hasBreakBefore(lines: ManualLine[], index: number): boolean {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const text = lines[cursor]?.text ?? "";
    if (!text) {
      return true;
    }
    return /[.!?]$/.test(text);
  }
  return true;
}

function hasTextAfter(lines: ManualLine[], index: number): boolean {
  for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
    if (lines[cursor]?.text) {
      return true;
    }
  }
  return false;
}

function followedByColor(lines: ManualLine[], index: number): boolean {
  for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
    const text = lines[cursor]?.text ?? "";
    if (!text) {
      continue;
    }
    return hexesIn(text).length > 0 || /^(hex|rgb|cmyk|pantone|pms)\b/i.test(text);
  }
  return false;
}

function capsChapter(text: string): boolean {
  const words = stripNumber(text).split(/\s+/);
  if (words.length < 2 || words.length > 6) {
    return false;
  }
  if (/^(do|don|never|always|avoid)\b/i.test(words[0] ?? "")) {
    return false;
  }
  const letters = words.join("").replace(/[^\p{L}]/gu, "");
  return letters.length >= 6 && letters === letters.toUpperCase();
}

function isNoise(text: string): boolean {
  return /^\d{1,3}$/.test(text) || /\.{3,}\s*\d{0,3}$/.test(text) || (/\s{2,}\d{1,3}$/.test(text) && text.length < 60);
}

function pageName(text: string): string {
  const topic = topicOf(text);
  if (topic) {
    return topic;
  }
  const raw = stripNumber(text).replace(/\s+/g, " ").trim();
  const letters = raw.replace(/[^\p{L}]/gu, "");
  const titled = letters.length > 0 && letters === letters.toUpperCase()
    ? raw.toLowerCase().replace(/\b\p{L}/gu, (char) => char.toUpperCase())
    : raw;
  return clip(titled, 80);
}

export function topicOf(text: string): string | null {
  const cleaned = fold(stripNumber(text)).replace(/^the\s+/, "");
  if (!cleaned || SKIPPED.has(cleaned)) {
    return null;
  }
  const words = cleaned.split(/\s+/);
  for (const topic of TOPICS) {
    for (const alias of topic.aliases) {
      if (cleaned === alias) {
        return topic.name;
      }
      if (words.length <= 4 && (cleaned.startsWith(alias + " ") || cleaned.endsWith(" " + alias))) {
        return topic.name;
      }
    }
  }
  return null;
}

function stripNumber(value: string): string {
  return value.replace(/^(?:chapter|capitulo|capítulo)\s+\d{1,2}[\s.\-:]*/i, "").replace(/^\d{1,2}(?:\.\d+)?[\s.\-:)]+/, "").trim();
}

function cleanTitle(text: string): string {
  return clip(stripNumber(text).replace(/\s+/g, " ").trim(), 120);
}

function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

function joinBody(lines: string[]): string {
  const parts: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (parts.length > 0 && !parts[parts.length - 1]?.endsWith("\n\n")) {
        parts.push("\n\n");
      }
      continue;
    }
    const bullet = /^([•\-–]|\d+[\.\)])\s+/.test(line);
    const previous = parts[parts.length - 1] ?? "";
    if (parts.length === 0 || previous.endsWith("\n\n")) {
      parts.push(line);
    } else if (bullet) {
      parts.push("\n" + line);
    } else {
      parts.push(" " + line);
    }
  }
  return parts.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function firstSentence(text: string): string {
  const match = text.match(/^[\s\S]{1,500}?[.!?](?:\s|$)/);
  return (match?.[0] ?? text.slice(0, 320)).trim();
}

function describe(intro: string): string {
  return clip(firstSentence(intro).replace(/\s+/g, " "), 240);
}

function clip(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max).trim();
}

function slugId(value: string, used: Set<string>): string {
  const base = fold(value).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "section";
  let id = base;
  let count = 2;
  while (used.has(id)) {
    id = (base + "-" + count).slice(0, 80);
    count += 1;
  }
  used.add(id);
  return id;
}

export function swatchesFromText(text: string): ImportedSwatch[] {
  const lines = text.split(/\n/);
  const found: ImportedSwatch[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const hexes = hexesIn(line);
    const hex = hexes[0];
    if (!hex || seen.has(hex) || found.length >= 24) {
      continue;
    }
    const name = nameForHex(lines, index, line);
    if (!name) {
      continue;
    }
    seen.add(hex);
    const specs = specsAfter(lines, index);
    const pantone = pantoneNear(specs);
    found.push({
      name: uniqueName(name, found),
      hex,
      rgb: rgbNear(specs) || rgbFromHex(hex),
      cmyk: cmykNear(specs),
      ...(pantone ? { pantone } : {}),
    });
  }
  return found;
}

function nameForHex(lines: string[], index: number, line: string): string {
  const parts = line.split(/#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})\b|\bhex\b/i);
  const before = parts[0] ?? "";
  const after = parts.slice(1).join(" ");
  const trailing = after
    .replace(/\b(hex|rgb|cmyk|pantone|pms|ral)\b/gi, " ")
    .replace(/[^A-Za-z]/g, " ")
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 1);
  if (trailing.length > 0) {
    return "";
  }
  const same = cleanName(before);
  if (same) {
    return same;
  }
  const previous = (lines[index - 1] ?? "").trim();
  if (previous && previous.length <= 40 && hexesIn(previous).length === 0) {
    return cleanName(previous);
  }
  return "";
}

function cleanName(text: string): string {
  const words = text
    .replace(/\b(hex|rgb|cmyk|pantone|pms|ral|color|colour|colores)\b/gi, " ")
    .replace(/[^A-Za-z0-9'& -]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0 || words.length > 4 || !/^[\p{Lu}]/u.test(words[0] ?? "")) {
    return "";
  }
  return words.join(" ").slice(0, 70);
}

function uniqueName(name: string, found: ImportedSwatch[]): string {
  const base = name.slice(0, 70);
  if (!found.some((item) => item.name.toLowerCase() === base.toLowerCase())) {
    return base;
  }
  let count = 2;
  while (found.some((item) => item.name.toLowerCase() === (base + " " + count).toLowerCase())) {
    count += 1;
  }
  return base + " " + count;
}

function specsAfter(lines: string[], index: number): string {
  const parts = [lines[index] ?? ""];
  for (let step = 1; step <= 4; step += 1) {
    const line = lines[index + step] ?? "";
    if (!line.trim() || hexesIn(line).length > 0) {
      break;
    }
    parts.push(line);
  }
  return parts.join("\n");
}

function hexesIn(line: string): string[] {
  const found: string[] = [];
  const pattern = /#([0-9A-Fa-f]{6})\b|#([0-9A-Fa-f]{3})\b|\bhex\s*[: ]\s*([0-9A-Fa-f]{6})\b/gi;
  for (const match of line.matchAll(pattern)) {
    const long = match[1] || match[3] || "";
    const short = match[2] || "";
    const hex = long ? long.toUpperCase() : short.split("").map((char) => char + char).join("").toUpperCase();
    if (/^[0-9A-F]{6}$/.test(hex)) {
      found.push(hex);
    }
  }
  return found;
}

function rgbNear(text: string): string {
  const match = /rgb\s*[: ]\s*(\d{1,3})\s*[,/ ]\s*(\d{1,3})\s*[,/ ]\s*(\d{1,3})/i.exec(text);
  if (!match) {
    return "";
  }
  return [match[1], match[2], match[3]].join(" ");
}

function cmykNear(text: string): string {
  const match = /cmyk\s*[: ]\s*(\d{1,3})\s*[,/ ]\s*(\d{1,3})\s*[,/ ]\s*(\d{1,3})\s*[,/ ]\s*(\d{1,3})/i.exec(text);
  if (!match) {
    return "";
  }
  return [match[1], match[2], match[3], match[4]].join(" ");
}

function pantoneNear(text: string): string {
  const match = /(?:pantone|pms)\s*([0-9]{2,4}\s*[A-Za-z]?)/i.exec(text);
  return match?.[1]?.replace(/\s+/g, " ").trim().slice(0, 40) ?? "";
}

function rgbFromHex(hex: string): string {
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  return red + " " + green + " " + blue;
}
