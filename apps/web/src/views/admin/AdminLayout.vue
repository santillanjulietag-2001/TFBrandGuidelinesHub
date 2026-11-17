<script setup lang="ts">
import { storeToRefs } from "pinia";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useCategoriesStore, type LibraryCategory } from "../../stores/categories";
import { useSessionStore } from "../../stores/session";
import BackButton from "../../components/BackButton.vue";
import BrandManualDialog from "../../components/BrandManualDialog.vue";
import BrandMark from "../../components/BrandMark.vue";
import DownloadPrompt from "../../components/DownloadPrompt.vue";
import GlobalSearch from "../../components/GlobalSearch.vue";
import MemberAvatar from "../../components/MemberAvatar.vue";
import { memberFirstName } from "../../members";

const session = useSessionStore();
const library = useCategoriesStore();
const { categories, outlines, error } = storeToRefs(library);
const router = useRouter();
const route = useRoute();
const openIds = ref<string[]>([]);
const menuId = ref("");
const manualOpen = ref(false);
const editingId = ref("");
const creating = ref(false);
const draftName = ref("");
const draggingId = ref("");
const dropHint = ref<{ id: string; position: "before" | "after" | "inside" } | null>(null);
const draggingSection = ref<{ categoryId: string; sectionId: string } | null>(null);
const sectionDrop = ref<{ categoryId: string; sectionId: string; position: "before" | "after" } | null>(null);
let savingRename = false;
let savingCreate = false;

const roots = computed(() =>
  categories.value
    .filter((category) => category.parentId === null)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name)),
);

const rows = computed(() => {
  const list: { category: LibraryCategory; depth: number }[] = [];
  for (const root of roots.value) {
    list.push({ category: root, depth: 0 });
    if (!openIds.value.includes(root.id)) {
      continue;
    }
    const children = categories.value
      .filter((category) => category.parentId === root.id)
      .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
    for (const child of children) {
      list.push({ category: child, depth: 1 });
    }
  }
  return list;
});

const folderId = computed(() => (typeof route.query.folder === "string" ? route.query.folder : ""));
const assetBrowser = computed(() => route.name === "library" || route.name === "simplified" || route.name === "drafts");
const profileLabel = computed(() => memberFirstName(session.user?.name ?? ""));
const profileTeam = computed(() => session.user?.team || "Brand");
const profileOpen = computed(() => route.name === "profile" || route.name === "member");

const backFallback = computed(() => {
  if (route.name === "profile" || route.name === "member") {
    return "/admin";
  }
  const nested = route.name === "asset-new" || route.name === "asset-edit" || route.name === "palette";
  if (nested) {
    return folderId.value ? { path: "/admin", query: { folder: folderId.value } } : "/admin";
  }
  if (folderId.value && (route.name === "library" || route.name === "simplified" || route.name === "drafts")) {
    return { name: route.name };
  }
  return "/library";
});
const draftsActive = computed(() => route.name === "drafts");
const assistantActive = computed(() => route.name === "assistant");
const homeActive = computed(() => route.name === "home-settings");
const simplifiedActive = computed(() => route.name === "simplified");
const libraryActive = computed(() => route.path === "/admin" || route.path.startsWith("/admin/assets") || route.path.startsWith("/admin/palettes"));

function siblingsOf(category: LibraryCategory): LibraryCategory[] {
  return categories.value
    .filter((item) => item.parentId === category.parentId)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
}

function canShift(category: LibraryCategory, direction: -1 | 1): boolean {
  const siblings = siblingsOf(category);
  const index = siblings.findIndex((item) => item.id === category.id);
  const target = index + direction;
  return index >= 0 && target >= 0 && target < siblings.length;
}

function nameClass(category: LibraryCategory): string {
  if (folderId.value === category.id) {
    return "bg-pea font-semibold text-squid";
  }
  return category.visibility === "hidden" ? "text-zinc-400 hover:bg-parsnip" : "text-squid hover:bg-parsnip";
}

function dropClass(category: LibraryCategory): string {
  const hint = dropHint.value;
  if (!hint || hint.id !== category.id) {
    return "";
  }
  if (hint.position === "before") {
    return "shadow-[inset_0_2px_0_0_#00665A]";
  }
  if (hint.position === "after") {
    return "shadow-[inset_0_-2px_0_0_#00665A]";
  }
  return "bg-pea/50 ring-1 ring-mint";
}

