import { sectionParentId, type GuidelinePage } from "@tfhub/shared";

type GuidelineSection = GuidelinePage["sections"][number];

export type MoveSectionsResult =
  | { ok: true; source: GuidelinePage; destination: GuidelinePage; moved: GuidelineSection[] }
  | { ok: false; message: string };

export function movePageSections(
  source: GuidelinePage,
  destination: GuidelinePage,
  sectionIds: readonly string[],
  index: number,
  replacements?: readonly GuidelineSection[],
): MoveSectionsResult {
  const wanted = [...new Set(sectionIds.map((id) => id.trim()).filter(Boolean))];
  if (wanted.length === 0) {
    return { ok: false, message: "Choose a subcategory to move." };
  }
  const sourceById = new Map(source.sections.map((section) => [section.id, section]));
  const replacementById = new Map((replacements ?? []).map((section) => [section.id, section]));
  const moved: GuidelineSection[] = [];
  for (const id of wanted) {
    const section = replacementById.get(id) ?? sourceById.get(id);
    if (!section || section.id !== id) {
      return { ok: false, message: "Those subcategories are no longer on this page." };
    }
    moved.push(section);
  }
  if (destination.sections.some((section) => wanted.includes(section.id))) {
    return { ok: false, message: "This page already has that subcategory." };
  }
  if (destination.sections.length + moved.length > 30) {
    return { ok: false, message: "This page already has 30 subcategories." };
  }
  const nextDestination = destination.sections.slice();
  const at = Math.max(0, Math.min(index, nextDestination.length));
  nextDestination.splice(at, 0, ...moved);
  const sourceSections = withValidParents(source.sections.filter((section) => !wanted.includes(section.id)));
  const destinationSections = withValidParents(nextDestination);
  return {
    ok: true,
    source: {
      ...source,
      sections: sourceSections,
    },
    destination: {
      ...destination,
      sections: destinationSections,
    },
    moved: destinationSections.filter((section) => wanted.includes(section.id)),
  };
}

function withValidParents(sections: GuidelineSection[]): GuidelineSection[] {
  return sections.map((section) => {
    const parentId = sectionParentId(sections, section.id);
    if (parentId) {
      return section.parentId === parentId ? section : { ...section, parentId };
    }
    if (!section.parentId) {
      return section;
    }
    const copy = { ...section };
    delete copy.parentId;
    return copy;
  });
}
