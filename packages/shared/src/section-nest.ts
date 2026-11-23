export type Nestable = {
  id: string;
  parentId?: string;
};

export function sectionParentId(sections: readonly Nestable[], id: string): string {
  const byId = new Map(sections.map((section) => [section.id, section]));
  const section = byId.get(id);
  const parentId = section?.parentId?.trim() ?? "";
  if (!parentId || parentId === id || !byId.has(parentId)) {
    return "";
  }
  const parent = byId.get(parentId);
  if (!parent) {
    return "";
  }
  const grand = parent.parentId?.trim() ?? "";
  if (grand && grand !== parent.id && byId.has(grand)) {
    return "";
  }
  return parentId;
}

export function sectionRows<T extends Nestable>(sections: readonly T[]): { section: T; depth: 0 | 1 }[] {
  const rows: { section: T; depth: 0 | 1 }[] = [];
  for (const section of sections) {
    if (sectionParentId(sections, section.id)) {
      continue;
    }
    rows.push({ section, depth: 0 });
    for (const child of sections) {
      if (sectionParentId(sections, child.id) === section.id) {
        rows.push({ section: child, depth: 1 });
      }
    }
  }
  return rows;
}

export function placeSectionDrop<T extends Nestable>(
  sections: readonly T[],
  movingIds: readonly string[],
  targetId: string,
  position: "before" | "after" | "inside",
): T[] | null {
  if (!sections.some((section) => section.id === targetId)) {
    return null;
  }
  const moving = new Set(movingIds);
  const roots = sections.filter((section) => moving.has(section.id) && !moving.has(sectionParentId(sections, section.id)));
  if (roots.length === 0 || roots.some((section) => section.id === targetId)) {
    return null;
  }
  const targetParent = sectionParentId(sections, targetId);
  if (roots.some((section) => section.id === targetParent)) {
    return null;
  }
  const nesting = position === "inside" || targetParent !== "";
  if (nesting && roots.some((section) => sections.some((child) => sectionParentId(sections, child.id) === section.id))) {
    return null;
  }

  const copies = sections.map((section) => ({ ...section })) as T[];
  const byId = new Map(copies.map((section) => [section.id, section]));
  const taken = new Set<string>();
  const groups: T[][] = [];
  for (const root of roots) {
    const copy = byId.get(root.id);
    if (!copy) {
      return null;
    }
    const group = [copy];
    taken.add(root.id);
    for (const child of copies) {
      if (sectionParentId(sections, child.id) === root.id) {
        group.push(child);
        taken.add(child.id);
      }
    }
    groups.push(group);
  }

  const newParent = position === "inside" ? targetParent || targetId : targetParent;
  for (const group of groups) {
    const root = group[0];
    if (!root) {
      continue;
    }
    if (newParent) {
      root.parentId = newParent;
    } else {
      delete root.parentId;
    }
  }

  const rest = copies.filter((section) => !taken.has(section.id));
  let index: number;
  if (position === "inside" && !targetParent) {
    const targetIndex = rest.findIndex((section) => section.id === targetId);
    if (targetIndex < 0) {
      return null;
    }
    let end = targetIndex + 1;
    while (end < rest.length && sectionParentId(rest, rest[end]?.id ?? "") === targetId) {
      end += 1;
    }
    index = end;
  } else {
    const targetIndex = rest.findIndex((section) => section.id === targetId);
    if (targetIndex < 0) {
      return null;
    }
    index = position === "before" ? targetIndex : targetIndex + 1;
  }
  rest.splice(index, 0, ...groups.flat());
  return rest;
}

export function releaseSection<T extends Nestable>(sections: readonly T[], id: string): T[] | null {
  const parentId = sectionParentId(sections, id);
  if (!parentId) {
    return null;
  }
  const tops = sections.filter((section) => sectionParentId(sections, section.id) === "");
  const parentPos = tops.findIndex((section) => section.id === parentId);
  const nextTop = tops[parentPos + 1];
  if (nextTop) {
    return placeSectionDrop(sections, [id], nextTop.id, "before");
  }
  const copies = sections.map((section) => ({ ...section })) as T[];
  const section = copies.find((item) => item.id === id);
  if (!section) {
    return null;
  }
  delete section.parentId;
  const rest = copies.filter((item) => item.id !== id);
  rest.push(section);
  return rest;
}

export function reorderWithinLevel<T extends Nestable>(
  sections: readonly T[],
  fromId: string,
  targetId: string,
): T[] | null {
  if (!fromId || fromId === targetId) {
    return null;
  }
  if (sectionParentId(sections, fromId) !== sectionParentId(sections, targetId)) {
    return null;
  }
  return placeSectionDrop(sections, [fromId], targetId, "before");
}

export function sectionArrangementKey(sections: readonly Nestable[]): string {
  return sections.map((section) => {
    const parentId = sectionParentId(sections, section.id);
    return section.id + (parentId ? ">" + parentId : "");
  }).join("\n");
}

export function sectionsInArrangement<T extends Nestable>(
  sections: readonly T[],
  arranged: readonly Nestable[],
): T[] | null {
  if (sections.length !== arranged.length || sections.length === 0) {
    return null;
  }
  const seen = new Set<string>();
  for (const section of arranged) {
    if (seen.has(section.id)) {
      return null;
    }
    seen.add(section.id);
  }
  if (sections.some((section) => !seen.has(section.id))) {
    return null;
  }
  const byId = new Map(sections.map((section) => [section.id, { ...section }]));
  return arranged.flatMap((link) => {
    const section = byId.get(link.id);
    if (!section) {
      return [];
    }
    const parentId = sectionParentId(arranged, link.id);
    if (parentId) {
      section.parentId = parentId;
    } else {
      delete section.parentId;
    }
    return [section];
  });
}
