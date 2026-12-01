export type QuestionAsk = {
  question: string;
  origin: "faq" | "typed";
  faqId: string | null;
  createdAt: number;
};

export type TypedQuestion = {
  question: string;
  count: number;
};

export type QuestionReportItem = {
  question: string;
  count: number;
  fromList: number;
  typed: number;
  typedQuestions: TypedQuestion[];
  lastAskedAt: number;
};

type PhraseStat = { count: number; last: number };

type Cluster = {
  faqId: string | null;
  live: boolean;
  label: string;
  phrases: Map<string, PhraseStat>;
  typedPhrases: Map<string, PhraseStat>;
  fromList: number;
  typed: number;
  lastAskedAt: number;
};

const STOP = new Set([
  "the", "and", "for", "are", "was", "were", "you", "your", "with", "from", "that", "this",
  "what", "whats", "which", "when", "where", "who", "how", "why", "can", "does", "did",
  "not", "but", "have", "has", "its", "into", "about", "please", "thanks", "thank",
  "just", "should", "would", "could", "our", "any", "all",
  "que", "cual", "cuales", "como", "para", "por", "con", "una", "uno", "del", "las", "los",
  "esta", "este", "eso", "son", "hay", "mas", "muy", "favor", "donde", "quien", "porque",
  "sobre", "entre", "cuando",
]);

const reportLimit = 5;

export function buildQuestionReport(
  asks: QuestionAsk[],
  faqs: { id: string; question: string }[],
): QuestionReportItem[] {
  const faqById = new Map(faqs.map((faq) => [faq.id, faq.question]));
  const clusters: Cluster[] = faqs.map((faq) => emptyCluster(faq.id, true, faq.question));
  const ordered = [...asks].sort((left, right) => left.createdAt - right.createdAt);

  for (const ask of ordered) {
    const cluster = clusterFor(clusters, ask);
    const phrase = ask.question.trim();
    const current = cluster.phrases.get(phrase) ?? { count: 0, last: 0 };
    cluster.phrases.set(phrase, { count: current.count + 1, last: ask.createdAt });
    if (ask.origin === "faq") {
      cluster.fromList += 1;
    } else {
      cluster.typed += 1;
      if (phrase.length > 0) {
        const typedCurrent = cluster.typedPhrases.get(phrase) ?? { count: 0, last: 0 };
        cluster.typedPhrases.set(phrase, { count: typedCurrent.count + 1, last: ask.createdAt });
      }
    }
    if (ask.createdAt >= cluster.lastAskedAt) {
      cluster.lastAskedAt = ask.createdAt;
    }
  }

  return clusters
    .filter((cluster) => cluster.fromList + cluster.typed > 0)
    .map((cluster) => ({
      question: cluster.live && cluster.faqId ? faqById.get(cluster.faqId) ?? topPhrase(cluster.phrases) : topPhrase(cluster.phrases),
      count: cluster.fromList + cluster.typed,
      fromList: cluster.fromList,
      typed: cluster.typed,
      typedQuestions: listedTypedQuestions(cluster.typedPhrases),
      lastAskedAt: cluster.lastAskedAt,
    }))
    .sort((left, right) => right.count - left.count || right.lastAskedAt - left.lastAskedAt || left.question.localeCompare(right.question))
    .slice(0, reportLimit);
}

function clusterFor(clusters: Cluster[], ask: QuestionAsk): Cluster {
  if (ask.faqId) {
    const existing = clusters.find((cluster) => cluster.faqId === ask.faqId);
    if (existing) {
      return existing;
    }
    const created = emptyCluster(ask.faqId, false, ask.question);
    clusters.push(created);
    return created;
  }
  const matched = bestMatch(clusters, ask.question);
  if (matched) {
    return matched;
  }
  const created = emptyCluster(null, false, ask.question);
  clusters.push(created);
  return created;
}

function bestMatch(clusters: Cluster[], question: string): Cluster | undefined {
  let best: { cluster: Cluster; score: number } | undefined;
  for (const cluster of clusters) {
    const score = matchScore(question, cluster);
    if (score <= 0) {
      continue;
    }
    if (!best || score > best.score || (score === best.score && cluster.live && !best.cluster.live)) {
      best = { cluster, score };
    }
  }
  return best?.cluster;
}

function matchScore(question: string, cluster: Cluster): number {
  let best = similarity(question, cluster.label);
  for (const phrase of cluster.phrases.keys()) {
    best = Math.max(best, similarity(question, phrase));
  }
  return best;
}

function similarity(left: string, right: string): number {
  const a = normalize(left);
  const b = normalize(right);
  if (!a || !b) {
    return 0;
  }
  if (a === b) {
    return 1;
  }
  const leftTokens = contentTokens(a);
  const rightTokens = contentTokens(b);
  if (leftTokens.length === 0 || rightTokens.length === 0) {
    return 0;
  }
  const shared = overlapCount(leftTokens, rightTokens);
  const union = leftTokens.length + rightTokens.length - shared;
  if (shared === 0 || union === 0) {
    return 0;
  }
  const score = shared / union;
  const enough = shared >= 2 || Math.min(leftTokens.length, rightTokens.length) === 1;
  return enough && score >= 0.5 ? score : 0;
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\bcolours\b/g, "colors")
    .replace(/\bcolour\b/g, "color")
    .replace(/\bgrey\b/g, "gray")
    .replace(/\s+/g, " ")
    .trim();
}

function contentTokens(normalized: string): string[] {
  return normalized.split(" ").filter((word) => word.length >= 3 && !STOP.has(word));
}

function overlapCount(left: string[], right: string[]): number {
  const used = new Set<number>();
  let count = 0;
  for (const word of left) {
    const index = right.findIndex((other, position) => !used.has(position) && sameWord(word, other));
    if (index >= 0) {
      used.add(index);
      count += 1;
    }
  }
  return count;
}

function sameWord(left: string, right: string): boolean {
  if (left === right || left + "s" === right || right + "s" === left) {
    return true;
  }
  return left.length >= 5 && right.length >= 5 && levenshtein(left, right) <= 1;
}

function levenshtein(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    let diagonal = previous[0] ?? 0;
    previous[0] = row;
    for (let column = 1; column <= right.length; column += 1) {
      const current = previous[column] ?? 0;
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      previous[column] = Math.min(current + 1, (previous[column - 1] ?? 0) + 1, diagonal + cost);
      diagonal = current;
    }
  }
  return previous[right.length] ?? 0;
}

function emptyCluster(faqId: string | null, live: boolean, label: string): Cluster {
  return {
    faqId,
    live,
    label,
    phrases: new Map(),
    typedPhrases: new Map(),
    fromList: 0,
    typed: 0,
    lastAskedAt: 0,
  };
}

function listedTypedQuestions(phrases: Map<string, PhraseStat>): TypedQuestion[] {
  return [...phrases.entries()]
    .sort((left, right) => right[1].last - left[1].last || right[1].count - left[1].count || left[0].localeCompare(right[0]))
    .map(([question, stats]) => ({ question, count: stats.count }));
}

function topPhrase(phrases: Map<string, PhraseStat>): string {
  let best = "";
  let bestCount = -1;
  let bestLast = Number.POSITIVE_INFINITY;
  for (const [phrase, stats] of phrases) {
    if (stats.count > bestCount || (stats.count === bestCount && stats.last < bestLast)) {
      best = phrase;
      bestCount = stats.count;
      bestLast = stats.last;
    }
  }
  return best;
}
