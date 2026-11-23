import type { AssistantCompletion } from "./model.ts";

const STOP = new Set([
  "a", "an", "the", "of", "and", "or", "to", "in", "on", "for", "is", "are", "was", "were",
  "what", "how", "do", "does", "can", "i", "we", "with", "about", "please", "me", "tell",
  "from", "this", "that", "it", "be", "as", "at", "by", "if", "my", "your", "you", "our",
  "que", "para", "como", "sobre", "usar", "deberia", "cual", "donde", "con", "una", "uno",
  "los", "las", "del", "por", "el", "la", "un", "al", "se", "su", "sus",
]);

const SYNONYM = new Map<string, string>();
for (const group of [
  ["color", "colors", "colour", "colours", "colores", "paleta", "palette"],
  ["brand", "marca", "branding"],
  ["logo", "logos", "logotipo", "logotipos", "logotype", "symbol", "simbolo"],
  ["type", "typeface", "typefaces", "typography", "tipografia", "font", "fonts", "fuente", "fuentes"],
  ["voice", "tono", "voz"],
  ["green", "greens", "verde", "verdes"],
  ["background", "backgrounds", "fondo", "fondos"],
  ["partner", "partners", "partnership", "socio", "socios"],
  ["size", "sizes", "sizing", "tamano", "medida", "medidas"],
  ["illustration", "illustrations", "ilustracion", "ilustraciones"],
]) {
  const canonical = group[0] ?? "";
  for (const word of group) {
    SYNONYM.set(word, canonical);
  }
}

export type KnowledgeChunk = {
  label: string;
  text: string;
  categoryId: string | null;
  sectionId: string | null;
};

export type LibraryCandidate = {
  id: string;
  name: string;
  categoryId: string;
  sectionId: string | null;
  assetId: string | null;
  contentType: string;
  createdAt?: string;
};

export type CitedSource = {
  label: string;
  text: string;
  href: string | null;
};

export type CitedAsset = {
  id: string;
  name: string;
  href: string;
  image: string | null;
  createdAt?: string;
};

export type AssistantAnswer = {
  answer: string;
  sources: CitedSource[];
  assets: CitedAsset[];
};

const FOUND = [
  "Here's what the guidelines say.",
  "Found it. This is the bit that covers it.",
  "Good question. Here's how it's written.",
  "This is straight from the guidelines.",
];

const FOUND_MANY = [
  "This comes up in a couple of places. Both are below, as written.",
  "I found a couple of bits on this. Here they are, word for word.",
];

type RankedChunk = { chunk: KnowledgeChunk; score: number };

type AssistantDraft = {
  answer: AssistantAnswer;
  confident: boolean;
  excerpts: { label: string; text: string }[];
  query: string[];
};

export function answerFrom(chunks: KnowledgeChunk[], library: LibraryCandidate[], message: string): AssistantAnswer {
  return draftAnswer(chunks, library, message).answer;
}

export async function resolveAssistant(
  chunks: KnowledgeChunk[],
  library: LibraryCandidate[],
  message: string,
  complete?: AssistantCompletion,
): Promise<AssistantAnswer> {
  const draft = draftAnswer(chunks, library, message);
  if (draft.confident || !complete || draft.excerpts.length === 0) {
    return draft.answer;
  }
  let completed: Awaited<ReturnType<AssistantCompletion>> = null;
  try {
    completed = await complete({ message, excerpts: draft.excerpts });
  } catch {
    completed = null;
  }
  const written = completed?.answer.trim() ?? "";
  if (!written) {
    return draft.answer;
  }
  if (!completed?.covered) {
    return { answer: written.slice(0, 1200), sources: [], assets: [] };
  }
  return cite(chunks, library, draft.query, written.slice(0, 1200), completed.labels);
}

function draftAnswer(chunks: KnowledgeChunk[], library: LibraryCandidate[], message: string): AssistantDraft {
  const query = tokens(message);
  const ranked = chunks
    .map((chunk) => ({ chunk, score: scoreChunk(query, chunk) }))
    .sort((left, right) => right.score - left.score || left.chunk.label.localeCompare(right.chunk.label));
  const excerpts = excerptsFrom(ranked);
  const empty = (answer: string, confident: boolean): AssistantDraft => ({
    answer: { answer, sources: [], assets: [] },
    confident,
    excerpts,
    query,
  });
  if (query.length === 0) {
    return empty("Tell me what you're after, like the logo, colours or type, and I'll look it up.", true);
  }
  const best = ranked[0];
  const minimum = query.length >= 3 ? 2 : 1;
  if (!best || best.score < minimum) {
    return empty("I had a look, and that isn't written in the pages or files I can use. Try the logo, colours or type, or ask it the way it might appear on the page.", false);
  }
  const chosen = ranked.filter((item) => item.score >= Math.max(minimum, best.score - 1)).slice(0, 2);
  const sources = sourcesFrom(chosen.map((item) => item.chunk));
  const assets = pickAssets(chosen.map((item) => item.chunk), library, query);
  return {
    answer: {
      answer: spokenAnswer(message, sources.length, assets.length),
      sources,
      assets,
    },
    confident: best.score >= (query.length <= 2 ? 1 : 3),
    excerpts,
    query,
  };
}

