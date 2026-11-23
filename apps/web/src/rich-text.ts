const ALLOWED = new Set(["P", "BR", "STRONG", "B", "EM", "I", "U", "S", "STRIKE", "DEL", "UL", "OL", "LI", "A", "H2", "H3", "BLOCKQUOTE", "DIV"]);

export function isRichHtml(value: string): boolean {
  return /<\/?[a-z][^>]*>/i.test(value);
}

export function renderRichText(value: string): string {
  const source = value.replace(/\r\n/g, "\n").trim();
  if (!source) {
    return "";
  }
  return sanitizeRichText(isRichHtml(source) ? source : plainToHtml(source));
}

const dontMark = /^(?:[\u274C\u2715\u2716\u2717\u2718\u00D7]\uFE0F?\s*)+/u;
const apostrophe = "['\u2019\u2018\u00B4\u0060\u02BC\u2032\uFF07]";
const ruleBody = `do(?:\\s+not|n${apostrophe}?t)?`;
const rulePrefix = new RegExp(`^${ruleBody}\\b`, "i");
const ruleInMarkup = new RegExp(
  `(?:^|>|<br\\s*/?>)\\s*(?:[\\u274C\\u2715\\u2716\\u2717\\u2718\\u00D7]\\uFE0F?\\s*)*${ruleBody}\\b`,
  "i",
);

export function hasGuidanceRule(html: string): boolean {
  if (!html) {
    return false;
  }
  const decoded = html.replace(/&(?:apos|rsquo|lsquo|#0*39|#0*8217|#x0*2019);/gi, "'");
  return ruleInMarkup.test(decoded);
}

export function guidanceLabel(value: string): string | null {
  const cleaned = value.replace(/\u00a0/g, " ").trim().replace(dontMark, "").trim();
  if (!rulePrefix.test(cleaned) || !oneStatement(cleaned)) {
    return null;
  }
  return cleaned;
}

export function presentDonts(html: string): string {
  if (!hasGuidanceRule(html)) {
    return html;
  }
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = doc.body.firstElementChild;
  if (!root) {
    return html;
  }
  const next: Node[] = [];
  let list: HTMLUListElement | null = null;
  const close = () => {
    list = null;
  };
  const add = (label: string) => {
    if (!list) {
      list = doc.createElement("ul");
      list.className = "donts";
      next.push(list);
    }
    const item = doc.createElement("li");
    item.textContent = label;
    list.append(item);
  };
  const take = (text: string, htmlLine: string | null) => {
    const label = guidanceLabel(text);
    if (label) {
      add(label);
      return;
    }
    close();
    if (!text.trim()) {
      return;
    }
    const paragraph = doc.createElement("p");
    paragraph.innerHTML = htmlLine ?? escapeHtml(text);
    next.push(paragraph);
  };

  for (const child of [...root.childNodes]) {
    if (child.nodeType === Node.TEXT_NODE) {
      take(child.textContent ?? "", null);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) {
      continue;
    }
    const element = child as HTMLElement;
    if (element.tagName === "UL" || element.tagName === "OL") {
      for (const item of [...element.children]) {
        take(item.textContent ?? "", null);
      }
      continue;
    }
    const lines = element.innerHTML.split(/<br\s*\/?>/i);
    if (lines.length === 1) {
      take(element.textContent ?? "", element.innerHTML);
      continue;
    }
    for (const line of lines) {
      take(textOf(line), line);
    }
  }
  root.replaceChildren(...next);
  return root.innerHTML.trim();
}

function oneStatement(value: string): boolean {
  return value.split(/(?<=[.!?])\s+(?=[A-Z\u201C"])/).length === 1;
}

export function sanitizeRichText(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = doc.body.firstElementChild;
  if (!root) {
    return "";
  }
  clean(root);
  if (!(root.textContent ?? "").replace(/\u00a0/g, " ").trim()) {
    return "";
  }
  return root.innerHTML.trim();
}

export function omitRichBlocks(value: string, drop: (line: string) => boolean): string {
  const html = renderRichText(value);
  if (!html) {
    return "";
  }
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = doc.body.firstElementChild;
  if (!root) {
    return "";
  }
  for (const child of [...root.children]) {
    filterBlock(child, drop);
  }
  return sanitizeRichText(root.innerHTML);
}

export function safeHref(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("\\")) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return url.href;
    }
    if (url.protocol === "mailto:" && url.pathname.includes("@")) {
      return url.href;
    }
  } catch {
    return null;
  }
  return null;
}

function plainToHtml(value: string): string {
  return value.split(/\n{2,}/).map((part) => {
    const lines = part.split("\n").map(escapeHtml).join("<br>");
    return `<p>${lines || "<br>"}</p>`;
  }).join("");
}

function filterBlock(node: Element, drop: (line: string) => boolean): void {
  if (node.tagName === "UL" || node.tagName === "OL") {
    for (const item of [...node.children]) {
      if (drop(item.textContent ?? "")) {
        item.remove();
      }
    }
    if (node.children.length === 0) {
      node.remove();
    }
    return;
  }
  const lines = node.innerHTML.split(/<br\s*\/?>/i);
  const kept = lines.filter((part) => !drop(textOf(part)));
  if (kept.length === 0) {
    node.remove();
    return;
  }
  if (kept.length !== lines.length) {
    node.innerHTML = kept.join("<br>");
  }
}

function textOf(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return doc.body.textContent ?? "";
}

function clean(node: Node): void {
  for (const child of [...node.childNodes]) {
    if (child.nodeType === Node.TEXT_NODE) {
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) {
      child.remove();
      continue;
    }
    const element = child as HTMLElement;
    if (!ALLOWED.has(element.tagName)) {
      const moved: Node[] = [];
      while (element.firstChild) {
        const next = element.firstChild;
        element.parentNode?.insertBefore(next, element);
        moved.push(next);
      }
      element.remove();
      for (const item of moved) {
        clean(item);
      }
      continue;
    }
    const href = element.tagName === "A" ? safeHref(element.getAttribute("href") ?? "") : null;
    const align = alignOf(element.getAttribute("style") ?? "");
    for (const attribute of [...element.attributes]) {
      element.removeAttribute(attribute.name);
    }
    if (element.tagName === "A") {
      if (!href) {
        unwrap(element);
        continue;
      }
      element.setAttribute("href", href);
      element.setAttribute("rel", "noopener noreferrer");
      if (!href.startsWith("mailto:") && !href.startsWith("/")) {
        element.setAttribute("target", "_blank");
      }
    }
    if (align) {
      element.setAttribute("style", align);
    }
    clean(element);
  }
}

function unwrap(element: HTMLElement): void {
  const moved: Node[] = [];
  while (element.firstChild) {
    const next = element.firstChild;
    element.parentNode?.insertBefore(next, element);
    moved.push(next);
  }
  element.remove();
  for (const item of moved) {
    clean(item);
  }
}

function alignOf(value: string): string | null {
  const match = value.match(/text-align\s*:\s*(left|center|right|justify)/i);
  return match ? `text-align: ${match[1].toLowerCase()}` : null;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
