export type SectionSelection = {
  categoryId: string;
  ids: string[];
  anchorId: string;
};

export function selectSections(
  current: SectionSelection,
  categoryId: string,
  sectionId: string,
  orderedIds: readonly string[],
  extend: boolean,
): SectionSelection {
  if (!orderedIds.includes(sectionId)) {
    return current;
  }
  const sameFolder = current.categoryId === categoryId;
  const anchor = sameFolder ? current.anchorId : "";
  if (extend && anchor && orderedIds.includes(anchor)) {
    const start = orderedIds.indexOf(anchor);
    const end = orderedIds.indexOf(sectionId);
    const [from, to] = start < end ? [start, end] : [end, start];
    return {
      categoryId,
      ids: orderedIds.slice(from, to + 1),
      anchorId: anchor,
    };
  }
  if (sameFolder && current.ids.includes(sectionId)) {
    const ids = orderedIds.filter((id) => current.ids.includes(id) && id !== sectionId);
    return {
      categoryId: ids.length > 0 ? categoryId : "",
      ids,
      anchorId: sectionId,
    };
  }
  const ids = orderedIds.filter((id) => (sameFolder && current.ids.includes(id)) || id === sectionId);
  return { categoryId, ids, anchorId: sectionId };
}

export function moveSectionBlock(
  order: readonly string[],
  movingIds: readonly string[],
  targetId: string,
  position: "before" | "after",
): string[] | null {
  const moving = order.filter((id) => movingIds.includes(id));
  if (moving.length === 0 || moving.includes(targetId) || !order.includes(targetId)) {
    return null;
  }
  const rest = order.filter((id) => !moving.includes(id));
  let index = rest.indexOf(targetId);
  if (index < 0) {
    return null;
  }
  if (position === "after") {
    index += 1;
  }
  const next = rest.slice();
  next.splice(index, 0, ...moving);
  return next.length === order.length ? next : null;
}

export function sectionInsertIndex(
  order: readonly string[],
  movingIds: readonly string[],
  targetId: string,
  position: "before" | "after",
): number | null {
  const moving = movingIds.filter((id) => id && id !== targetId);
  if (moving.length === 0 || moving.includes(targetId) || !order.includes(targetId)) {
    return null;
  }
  const rest = order.filter((id) => !moving.includes(id));
  let index = rest.indexOf(targetId);
  if (index < 0) {
    return null;
  }
  if (position === "after") {
    index += 1;
  }
  return index;
}