function toggle(id: string): void {
  openIds.value = openIds.value.includes(id) ? openIds.value.filter((item) => item !== id) : [...openIds.value, id];
}

function toggleMenu(id: string): void {
  menuId.value = menuId.value === id ? "" : id;
}

function openLibrary(folder = ""): void {
  void router.push(folder ? { path: "/admin", query: { folder } } : { path: "/admin" });
}

function openSimplified(): void {
  void router.push({ name: "simplified" });
}

function openDrafts(): void {
  void router.push({ name: "drafts" });
}

function openAssistant(): void {
  void router.push({ name: "assistant" });
}

function onManualApplied(): void {
  void library.refresh();
  void library.loadOutlines();
  library.bumpPages();
}

function focusOnMount(element: unknown): void {
  if (element instanceof HTMLInputElement) {
    element.focus();
    element.select();
  }
}

function startCreate(): void {
  editingId.value = "";
  menuId.value = "";
  draftName.value = "";
  creating.value = true;
}

function cancelCreate(): void {
  creating.value = false;
  draftName.value = "";
}

async function saveCreate(): Promise<void> {
  if (!creating.value || savingCreate) {
    return;
  }
  const next = draftName.value.trim();
  if (!next) {
    creating.value = false;
    return;
  }
  savingCreate = true;
  try {
    const created = await library.create({ name: next });
    if (created) {
      creating.value = false;
      draftName.value = "";
    }
  } finally {
    savingCreate = false;
  }
}

function startRename(category: LibraryCategory): void {
  creating.value = false;
  menuId.value = "";
  editingId.value = category.id;
  draftName.value = category.name;
}

function cancelRename(): void {
  editingId.value = "";
}

async function saveRename(): Promise<void> {
  if (savingRename || !editingId.value) {
    return;
  }
  const id = editingId.value;
  const next = draftName.value.trim();
  const current = categories.value.find((category) => category.id === id);
  if (!current || !next || next === current.name) {
    editingId.value = "";
    return;
  }
  savingRename = true;
  try {
    const renamed = await library.rename(id, next);
    if (renamed) {
      editingId.value = "";
    }
  } finally {
    savingRename = false;
  }
}

async function shift(category: LibraryCategory, direction: -1 | 1): Promise<void> {
  const index = siblingsOf(category).findIndex((item) => item.id === category.id);
  menuId.value = "";
  await library.move(category.id, category.parentId, index + direction);
}

async function hideOrShow(category: LibraryCategory): Promise<void> {
  menuId.value = "";
  await library.setVisibility(category, category.visibility === "hidden" ? "visible" : "hidden");
}

async function remove(category: LibraryCategory): Promise<void> {
  menuId.value = "";
  const nested = categories.value.some((item) => item.parentId === category.id);
  const detail = nested
    ? "Folders inside it are removed too. The files stay in the library, without a folder."
    : "The files stay in the library, without a folder.";
  if (!window.confirm('Remove "' + category.name + '"? ' + detail)) {
    return;
  }
  const removed = await library.remove(category.id);
  if (removed && folderId.value === category.id) {
    openLibrary();
  }
}

function hasChildren(id: string): boolean {
  return categories.value.some((category) => category.parentId === id);
}

function sectionsOf(id: string): { id: string; title: string }[] {
  return outlines.value[id] ?? [];
}

function canExpand(id: string): boolean {
  return hasChildren(id) || sectionsOf(id).length > 0;
}

function sectionActive(categoryId: string, sectionId: string): boolean {
  return folderId.value === categoryId && route.query.section === sectionId;
}

