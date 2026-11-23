import { guidelinePageSchema } from "@tfhub/shared";
import { defineStore } from "pinia";
import { ref } from "vue";
import { api } from "../api";
import { duplicateSectionContent, renameSectionTitle, type SectionCopy } from "../section-copy";

export type PageSectionLink = { id: string; title: string; assetIds?: string[]; parentId?: string };

export type LibraryCategory = {
  id: string;
  parentId: string | null;
  name: string;
  description: string;
  icon: string;
  sortOrder: number;
  visibility: "visible" | "hidden";
  cover?: "" | "image" | "svg" | "palette";
  coverAssetId?: string;
};

function message(caught: unknown, fallback: string): string {
  return caught instanceof Error ? caught.message : fallback;
}

function applyMove(list: LibraryCategory[], id: string, parentId: string | null, index: number): LibraryCategory[] {
  const next = list.map((category) => ({ ...category }));
  const moving = next.find((category) => category.id === id);
  if (!moving) {
    return next;
  }
  const previousParent = moving.parentId;
  moving.parentId = parentId;

  const order = (groupParent: string | null, includeMoving: boolean): void => {
    const siblings = next.filter((category) => category.parentId === groupParent && category.id !== id);
    if (includeMoving) {
      const clamped = Math.max(0, Math.min(index, siblings.length));
      siblings.splice(clamped, 0, moving);
    }
    for (const [sortOrder, category] of siblings.entries()) {
      category.sortOrder = sortOrder;
    }
  };

  order(parentId, true);
  if (previousParent !== parentId) {
    order(previousParent, false);
  }
  return next;
}

