import { defineStore } from "pinia";
import { ref } from "vue";
import { api } from "../api";

export type PageSectionLink = { id: string; title: string };

export type LibraryCategory = {
  id: string;
  parentId: string | null;
  name: string;
  description: string;
  icon: string;
  sortOrder: number;
  visibility: "visible" | "hidden";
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

  async function loadOutlines(): Promise<void> {
    try {
      const rows = await api<{ categoryId: string; sections: PageSectionLink[] }[]>("/api/admin/category-outlines");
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
    outlines.value = { ...outlines.value, [categoryId]: sections };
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

  function bumpPages(): void {
    pageRevision.value += 1;
  }

  return {
    categories,
    outlines,
    pageRevision,
    error,
    load,
    refresh,
    loadOutlines,
    bumpPages,
    setOutline,
    reorderSections,
    create,
    rename,
    setVisibility,
    reorder,
    move,
    remove,
  };
});