async function openSection(categoryId: string, sectionId: string): Promise<void> {
  if (folderId.value !== categoryId || route.query.section !== sectionId) {
    await router.push({ path: "/admin", query: { folder: categoryId, section: sectionId } });
    return;
  }
  document.getElementById("section-" + sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function dropPosition(over: LibraryCategory, event: DragEvent): "before" | "after" | "inside" | null {
  const dragged = categories.value.find((item) => item.id === draggingId.value);
  if (!dragged || dragged.id === over.id) {
    return null;
  }
  const row = event.currentTarget;
  if (!(row instanceof HTMLElement)) {
    return null;
  }
  const bounds = row.getBoundingClientRect();
  const ratio = bounds.height === 0 ? 0.5 : (event.clientY - bounds.top) / bounds.height;
  const draggedHasChildren = hasChildren(dragged.id);
  if (!draggedHasChildren && over.parentId === null && ratio > 0.3 && ratio < 0.7) {
    return "inside";
  }
  if (draggedHasChildren && over.parentId !== null) {
    return null;
  }
  return ratio < 0.5 ? "before" : "after";
}

function destinationFor(
  draggedId: string,
  over: LibraryCategory,
  position: "before" | "after" | "inside",
): { parentId: string | null; index: number } | null {
  if (position === "inside") {
    const count = categories.value.filter((category) => category.parentId === over.id && category.id !== draggedId).length;
    return { parentId: over.id, index: count };
  }
  const siblings = categories.value
    .filter((category) => category.parentId === over.parentId && category.id !== draggedId)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
  let index = siblings.findIndex((category) => category.id === over.id);
  if (index < 0) {
    return null;
  }
  if (position === "after") {
    index += 1;
  }
  return { parentId: over.parentId, index };
}

function onDragStart(category: LibraryCategory, event: DragEvent): void {
  draggingId.value = category.id;
  menuId.value = "";
  event.dataTransfer?.setData("text/plain", category.id);
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
  }
  const handle = event.currentTarget;
  const row = handle instanceof HTMLElement ? handle.closest("[data-folder-row]") : null;
  if (row instanceof HTMLElement && event.dataTransfer) {
    event.dataTransfer.setDragImage(row, 24, 16);
  }
}

function onDragOver(over: LibraryCategory, event: DragEvent): void {
  const position = dropPosition(over, event);
  if (!position) {
    if (dropHint.value?.id === over.id) {
      dropHint.value = null;
    }
    return;
  }
  event.preventDefault();
  dropHint.value = { id: over.id, position };
}

async function onDrop(over: LibraryCategory, event: DragEvent): Promise<void> {
  event.preventDefault();
  const draggedId = draggingId.value;
  const position = dropHint.value?.id === over.id ? dropHint.value.position : null;
  draggingId.value = "";
  dropHint.value = null;
  if (!draggedId || !position || draggedId === over.id) {
    return;
  }
  const target = destinationFor(draggedId, over, position);
  if (!target) {
    return;
  }
  if (position === "inside" && !openIds.value.includes(over.id)) {
    openIds.value = [...openIds.value, over.id];
  }
  await library.move(draggedId, target.parentId, target.index);
}

function onDragEnd(): void {
  draggingId.value = "";
  dropHint.value = null;
}

function sectionDropClass(categoryId: string, sectionId: string): string {
  if (draggingSection.value?.sectionId === sectionId && draggingSection.value.categoryId === categoryId) {
    return "opacity-40";
  }
  const hint = sectionDrop.value;
  if (!hint || hint.categoryId !== categoryId || hint.sectionId !== sectionId) {
    return "";
  }
  return hint.position === "before" ? "shadow-[inset_0_2px_0_0_#00665A]" : "shadow-[inset_0_-2px_0_0_#00665A]";
}

function onSectionDragStart(categoryId: string, sectionId: string, event: DragEvent): void {
  draggingSection.value = { categoryId, sectionId };
  event.dataTransfer?.setData("text/plain", sectionId);
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
  }
  const handle = event.currentTarget;
  const row = handle instanceof HTMLElement ? handle.closest("[data-section-row]") : null;
  if (row instanceof HTMLElement && event.dataTransfer) {
    event.dataTransfer.setDragImage(row, 24, 14);
  }
}

function onSectionDragOver(categoryId: string, sectionId: string, event: DragEvent): void {
  const drag = draggingSection.value;
  if (!drag || drag.categoryId !== categoryId || drag.sectionId === sectionId) {
    return;
  }
  const row = event.currentTarget;
  if (!(row instanceof HTMLElement)) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const bounds = row.getBoundingClientRect();
  const position = event.clientY - bounds.top < bounds.height / 2 ? "before" : "after";
  sectionDrop.value = { categoryId, sectionId, position };
}