export const useCategoriesStore = defineStore("categories", () => {
  const categories = ref<LibraryCategory[]>([]);
  const outlines = ref<Record<string, PageSectionLink[]>>({});
  const pageRevision = ref(0);
  const removedSection = ref<{ categoryId: string; sectionIds: string[]; ticket: number } | null>(null);
  let removalTicket = 0;
  let pageBridge: {
    categoryId: string;
    duplicateSections: (sectionIds: string[]) => Promise<"done" | "missing" | "failed">;
    exportSections: (sectionIds: string[]) => Promise<unknown[] | "missing" | "failed">;
    receiveSections: (sections: unknown[], index: number) => Promise<"done" | "failed">;
    renameSection: (sectionId: string, title: string) => Promise<"done" | "missing" | "failed">;
    arrangeSections: (sections: { id: string; parentId?: string }[]) => Promise<"done" | "missing" | "failed">;
  } | null = null;
  let outlineRevision = 0;
  let movingSections = false;
  const error = ref("");
  let revision = 0;
  let request: Promise<boolean> | null = null;

  async function refresh(): Promise<boolean> {
    const ticket = ++revision;
    try {
      const rows = await api<LibraryCategory[]>("/api/admin/categories");
      if (ticket !== revision) {
        return true;
      }
      categories.value = rows;
      error.value = "";
      return true;
    } catch (caught) {
      if (ticket !== revision) {
        return false;
      }
      error.value = message(caught, "The folders could not be loaded.");
      return false;
    }
  }

  function writeOutlines(next: Record<string, PageSectionLink[]>): void {
    outlineRevision += 1;
    outlines.value = next;
  }

  async function loadOutlines(): Promise<void> {
    const revision = outlineRevision;
    try {
      const rows = await api<{ categoryId: string; sections: PageSectionLink[] }[]>("/api/admin/category-outlines");
      if (revision !== outlineRevision) {
        return;
      }
      const next: Record<string, PageSectionLink[]> = {};
      for (const row of rows) {
        next[row.categoryId] = row.sections;
      }
      outlines.value = next;
    } catch (caught) {
      error.value = message(caught, "The page sections could not be loaded.");
    }
  }

  function load(): Promise<boolean> {
    if (!request) {
      request = refresh().finally(() => {
        request = null;
      });
    }
    return request;
  }

  async function create(input: { name: string; description?: string; parentId?: string | null }): Promise<boolean> {
    error.value = "";
    try {
      await api("/api/admin/categories", {
        method: "POST",
        body: JSON.stringify({
          name: input.name,
          description: input.description ?? "",
          parentId: input.parentId ?? null,
          visibility: "visible",
        }),
      });
    } catch (caught) {
      error.value = message(caught, "Could not create the folder.");
      return false;
    }
    return refresh();
  }

  async function rename(id: string, name: string): Promise<boolean> {
    const current = categories.value.find((category) => category.id === id);
    if (!current) {
      return false;
    }
    const previous = current.name;
    current.name = name;
    error.value = "";
    try {
      await api("/api/admin/categories/" + id, {
        method: "PATCH",
        body: JSON.stringify({
          name,
          description: current.description,
          icon: current.icon,
          visibility: current.visibility,
        }),
      });
    } catch (caught) {
      current.name = previous;
      error.value = message(caught, "Could not rename the folder.");
      return false;
    }
    return refresh();
  }

  async function setVisibility(category: LibraryCategory, visibility: "visible" | "hidden"): Promise<boolean> {
    error.value = "";
    try {
      await api("/api/admin/categories/" + category.id, {
        method: "PATCH",
        body: JSON.stringify({
          name: category.name,
          description: category.description,
          icon: category.icon,
          visibility,
        }),
      });
    } catch (caught) {
      error.value = message(caught, "Could not update the folder.");
      return false;
    }
    return refresh();
  }

  async function reorder(parentId: string | null, orderedIds: string[]): Promise<boolean> {
    const snapshot = categories.value.map((category) => ({ ...category }));
    error.value = "";
    categories.value = snapshot.map((category) => {
      if (category.parentId !== parentId) {
        return category;
      }
      const index = orderedIds.indexOf(category.id);
      return index === -1 ? category : { ...category, sortOrder: index };
    });
    try {
      await api("/api/admin/categories/reorder", {
        method: "POST",
        body: JSON.stringify({ parentId, orderedIds }),
      });
    } catch (caught) {
      categories.value = snapshot;
      error.value = message(caught, "Could not reorder the folders.");
      return false;
    }
    return refresh();
  }

  async function move(id: string, parentId: string | null, index: number): Promise<boolean> {
    const current = categories.value.find((category) => category.id === id);
    if (!current) {
      return false;
    }
    const others = categories.value.filter((category) => category.parentId === parentId && category.id !== id);
    const clamped = Math.max(0, Math.min(index, others.length));
    if (current.parentId === parentId) {
      const siblings = categories.value
        .filter((category) => category.parentId === parentId)
        .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
      if (siblings.findIndex((category) => category.id === id) === clamped) {
        return true;
      }
    }
    const snapshot = categories.value.map((category) => ({ ...category }));
    categories.value = applyMove(snapshot, id, parentId, clamped);
    error.value = "";
    try {
      await api("/api/admin/categories/" + id + "/move", {
        method: "POST",
        body: JSON.stringify({ parentId, index: clamped }),
      });
    } catch (caught) {
      categories.value = snapshot;
      error.value = message(caught, "Could not move the folder.");
      return false;
    }
    return refresh();
  }

  function setOutline(categoryId: string, sections: PageSectionLink[]): void {
    writeOutlines({ ...outlines.value, [categoryId]: sections });
  }

  async function removeSections(categoryId: string, sectionIds: string[]): Promise<boolean> {
    const ids = new Set(sectionIds);
    const current = outlines.value[categoryId] ?? [];
    if (ids.size === 0 || !current.some((section) => ids.has(section.id))) {
      return false;
    }
    error.value = "";
    try {
      const page = await api<{ document: { sections: { id: string; parentId?: string }[] } | null }>("/api/admin/categories/" + categoryId + "/page");
      const saved = page.document?.sections ?? [];
      if (page.document && saved.some((section) => ids.has(section.id))) {
        await api("/api/admin/categories/" + categoryId + "/page", {
          method: "PUT",
          body: JSON.stringify({
            ...page.document,
            sections: saved
              .filter((section) => !ids.has(section.id))
              .map((section) => {
                if (!section.parentId || !ids.has(section.parentId)) {
                  return section;
                }
                const copy = { ...section };
                delete copy.parentId;
                return copy;
              }),
          }),
        });
      }
      outlines.value = {
        ...outlines.value,
        [categoryId]: current
          .filter((section) => !ids.has(section.id))
          .map((section) => withoutParent(section, !(section.parentId && ids.has(section.parentId)))),
      };
      removedSection.value = { categoryId, sectionIds: [...ids], ticket: ++removalTicket };
      return true;
    } catch (caught) {
      error.value = message(caught, ids.size === 1 ? "Could not remove the subcategory." : "Could not remove the subcategories.");
      return false;
    }
  }

  async function removeSection(categoryId: string, sectionId: string): Promise<boolean> {
    return removeSections(categoryId, [sectionId]);
  }

  function attachPage(
    categoryId: string,
    bridge: {
      duplicateSections: (sectionIds: string[]) => Promise<"done" | "missing" | "failed">;
      exportSections: (sectionIds: string[]) => Promise<unknown[] | "missing" | "failed">;
      receiveSections: (sections: unknown[], index: number) => Promise<"done" | "failed">;
      renameSection: (sectionId: string, title: string) => Promise<"done" | "missing" | "failed">;
      arrangeSections: (sections: { id: string; parentId?: string }[]) => Promise<"done" | "missing" | "failed">;
    },
  ): () => void {
    pageBridge = { categoryId, ...bridge };
    return () => {
      if (pageBridge?.duplicateSections === bridge.duplicateSections) {
        pageBridge = null;
      }
    };
  }

  function outlineLinks(sections: SectionCopy[]): PageSectionLink[] {
    return sections.flatMap((section) => {
      const title = section.title?.trim() ?? "";
      if (!section.id || !title) {
        return [];
      }
      const files = section.files ?? [];
      const parentId = section.parentId?.trim() ?? "";
      return [{
        id: section.id,
        title,
        assetIds: files.flatMap((file) => (file.assetId ? [file.assetId] : [])),
        ...(parentId ? { parentId } : {}),
      }];
    });
  }

  async function duplicateSavedSections(categoryId: string, sectionIds: string[]): Promise<boolean> {
    const page = await api<{ document: { intro?: string; sections?: SectionCopy[] } | null }>("/api/admin/categories/" + categoryId + "/page");
    const sections = page.document?.sections ?? [];
    const ordered = sections.filter((section) => sectionIds.includes(section.id));
    if (!page.document || ordered.length !== sectionIds.length) {
      error.value = "Could not duplicate the subcategory.";
      return false;
    }
    if (sections.length + ordered.length > 30) {
      error.value = "This page already has 30 subcategories.";
      return false;
    }
    const next = sections.map((section) => ({ ...section }));
    for (const source of ordered) {
      const index = next.findIndex((section) => section.id === source.id);
      if (index < 0) {
        error.value = "Could not duplicate the subcategory.";
        return false;
      }
      next.splice(index + 1, 0, duplicateSectionContent(source));
    }
    const saved = await api<{ document: { sections?: SectionCopy[] } }>("/api/admin/categories/" + categoryId + "/page", {
      method: "PUT",
      body: JSON.stringify({ ...page.document, sections: next }),
    });
    outlines.value = {
      ...outlines.value,
      [categoryId]: outlineLinks(saved.document?.sections ?? next),
    };
    if (pageBridge?.categoryId === categoryId) {
      bumpPages();
    }
    return true;
  }

  async function duplicateSections(categoryId: string, sectionIds: string[]): Promise<boolean> {
    const ids = [...new Set(sectionIds)];
    if (ids.length === 0) {
      return false;
    }
    error.value = "";
    try {
      if (pageBridge?.categoryId === categoryId) {
        const result = await pageBridge.duplicateSections(ids);
        if (result === "done") {
          return true;
        }
        if (result === "failed") {
          return false;
        }
      }
      return await duplicateSavedSections(categoryId, ids);
    } catch (caught) {
      error.value = message(caught, ids.length === 1 ? "Could not duplicate the subcategory." : "Could not duplicate the subcategories.");
      return false;
    }
  }

  async function moveSections(fromId: string, toId: string, sectionIds: string[], index: number): Promise<boolean> {
    const ids = [...new Set(sectionIds)];
    if (movingSections || !fromId || !toId || fromId === toId || ids.length === 0) {
      return false;
    }
    const from = outlines.value[fromId] ?? [];
    const to = outlines.value[toId] ?? [];
    const moving = from.filter((section) => ids.includes(section.id));
    if (moving.length !== ids.length) {
      error.value = "Those subcategories are no longer on this page.";
      return false;
    }
    if (to.length + moving.length > 30) {
      error.value = "This page already has 30 subcategories.";
      return false;
    }
    movingSections = true;
    const fromSnapshot = from.map((section) => ({ ...section }));
    const toSnapshot = to.map((section) => ({ ...section }));
    try {
      let sections: unknown[] | undefined;
      if (pageBridge?.categoryId === fromId) {
        const exported = await pageBridge.exportSections(ids);
        if (exported === "failed") {
          return false;
        }
        if (exported !== "missing") {
          const parsed = guidelinePageSchema.safeParse({ intro: "", sections: exported });
          if (parsed.success) {
            const wanted = new Set(ids);
            sections = parsed.data.sections.filter((section) => wanted.has(section.id));
          }
        }
      }
      const movingIds = new Set(ids);
      const carried = moving.map((section) => withoutParent(section, movingIds.has(section.parentId ?? "")));
      const nextTo = toSnapshot.filter((section) => !ids.includes(section.id));
      nextTo.splice(Math.max(0, Math.min(index, nextTo.length)), 0, ...carried);
      outlines.value = {
        ...outlines.value,
        [fromId]: fromSnapshot
          .filter((section) => !ids.includes(section.id))
          .map((section) => withoutParent(section, !movingIds.has(section.parentId ?? ""))),
        [toId]: nextTo,
      };
      error.value = "";
      const saved = await api<{
        from: { sections: PageSectionLink[] };
        to: { sections: PageSectionLink[] };
        moved: unknown[];
      }>("/api/admin/categories/" + fromId + "/sections/move", {
        method: "POST",
        body: JSON.stringify({
          toCategoryId: toId,
          sectionIds: ids,
          index,
          ...(sections && sections.length > 0 ? { sections } : {}),
        }),
      });
      outlines.value = {
        ...outlines.value,
        [fromId]: saved.from.sections,
        [toId]: saved.to.sections,
      };
      if (pageBridge?.categoryId === fromId) {
        removedSection.value = { categoryId: fromId, sectionIds: ids, ticket: ++removalTicket };
      }
      if (pageBridge?.categoryId === toId) {
        const received = await pageBridge.receiveSections(saved.moved, index);
        if (received === "failed") {
          bumpPages();
        }
      }
      return true;
    } catch (caught) {
      outlines.value = {
        ...outlines.value,
        [fromId]: fromSnapshot,
        [toId]: toSnapshot,
      };
      error.value = message(caught, ids.length === 1 ? "Could not move the subcategory." : "Could not move the subcategories.");
      return false;
    } finally {
      movingSections = false;
    }
  }

  async function reorderSections(categoryId: string, orderedIds: string[]): Promise<boolean> {
    const current = outlines.value[categoryId] ?? [];
    const snapshot = current.map((section) => ({ ...section }));
    const next = orderedIds.flatMap((id) => {
      const section = current.find((item) => item.id === id);
      return section ? [section] : [];
    });
    if (next.length !== current.length || next.length === 0) {
      return false;
    }
    outlines.value = { ...outlines.value, [categoryId]: next };
    try {
      const page = await api<{ document: { sections: { id: string }[] } | null }>("/api/admin/categories/" + categoryId + "/page");
      const saved = page.document?.sections ?? [];
      const byId = new Map(saved.map((section) => [section.id, section]));
      const sections = orderedIds.flatMap((id) => {
        const section = byId.get(id);
        return section ? [section] : [];
      });
      if (!page.document || sections.length !== saved.length) {
        outlines.value = { ...outlines.value, [categoryId]: snapshot };
        return false;
      }
      await api("/api/admin/categories/" + categoryId + "/page", {
        method: "PUT",
        body: JSON.stringify({ ...page.document, sections }),
      });
      return true;
    } catch (caught) {
      outlines.value = { ...outlines.value, [categoryId]: snapshot };
      error.value = message(caught, "Could not reorder the subcategories.");
      return false;
    }
  }

  async function arrangeSections(categoryId: string, placed: PageSectionLink[]): Promise<boolean> {
    const current = outlines.value[categoryId] ?? [];
    const snapshot = current.map((section) => ({ ...section }));
    const known = new Set(current.map((section) => section.id));
    if (placed.length !== current.length || placed.some((section) => !known.has(section.id))) {
      return false;
    }
    const byId = new Map(current.map((section) => [section.id, section]));
    const next = placed.flatMap((section) => {
      const existing = byId.get(section.id);
      const parentId = section.parentId?.trim() ?? "";
      return existing ? [withoutParent({ ...existing, ...(parentId ? { parentId } : {}) }, Boolean(parentId))] : [];
    });
    if (next.length !== current.length) {
      return false;
    }
    if (pageBridge?.categoryId === categoryId) {
      const result = await pageBridge.arrangeSections(next);
      if (result === "done") {
        return true;
      }
      if (result === "failed") {
        return false;
      }
    }
    writeOutlines({ ...outlines.value, [categoryId]: next });
    try {
      const page = await api<{ document: { sections: { id: string; parentId?: string }[] } | null }>("/api/admin/categories/" + categoryId + "/page");
      const saved = page.document?.sections ?? [];
      const savedById = new Map(saved.map((section) => [section.id, section]));
      const sections = next.flatMap((link) => {
        const section = savedById.get(link.id);
        if (!section) {
          return [];
        }
        const copy = { ...section, ...(link.parentId ? { parentId: link.parentId } : {}) };
        if (!link.parentId) {
          delete copy.parentId;
        }
        return [copy];
      });
      if (!page.document || sections.length !== saved.length) {
        writeOutlines({ ...outlines.value, [categoryId]: snapshot });
        return false;
      }
      await api("/api/admin/categories/" + categoryId + "/page", {
        method: "PUT",
        body: JSON.stringify({ ...page.document, sections }),
      });
      return true;
    } catch (caught) {
      writeOutlines({ ...outlines.value, [categoryId]: snapshot });
      error.value = message(caught, "Could not update the subtitles.");
      return false;
    }
  }

  async function renameSavedSection(categoryId: string, sectionId: string, title: string): Promise<boolean> {
    const page = await api<{ document: { intro?: string; sections?: SectionCopy[] } | null }>("/api/admin/categories/" + categoryId + "/page");
    const sections = page.document?.sections ?? [];
    const index = sections.findIndex((section) => section.id === sectionId);
    const current = sections[index];
    if (!page.document || !current) {
      error.value = "Could not rename the subcategory.";
      return false;
    }
    const next = sections.map((section, itemIndex) => (itemIndex === index ? renameSectionTitle(section, title) : section));
    const saved = await api<{ document: { sections?: SectionCopy[] } }>("/api/admin/categories/" + categoryId + "/page", {
      method: "PUT",
      body: JSON.stringify({ ...page.document, sections: next }),
    });
    outlines.value = {
      ...outlines.value,
      [categoryId]: outlineLinks(saved.document?.sections ?? next),
    };
    return true;
  }

  async function renameSection(categoryId: string, sectionId: string, title: string): Promise<boolean> {
    const nextTitle = title.trim().slice(0, 120);
    const current = (outlines.value[categoryId] ?? []).find((section) => section.id === sectionId);
    if (!nextTitle || !current) {
      return false;
    }
    if (current.title === nextTitle) {
      return true;
    }
    error.value = "";
    try {
      if (pageBridge?.categoryId === categoryId) {
        const result = await pageBridge.renameSection(sectionId, nextTitle);
        if (result === "done") {
          return true;
        }
        if (result === "failed") {
          error.value = "Could not rename the subcategory.";
          return false;
        }
      }
      const renamed = await renameSavedSection(categoryId, sectionId, nextTitle);
      if (renamed && pageBridge?.categoryId === categoryId) {
        bumpPages();
      }
      return renamed;
    } catch (caught) {
      error.value = message(caught, "Could not rename the subcategory.");
      return false;
    }
  }

  async function remove(id: string): Promise<boolean> {
    error.value = "";
    try {
      await api("/api/admin/categories/" + id, { method: "DELETE" });
    } catch (caught) {
      error.value = message(caught, "Could not remove the folder.");
      return false;
    }
    return refresh();
  }

  function withoutParent(section: PageSectionLink, keepParent: boolean): PageSectionLink {
    if (keepParent && section.parentId) {
      return section;
    }
    if (!section.parentId) {
      return section;
    }
    const copy = { ...section };
    delete copy.parentId;
    return copy;
  }

  function bumpPages(): void {
    pageRevision.value += 1;
  }

  return {
    categories,
    outlines,
    pageRevision,
    removedSection,
    error,
    load,
    refresh,
    loadOutlines,
    bumpPages,
    setOutline,
    removeSection,
    removeSections,
    attachPage,
    duplicateSections,
    renameSection,
    moveSections,
    reorderSections,
    arrangeSections,
    create,
    rename,
    setVisibility,
    reorder,
    move,
    remove,
  };
});
