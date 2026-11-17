const STOP = new Set([
  "a", "an", "the", "of", "and", "or", "to", "in", "on", "for", "is", "are", "was", "were",
  "what", "how", "do", "does", "can", "i", "we", "with", "about", "please", "me", "tell",
  "from", "this", "that", "it", "be", "as", "at", "by", "if", "my", "your", "you", "our",
  "que", "para", "como", "sobre", "usar", "deberia", "cual", "donde", "con", "una", "uno",
  "los", "las", "del", "por", "el", "la", "un", "al", "se", "su", "sus",
]);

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

export function answerFrom(chunks: KnowledgeChunk[], library: LibraryCandidate[], message: string): AssistantAnswer {
  const query = tokens(message);
  const empty = (answer: string): AssistantAnswer => ({ answer, sources: [], assets: [] });
  if (query.length === 0) {
    return empty("Tell me what you're after, like the logo, colours or type, and I'll look it up.");
  }
  const ranked = chunks
    .map((chunk) => ({ chunk, score: scoreChunk(query, chunk) }))
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score);
  const best = ranked[0];
  const minimum = query.length >= 3 ? 2 : 1;
  if (!best || best.score < minimum) {
    return empty("I had a look, and that isn't written in the pages or files I can use. Try the logo, colours or type, or ask it the way it might appear on the page.");
  }
  const chosen = ranked.filter((item) => item.score >= Math.max(minimum, best.score - 1)).slice(0, 2);
  const sources = chosen.map((item) => ({
    label: item.chunk.label,
    text: clip(item.chunk.text),
    href: pageHref(item.chunk.categoryId, item.chunk.sectionId),
  }));
  const assets = pickAssets(chosen.map((item) => item.chunk), library, query);
  return {
    answer: spokenAnswer(message, sources.length, assets.length),
    sources,
    assets,
  };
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
  for (const raw of value.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 3 || STOP.has(raw) || seen.has(raw)) {
      continue;
    }
    seen.add(raw);
    words.push(raw);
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