function cite(
  chunks: KnowledgeChunk[],
  library: LibraryCandidate[],
  query: string[],
  answer: string,
  labels: string[],
): AssistantAnswer {
  const wanted = new Set(labels.map((label) => label.trim().toLowerCase()));
  const chosen: KnowledgeChunk[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    const key = chunk.label.trim().toLowerCase();
    if (!wanted.has(key) || seen.has(key)) {
      continue;
    }
    seen.add(key);
    chosen.push(chunk);
    if (chosen.length >= 2) {
      break;
    }
  }
  const sources = sourcesFrom(chosen);
  const assets = pickAssets(chosen, library, query);
  if (sources.length === 0) {
    return { answer, sources: [], assets: [] };
  }
  return {
    answer: assets.length > 0 && !/related files/i.test(answer) ? answer + " The related files are just underneath." : answer,
    sources,
    assets,
  };
}

function sourcesFrom(chunks: KnowledgeChunk[]): CitedSource[] {
  return chunks.map((chunk) => ({
    label: chunk.label,
    text: clip(chunk.text),
    href: pageHref(chunk.categoryId, chunk.sectionId),
  }));
}

function excerptsFrom(ranked: RankedChunk[]): { label: string; text: string }[] {
  const excerpts: { label: string; text: string }[] = [];
  const seen = new Set<string>();
  let used = 0;
  for (const item of ranked) {
    const key = item.chunk.label + "\n" + item.chunk.text.slice(0, 80);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const text = clip(item.chunk.text);
    if (excerpts.length >= 20 || used + text.length > 20_000) {
      break;
    }
    used += text.length;
    excerpts.push({ label: item.chunk.label, text });
  }
  return excerpts;
}

function spokenAnswer(message: string, sourceCount: number, assetCount: number): string {
  const line = sourceCount > 1 ? pick(FOUND_MANY, message) : pick(FOUND, message);
  if (assetCount === 0) {
    return line;
  }
  return line + " The related files are just underneath.";
}

function pick(lines: readonly string[], seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash + seed.charCodeAt(index) * (index + 1)) % 997;
  }
  return lines[hash % lines.length] ?? lines[0] ?? "";
}

function pickAssets(chunks: KnowledgeChunk[], library: LibraryCandidate[], query: string[]): CitedAsset[] {
  const sections = new Set(chunks.flatMap((chunk) => (chunk.sectionId ? [chunk.categoryId + ":" + chunk.sectionId] : [])));
  const categories = new Set(chunks.flatMap((chunk) => (chunk.categoryId ? [chunk.categoryId] : [])));
  const ranked = library
    .map((item) => {
      const attached = item.sectionId !== null && sections.has(item.categoryId + ":" + item.sectionId);
      const inFolder = categories.has(item.categoryId);
      if (!attached && !inFolder) {
        return null;
      }
      const name = new Set(tokens(item.name));
      const hits = query.filter((word) => name.has(word)).length;
      if (!attached && hits === 0) {
        return null;
      }
      return { item, score: hits * 3 + (attached ? 4 : 0) };
    })
    .filter((item): item is { item: LibraryCandidate; score: number } => item !== null)
    .sort((left, right) => right.score - left.score || left.item.name.localeCompare(right.item.name));
  const seen = new Set<string>();
  const assets: CitedAsset[] = [];
  for (const row of ranked) {
    if (seen.has(row.item.id) || assets.length >= 6) {
      continue;
    }
    seen.add(row.item.id);
    const href = pageHref(row.item.categoryId, row.item.sectionId);
    assets.push({
      id: row.item.id,
      name: row.item.name,
      href: row.item.assetId && href ? href + "#asset-" + row.item.assetId : href ?? "/library/" + row.item.categoryId,
      image: imageUrl(row.item),
      createdAt: row.item.createdAt,
    });
  }
  return assets;
}

function pageHref(categoryId: string | null, sectionId: string | null): string | null {
  if (!categoryId) {
    return null;
  }
  return sectionId ? "/library/" + categoryId + "?section=" + sectionId : "/library/" + categoryId;
}

function imageUrl(item: LibraryCandidate): string | null {
  if (!item.contentType.startsWith("image/")) {
    return null;
  }
  if (item.assetId) {
    return "/api/library/assets/" + item.assetId + "/file?inline=1";
  }
  if (item.sectionId && item.id.startsWith("file:")) {
    return "/api/library/categories/" + item.categoryId + "/page/files/" + item.id.slice(5) + "?inline=1";
  }
  return null;
}

function scoreChunk(query: string[], chunk: KnowledgeChunk): number {
  const text = new Set(tokens(chunk.text));
  const label = new Set(tokens(chunk.label));
  let score = 0;
  for (const word of query) {
    if (text.has(word)) {
      score += 1;
    }
    if (label.has(word)) {
      score += 2;
    }
  }
  return score;
}

function tokens(value: string): string[] {
  const seen = new Set<string>();
  const words: string[] = [];
  const folded = value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  for (const raw of folded.split(/[^a-z0-9]+/)) {
    if (raw.length < 3 || STOP.has(raw)) {
      continue;
    }
    const word = SYNONYM.get(raw) ?? raw;
    if (seen.has(word)) {
      continue;
    }
    seen.add(word);
    words.push(word);
  }
  return words;
}

function clip(value: string): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= 700) {
    return clean;
  }
  const slice = clean.slice(0, 700);
  const end = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "));
  return (end > 240 ? slice.slice(0, end + 1) : slice).trim() + "…";
}