async function onSectionDrop(categoryId: string, sectionId: string, event: DragEvent): Promise<void> {
  event.preventDefault();
  event.stopPropagation();
  const drag = draggingSection.value;
  const hint = sectionDrop.value;
  draggingSection.value = null;
  sectionDrop.value = null;
  if (!drag || drag.categoryId !== categoryId || drag.sectionId === sectionId) {
    return;
  }
  const sections = sectionsOf(categoryId).map((section) => section.id);
  const from = sections.indexOf(drag.sectionId);
  let to = sections.indexOf(sectionId);
  if (from < 0 || to < 0) {
    return;
  }
  const position = hint?.sectionId === sectionId ? hint.position : "before";
  sections.splice(from, 1);
  if (from < to) {
    to -= 1;
  }
  if (position === "after") {
    to += 1;
  }
  sections.splice(to, 0, drag.sectionId);
  await library.reorderSections(categoryId, sections);
}

function onSectionDragEnd(): void {
  draggingSection.value = null;
  sectionDrop.value = null;
}

function onPointerDown(event: PointerEvent): void {
  const target = event.target;
  if (target instanceof Element && target.closest("[data-folder-menu]")) {
    return;
  }
  menuId.value = "";
}

async function signOut(): Promise<void> {
  await session.logout();
  await router.push("/admin/login");
}

onMounted(async () => {
  document.addEventListener("pointerdown", onPointerDown);
  await library.load();
  void library.loadOutlines();
  if (openIds.value.length === 0) {
    openIds.value = roots.value.map((category) => category.id);
  }
});

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", onPointerDown);
});
</script>

<template>
  <div class="min-h-screen bg-zinc-50 text-zinc-900">
    <header
      v-if="!assetBrowser"
      class="sticky top-0 z-30 flex items-center gap-3 border-b border-zinc-200 bg-white px-4 py-3"
    >
      <BackButton :fallback="backFallback" />
      <div class="min-w-0 flex-1">
        <GlobalSearch scope="admin" />
      </div>
    </header>
    <div class="md:flex">
    <aside
      class="flex w-full shrink-0 flex-col border-b border-zinc-200 bg-white md:sticky md:w-64 md:border-b-0 md:border-r"
      :class="assetBrowser ? 'md:top-0 md:h-screen' : 'md:top-16 md:h-[calc(100vh-4rem)]'"
    >
      <div class="border-b border-zinc-200 px-4 pb-3 pt-4">
        <BrandMark />
        <router-link
          class="mt-3 flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium text-squid hover:bg-parsnip"
          to="/library"
        >
          User view
          <svg
            class="h-4 w-4 text-zinc-400"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4 8h8M8.5 4.5 12 8l-3.5 3.5"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </router-link>
      </div>

      <nav class="px-3 text-sm">
        <router-link
          class="flex items-center gap-3 rounded-lg px-3 py-2"
          :class="route.path === '/admin/dashboard' ? 'bg-mint font-semibold text-parsnip' : 'text-squid hover:bg-parsnip'"
          to="/admin/dashboard"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <rect
              x="1"
              y="1"
              width="6"
              height="6"
              rx="1"
              fill="currentColor"
            />
            <rect
              x="9"
              y="1"
              width="6"
              height="6"
              rx="1"
              fill="currentColor"
            />
            <rect
              x="1"
              y="9"
              width="6"
              height="6"
              rx="1"
              fill="currentColor"
            />
            <rect
              x="9"
              y="9"
              width="6"
              height="6"
              rx="1"
              fill="currentColor"
            />
          </svg>
          Dashboard
        </router-link>
        <router-link
          class="mt-1 flex items-center gap-3 rounded-lg px-3 py-2"
          :class="homeActive ? 'bg-mint font-semibold text-parsnip' : 'text-squid hover:bg-parsnip'"
          to="/admin/home"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M2.5 7.2 8 2.8l5.5 4.4V13a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V7.2Z"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linejoin="round"
            />
            <path
              d="M6.5 14V9.5h3V14"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linejoin="round"
            />
          </svg>
          Home
        </router-link>
        <button
          class="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left"
          :class="libraryActive ? 'bg-mint font-semibold text-parsnip' : 'text-squid hover:bg-parsnip'"
          type="button"
          @click="openLibrary()"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <rect
              x="1"
              y="2"
              width="14"
              height="12"
              rx="2"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
            />
            <path
              d="M1 6h14"
              stroke="currentColor"
              stroke-width="1.5"
            />
          </svg>
          Library
        </button>
        <button
          class="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left"
          :class="simplifiedActive ? 'bg-mint font-semibold text-parsnip' : 'text-squid hover:bg-parsnip'"
          type="button"
          @click="openSimplified"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="2"
              y="3"
              width="12"
              height="3"
              rx="1"
              stroke="currentColor"
              stroke-width="1.5"
            />
            <rect
              x="2"
              y="10"
              width="7"
              height="3"
              rx="1"
              stroke="currentColor"
              stroke-width="1.5"
            />
          </svg>
          Simplified
        </button>
        <button
          class="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left"
          :class="draftsActive ? 'bg-mint font-semibold text-parsnip' : 'text-squid hover:bg-parsnip'"
          type="button"
          @click="openDrafts"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4 1.8h5.2L13 5.6V14a1.2 1.2 0 0 1-1.2 1.2H4.2A1.2 1.2 0 0 1 3 14V3a1.2 1.2 0 0 1 1-1.2Z"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linejoin="round"
            />
            <path
              d="M9 1.8V5.4H13M5.2 8.2h5.6M5.2 11h3.6"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          Drafts
        </button>
        <button
          class="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left"
          :class="assistantActive ? 'bg-mint font-semibold text-parsnip' : 'text-squid hover:bg-parsnip'"
          type="button"
          @click="openAssistant"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M3 3.5h10a1 1 0 0 1 1 1V10a1 1 0 0 1-1 1H7l-3 2.2V11H3a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linejoin="round"
            />
          </svg>
          AskForkie
        </button>
        <button
          class="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-squid hover:bg-parsnip"
          type="button"
          @click="manualOpen = true"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4 1.8h5.2L13 5.6V14a1.2 1.2 0 0 1-1.2 1.2H4.2A1.2 1.2 0 0 1 3 14V3a1.2 1.2 0 0 1 1-1.2Z"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linejoin="round"
            />
            <path
              d="M9 1.8V5.4H13M5.2 8.2h5.6M5.2 10.6h5.6"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          Brand manual
        </button>
      </nav>

      <div class="mt-4 min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        <div class="flex items-center justify-between px-3 py-1 text-xs font-medium text-zinc-500">
          <span>Folders</span>
          <button
            class="grid h-5 w-5 place-items-center rounded text-base leading-none text-zinc-500 hover:bg-zinc-100"
            type="button"
            aria-label="Add folder"
            @click="startCreate"
          >
            +
          </button>
        </div>
        <p
          v-if="error"
          class="px-3 py-1 text-xs text-red-700"
          role="alert"
        >
          {{ error }}
        </p>
        <button
          class="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm"
          :class="libraryActive && !folderId ? 'bg-pea font-semibold text-squid' : 'text-squid hover:bg-parsnip'"
          type="button"
          @click="openLibrary()"
        >
          All assets
        </button>
        <form
          v-if="creating"
          class="mt-1 px-2"
          @submit.prevent="saveCreate"
        >
          <input
            :ref="focusOnMount"
            v-model="draftName"
            class="w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm"
            placeholder="Folder name"
            aria-label="Folder name"
            @blur="saveCreate"
            @keydown.esc.prevent="cancelCreate"
          >
        </form>
        <div
          v-for="row in rows"
          :key="row.category.id"
          class="mt-0.5 rounded-lg"
          :class="[row.depth ? 'ml-7' : '', dropClass(row.category), draggingId === row.category.id ? 'opacity-40' : '']"
          data-folder-menu
          data-folder-row
          @dragover="onDragOver(row.category, $event)"
          @drop="onDrop(row.category, $event)"
        >
          <div class="flex items-center">
            <button
              v-if="canExpand(row.category.id)"
              class="grid h-7 w-7 shrink-0 place-items-center text-zinc-400"
              type="button"
              :aria-label="(openIds.includes(row.category.id) ? 'Collapse ' : 'Expand ') + row.category.name"
              @click="toggle(row.category.id)"
            >
              {{ openIds.includes(row.category.id) ? "▾" : "▸" }}
            </button>
            <input
              v-if="editingId === row.category.id"
              :ref="focusOnMount"
              v-model="draftName"
              class="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm"
              :aria-label="'Rename ' + row.category.name"
              @blur="saveRename"
              @keydown.enter.prevent="saveRename"
              @keydown.esc.prevent="cancelRename"
            >
            <button
              v-else
              class="min-w-0 flex-1 truncate rounded-lg px-3 py-1.5 text-left text-sm"
              :class="nameClass(row.category)"
              :title="row.category.name"
              type="button"
              @click="openLibrary(row.category.id)"
              @dblclick.stop="startRename(row.category)"
            >
              {{ row.category.name }}
            </button>
            <button
              class="grid h-7 w-5 shrink-0 cursor-grab place-items-center text-zinc-400 active:cursor-grabbing"
              draggable="true"
              type="button"
              aria-label="Drag to move"
              title="Drag to reorder or drop into a folder"
              @dragstart="onDragStart(row.category, $event)"
              @dragend="onDragEnd"
            >
              <svg
                class="h-4 w-3"
                viewBox="0 0 12 16"
                aria-hidden="true"
              >
                <circle
                  cx="3"
                  cy="3"
                  r="1.15"
                  fill="currentColor"
                />
                <circle
                  cx="9"
                  cy="3"
                  r="1.15"
                  fill="currentColor"
                />
                <circle
                  cx="3"
                  cy="8"
                  r="1.15"
                  fill="currentColor"
                />
                <circle
                  cx="9"
                  cy="8"
                  r="1.15"
                  fill="currentColor"
                />
                <circle
                  cx="3"
                  cy="13"
                  r="1.15"
                  fill="currentColor"
                />
                <circle
                  cx="9"
                  cy="13"
                  r="1.15"
                  fill="currentColor"
                />
              </svg>
            </button>
            <button
              class="grid h-7 w-7 shrink-0 place-items-center rounded"
              :class="menuId === row.category.id ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-500 hover:bg-zinc-100'"
              type="button"
              :aria-expanded="menuId === row.category.id"
              :aria-label="'Edit ' + row.category.name"
              @click="toggleMenu(row.category.id)"
            >
              <svg
                class="h-4 w-4"
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <circle
                  cx="3.5"
                  cy="8"
                  r="1.2"
                  fill="currentColor"
                />
                <circle
                  cx="8"
                  cy="8"
                  r="1.2"
                  fill="currentColor"
                />
                <circle
                  cx="12.5"
                  cy="8"
                  r="1.2"
                  fill="currentColor"
                />
              </svg>
            </button>
          </div>
          <ul
            v-if="openIds.includes(row.category.id) && sectionsOf(row.category.id).length"
            class="mb-1"
            :class="row.depth ? 'ml-12' : 'ml-9'"
          >
            <li
              v-for="section in sectionsOf(row.category.id)"
              :key="section.id"
              class="flex items-center rounded-lg"
              :class="sectionDropClass(row.category.id, section.id)"
              data-section-row
              @dragover="onSectionDragOver(row.category.id, section.id, $event)"
              @drop="onSectionDrop(row.category.id, section.id, $event)"
            >
              <button
                class="min-w-0 flex-1 truncate rounded-lg px-3 py-1 text-left text-sm"
                :class="sectionActive(row.category.id, section.id) ? 'bg-pea font-semibold text-squid' : 'text-squid/80 hover:bg-parsnip'"
                type="button"
                :title="section.title"
                @click="openSection(row.category.id, section.id)"
              >
                {{ section.title }}
              </button>
              <button
                class="grid h-7 w-5 shrink-0 cursor-grab place-items-center text-zinc-400 active:cursor-grabbing"
                draggable="true"
                type="button"
                aria-label="Drag to reorder"
                title="Drag to reorder"
                @dragstart="onSectionDragStart(row.category.id, section.id, $event)"
                @dragend="onSectionDragEnd"
              >
                <svg
                  class="h-4 w-3"
                  viewBox="0 0 12 16"
                  aria-hidden="true"
                >
                  <circle cx="3" cy="3" r="1.15" fill="currentColor" />
                  <circle cx="9" cy="3" r="1.15" fill="currentColor" />
                  <circle cx="3" cy="8" r="1.15" fill="currentColor" />
                  <circle cx="9" cy="8" r="1.15" fill="currentColor" />
                  <circle cx="3" cy="13" r="1.15" fill="currentColor" />
                  <circle cx="9" cy="13" r="1.15" fill="currentColor" />
                </svg>
              </button>
            </li>
          </ul>
          <div
            v-if="menuId === row.category.id"
            class="mb-1 flex items-center gap-0.5 rounded-lg bg-zinc-100 p-0.5"
            :class="canExpand(row.category.id) ? 'ml-7' : 'mx-1'"
          >
            <button
              class="grid h-7 w-7 place-items-center rounded-md text-zinc-600 hover:bg-white hover:text-zinc-900"
              type="button"
              title="Rename"
              aria-label="Rename"
              @click="startRename(row.category)"
            >
              <svg
                class="h-3.5 w-3.5"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M11.1 2.5a1.35 1.35 0 0 1 1.9 1.9L6.1 11.3 3.4 12.2l.9-2.7 6.8-7Z"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
            <button
              class="grid h-7 w-7 place-items-center rounded-md text-zinc-600 enabled:hover:bg-white enabled:hover:text-zinc-900 disabled:text-zinc-300"
              type="button"
              title="Move up"
              aria-label="Move up"
              :disabled="!canShift(row.category, -1)"
              @click="shift(row.category, -1)"
            >
              <svg
                class="h-3.5 w-3.5"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M8 12.5V3.8M4.6 7.1 8 3.7l3.4 3.4"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
            <button
              class="grid h-7 w-7 place-items-center rounded-md text-zinc-600 enabled:hover:bg-white enabled:hover:text-zinc-900 disabled:text-zinc-300"
              type="button"
              title="Move down"
              aria-label="Move down"
              :disabled="!canShift(row.category, 1)"
              @click="shift(row.category, 1)"
            >
              <svg
                class="h-3.5 w-3.5"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M8 3.5v8.7M4.6 8.9 8 12.3l3.4-3.4"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
            <button
              class="grid h-7 w-7 place-items-center rounded-md text-zinc-600 hover:bg-white hover:text-zinc-900"
              type="button"
              :title="row.category.visibility === 'hidden' ? 'Show' : 'Hide'"
              :aria-label="row.category.visibility === 'hidden' ? 'Show' : 'Hide'"
              @click="hideOrShow(row.category)"
            >
              <svg
                v-if="row.category.visibility === 'hidden'"
                class="h-3.5 w-3.5"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M2.2 8S4.3 4.8 8 4.8 13.8 8 13.8 8 11.7 11.2 8 11.2 2.2 8 2.2 8Z"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linejoin="round"
                />
                <circle
                  cx="8"
                  cy="8"
                  r="1.5"
                  stroke="currentColor"
                  stroke-width="1.4"
                />
              </svg>
              <svg
                v-else
                class="h-3.5 w-3.5"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M2.6 2.6 13.4 13.4M6.4 4.9A6 6 0 0 1 8 4.7c3.6 0 5.7 3.2 5.7 3.2a10 10 0 0 1-2.1 2.4M4.3 5.6A10 10 0 0 0 2.3 8s2.1 3.3 5.7 3.3c.7 0 1.3-.1 1.9-.4"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
            <button
              class="ml-auto grid h-7 w-7 place-items-center rounded-md text-red-600 hover:bg-white"
              type="button"
              title="Remove"
              aria-label="Remove"
              @click="remove(row.category)"
            >
              <svg
                class="h-3.5 w-3.5"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M3.4 4.4h9.2M6.2 4.4V3.2h3.6v1.2M4.8 4.4l.45 8.2h5.5l.45-8.2"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <div class="mt-auto flex items-center gap-2 border-t border-zinc-200 px-3 py-3">
        <router-link
          class="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5"
          :class="profileOpen ? 'bg-pea' : 'hover:bg-parsnip'"
          :to="{ name: 'profile' }"
          aria-label="Your profile"
        >
          <MemberAvatar
            :name="session.user?.name || 'Julieta Santillan'"
            size="sm"
          />
          <span class="min-w-0">
            <span class="block truncate text-sm font-medium">{{ profileLabel }}</span>
            <span class="block truncate text-xs text-zinc-500">{{ profileTeam }}</span>
          </span>
        </router-link>
        <button
          class="shrink-0 text-sm text-zinc-500 hover:text-zinc-900"
          type="button"
          @click="signOut"
        >
          Sign out
        </button>
      </div>
    </aside>

    <main class="min-w-0 flex-1">
      <router-view />
    </main>
    </div>
    <DownloadPrompt />
    <BrandManualDialog
      :open="manualOpen"
      @close="manualOpen = false"
      @applied="onManualApplied"
    />
  </div>
</template>
