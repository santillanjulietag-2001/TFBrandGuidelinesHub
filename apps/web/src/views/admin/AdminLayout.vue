<script setup lang="ts">
import { placeSectionDrop, sectionRows } from "@tfhub/shared";
import { storeToRefs } from "pinia";
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api";
import { noteCountMark, sumNoteCounts, type NoteCount } from "../../collaboration";
import { sectionInsertIndex, selectSections } from "../../section-selection";
import { adminSidebarMax, adminSidebarMin, clampAdminSidebarWidth, storedAdminSidebarWidth } from "../../sidebar-width";
import { useCategoriesStore, type LibraryCategory, type PageSectionLink } from "../../stores/categories";
import { useSessionStore } from "../../stores/session";
import BackButton from "../../components/BackButton.vue";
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
const editingId = ref("");
const editingSection = ref<{ categoryId: string; sectionId: string } | null>(null);
const creating = ref(false);
const draftName = ref("");
const sectionDraft = ref("");
const draggingId = ref("");
const dropHint = ref<{ id: string; position: "before" | "after" | "inside" } | null>(null);
const draggingSection = ref<{ categoryId: string; sectionId: string } | null>(null);
const draggingSectionIds = ref<string[]>([]);
const sectionDrop = ref<{ categoryId: string; sectionId: string; position: "before" | "after" | "inside" } | null>(null);
const sectionFolderDrop = ref("");
const selectedCategoryId = ref("");
const selectedIds = ref<string[]>([]);
const selectionAnchor = ref("");
const duplicatingSection = ref(false);
const sidebarWidthKey = "tfhub-admin-sidebar-width";
const viewportWidth = ref(typeof window === "undefined" ? 1280 : window.innerWidth);
const sidebarPreferred = ref(readSidebarPreferred());
const sidebarResizing = ref(false);
const sidebarWidth = computed(() => clampAdminSidebarWidth(sidebarPreferred.value, viewportWidth.value));
let resizeOrigin: { x: number; width: number } | null = null;
let savingRename = false;
let savingSectionRename = false;
let renameOpenedAt = 0;
let sectionClickTimer = 0;

function readSidebarPreferred(): number {
  try {
    return storedAdminSidebarWidth(localStorage.getItem(sidebarWidthKey));
  } catch {
    return adminSidebarMin;
  }
}

function rememberSidebarWidth(value: number): void {
  try {
    localStorage.setItem(sidebarWidthKey, String(value));
  } catch {
    // The width still applies for this visit when storage is blocked.
  }
}

function onSidebarResizeStart(event: PointerEvent): void {
  if (event.button !== 0 || sidebarResizing.value) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  resizeOrigin = { x: event.clientX, width: sidebarWidth.value };
  sidebarResizing.value = true;
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
  window.addEventListener("pointermove", onSidebarResizeMove, true);
  window.addEventListener("pointerup", onSidebarResizeEnd, true);
  window.addEventListener("pointercancel", onSidebarResizeEnd, true);
}

function onSidebarResizeMove(event: PointerEvent): void {
  if (!resizeOrigin) {
    return;
  }
  sidebarPreferred.value = clampAdminSidebarWidth(
    resizeOrigin.width + event.clientX - resizeOrigin.x,
    viewportWidth.value,
  );
}

function onSidebarResizeEnd(event: PointerEvent): void {
  window.removeEventListener("pointermove", onSidebarResizeMove, true);
  window.removeEventListener("pointerup", onSidebarResizeEnd, true);
  window.removeEventListener("pointercancel", onSidebarResizeEnd, true);
  if (!resizeOrigin) {
    sidebarResizing.value = false;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    return;
  }
  const next = clampAdminSidebarWidth(
    resizeOrigin.width + event.clientX - resizeOrigin.x,
    viewportWidth.value,
  );
  resizeOrigin = null;
  sidebarPreferred.value = next;
  sidebarResizing.value = false;
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
  rememberSidebarWidth(next);
}

function onSidebarResizeKey(event: KeyboardEvent): void {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const step = event.shiftKey ? 48 : 16;
  const delta = event.key === "ArrowRight" ? step : -step;
  sidebarPreferred.value = clampAdminSidebarWidth(sidebarWidth.value + delta, viewportWidth.value);
  rememberSidebarWidth(sidebarPreferred.value);
}

function resetSidebarWidth(): void {
  sidebarPreferred.value = adminSidebarMin;
  rememberSidebarWidth(adminSidebarMin);
}

function onViewportResize(): void {
  viewportWidth.value = window.innerWidth;
}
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
const deletedActive = computed(() => route.name === "deleted-assets");
const assistantActive = computed(() => route.name === "assistant");
const fillerActive = computed(() => route.name === "filler");
const homeActive = computed(() => route.name === "home-settings");
const simplifiedActive = computed(() => route.name === "simplified");
const accessActive = computed(() => route.name === "access");
const inboxActive = computed(() => route.name === "inbox");
const pendingAccess = ref(0);
const inboxCount = ref(0);

async function refreshAccessCount(): Promise<void> {
  try {
    const loaded = await api<{ pending: number }>("/api/admin/access-requests");
    pendingAccess.value = loaded.pending;
  } catch {
    pendingAccess.value = 0;
  }
}

provide("refreshAccessCount", refreshAccessCount);

async function refreshInboxCount(): Promise<void> {
  try {
    const loaded = await api<{ count: number }>("/api/admin/notes/inbox");
    inboxCount.value = loaded.count;
  } catch {
    inboxCount.value = 0;
  }
}

provide("refreshInboxCount", refreshInboxCount);

const assetNoteCounts = ref<Record<string, NoteCount>>({});
const placeNoteCounts = ref<Record<string, NoteCount>>({});
const noteCountsReady = ref(false);

async function refreshAssetNotes(): Promise<void> {
  try {
    const loaded = await api<{ assets: Record<string, NoteCount>; places: Record<string, NoteCount> }>("/api/admin/notes/assets");
    assetNoteCounts.value = loaded.assets ?? {};
    placeNoteCounts.value = loaded.places ?? {};
  } catch {
    assetNoteCounts.value = {};
    placeNoteCounts.value = {};
  } finally {
    noteCountsReady.value = true;
  }
}

provide("refreshAssetNotes", refreshAssetNotes);
provide("assetNoteCounts", assetNoteCounts);
provide("placeNoteCounts", placeNoteCounts);
provide("noteCountsReady", noteCountsReady);

function sectionNoteMark(section: PageSectionLink): { label: string; task: boolean } | null {
  const seen = new Set<string>();
  const parts: (NoteCount | undefined)[] = [placeNoteCounts.value[section.id]];
  for (const id of section.assetIds ?? []) {
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    parts.push(assetNoteCounts.value[id]);
  }
  return noteCountMark(sumNoteCounts(parts));
}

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

function openAccess(): void {
  void router.push({ name: "access" });
}

function openInbox(): void {
  void router.push({ name: "inbox" });
}

function openDrafts(): void {
  void router.push({ name: "drafts" });
}

function openDeleted(): void {
  void router.push({ name: "deleted-assets" });
}

function openAssistant(): void {
  void router.push({ name: "assistant" });
}

function openFiller(): void {
  void router.push({ name: "filler" });
}

function focusOnMount(element: unknown): void {
  if (element instanceof HTMLInputElement) {
    element.focus();
    element.select();
  }
}

function startCreate(): void {
  editingId.value = "";
  editingSection.value = null;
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
  editingSection.value = null;
  editingId.value = category.id;
  draftName.value = category.name;
  renameOpenedAt = Date.now();
}

function onFolderRenameBlur(): void {
  if (!editingId.value) {
    return;
  }
  if (Date.now() - renameOpenedAt < 300) {
    window.setTimeout(() => {
      if (!editingId.value) {
        return;
      }
      const input = document.querySelector("[data-folder-rename]");
      if (input instanceof HTMLInputElement) {
        input.focus();
      }
    }, 0);
    return;
  }
  void saveRename();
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

function sectionsOf(id: string): PageSectionLink[] {
  return outlines.value[id] ?? [];
}

function orderedSectionIds(categoryId: string): string[] {
  return sectionRows(sectionsOf(categoryId)).map((entry) => entry.section.id);
}

function sectionFamily(categoryId: string, ids: string[]): string[] {
  const sections = sectionsOf(categoryId);
  const wanted = new Set(ids);
  for (const section of sections) {
    if (section.parentId && wanted.has(section.parentId)) {
      wanted.add(section.id);
    }
  }
  return sections.map((section) => section.id).filter((id) => wanted.has(id));
}

function nestSignature(sections: readonly { id: string; parentId?: string }[]): string {
  return sections.map((section) => section.id + (section.parentId ? ">" + section.parentId : "")).join("\n");
}

function canExpand(id: string): boolean {
  return hasChildren(id) || sectionsOf(id).length > 0;
}

function sectionActive(categoryId: string, sectionId: string): boolean {
  return folderId.value === categoryId && route.query.section === sectionId;
}

function sectionSelection(categoryId: string): string[] {
  if (selectedCategoryId.value !== categoryId) {
    return [];
  }
  const live = new Set(sectionsOf(categoryId).map((section) => section.id));
  return selectedIds.value.filter((id) => live.has(id));
}

function isSectionSelected(categoryId: string, sectionId: string): boolean {
  return sectionSelection(categoryId).includes(sectionId);
}

function clearSectionSelection(): void {
  selectedCategoryId.value = "";
  selectedIds.value = [];
  selectionAnchor.value = "";
}

function toggleSection(categoryId: string, sectionId: string, event: MouseEvent): void {
  event.preventDefault();
  const next = selectSections(
    { categoryId: selectedCategoryId.value, ids: selectedIds.value, anchorId: selectionAnchor.value },
    categoryId,
    sectionId,
    orderedSectionIds(categoryId),
    event.shiftKey,
  );
  selectedCategoryId.value = next.categoryId;
  selectedIds.value = next.ids;
  selectionAnchor.value = next.anchorId;
}

function selectAllSections(categoryId: string): void {
  const ids = sectionsOf(categoryId).map((section) => section.id);
  selectedCategoryId.value = ids.length > 0 ? categoryId : "";
  selectedIds.value = ids;
  selectionAnchor.value = ids[0] ?? "";
}

function onSectionClick(categoryId: string, sectionId: string, event: MouseEvent): void {
  if (event.shiftKey || event.metaKey || event.ctrlKey) {
    window.clearTimeout(sectionClickTimer);
    sectionClickTimer = 0;
    toggleSection(categoryId, sectionId, event);
    return;
  }
  if (event.detail > 1) {
    window.clearTimeout(sectionClickTimer);
    sectionClickTimer = 0;
    return;
  }
  window.clearTimeout(sectionClickTimer);
  sectionClickTimer = window.setTimeout(() => {
    sectionClickTimer = 0;
    void openSection(categoryId, sectionId);
  }, 220);
}

function startSectionRename(categoryId: string, section: { id: string; title: string }): void {
  window.clearTimeout(sectionClickTimer);
  sectionClickTimer = 0;
  creating.value = false;
  menuId.value = "";
  editingId.value = "";
  editingSection.value = { categoryId, sectionId: section.id };
  sectionDraft.value = section.title;
  renameOpenedAt = Date.now();
}

function cancelSectionRename(): void {
  editingSection.value = null;
}

function onSectionRenameBlur(): void {
  if (!editingSection.value) {
    return;
  }
  if (Date.now() - renameOpenedAt < 300) {
    window.setTimeout(() => {
      if (!editingSection.value) {
        return;
      }
      const input = document.querySelector("[data-section-rename]");
      if (input instanceof HTMLInputElement) {
        input.focus();
      }
    }, 0);
    return;
  }
  void saveSectionRename();
}

async function saveSectionRename(): Promise<void> {
  const editing = editingSection.value;
  if (savingSectionRename || !editing) {
    return;
  }
  const next = sectionDraft.value.trim().slice(0, 120);
  const current = sectionsOf(editing.categoryId).find((section) => section.id === editing.sectionId);
  if (!current || !next || next === current.title) {
    editingSection.value = null;
    return;
  }
  savingSectionRename = true;
  try {
    const renamed = await library.renameSection(editing.categoryId, editing.sectionId, next);
    if (renamed) {
      editingSection.value = null;
    }
  } finally {
    savingSectionRename = false;
  }
}

function onSectionKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    clearSectionSelection();
    return;
  }
  if (event.key !== "Delete" && event.key !== "Backspace") {
    return;
  }
  const target = event.target;
  if (target instanceof HTMLElement && target.closest("input, textarea, [contenteditable='true']")) {
    return;
  }
  if (!selectedCategoryId.value || sectionSelection(selectedCategoryId.value).length === 0) {
    return;
  }
  event.preventDefault();
  void removeSelectedSections(selectedCategoryId.value);
}

async function leaveSection(categoryId: string, sectionId: string): Promise<void> {
  if (folderId.value !== categoryId || route.query.section !== sectionId) {
    return;
  }
  const query = { ...route.query };
  delete query.section;
  await router.replace({ path: route.path, query });
}

async function removeSelectedSections(categoryId: string): Promise<void> {
  const ids = sectionSelection(categoryId);
  if (ids.length === 0) {
    return;
  }
  const sections = sectionsOf(categoryId).filter((section) => ids.includes(section.id));
  const message = sections.length === 1
    ? 'Delete "' + (sections[0]?.title.trim() || "this subcategory") + '"? This cannot be undone.'
    : "Delete " + sections.length + " subcategories? This cannot be undone.";
  if (!window.confirm(message)) {
    return;
  }
  const removed = await library.removeSections(categoryId, ids);
  if (!removed) {
    return;
  }
  if (typeof route.query.section === "string" && ids.includes(route.query.section)) {
    await leaveSection(categoryId, route.query.section);
  }
  clearSectionSelection();
}

function sectionIdsInOrder(categoryId: string, ids: string[]): string[] {
  const order = sectionsOf(categoryId).map((section) => section.id);
  return ids.filter((id) => order.includes(id)).sort((left, right) => order.indexOf(left) - order.indexOf(right));
}

async function duplicateSections(categoryId: string, ids: string[]): Promise<void> {
  const ordered = sectionIdsInOrder(categoryId, ids);
  if (duplicatingSection.value || ordered.length === 0) {
    return;
  }
  duplicatingSection.value = true;
  try {
    await library.duplicateSections(categoryId, ordered);
  } finally {
    duplicatingSection.value = false;
  }
}

async function duplicateSection(categoryId: string, section: { id: string; title: string }): Promise<void> {
  const selected = sectionSelection(categoryId);
  const ids = selected.length > 1 && selected.includes(section.id) ? selected : [section.id];
  await duplicateSections(categoryId, ids);
}

async function removeSection(categoryId: string, section: { id: string; title: string }): Promise<void> {
  const selected = sectionSelection(categoryId);
  if (selected.length > 1 && selected.includes(section.id)) {
    await removeSelectedSections(categoryId);
    return;
  }
  const title = section.title.trim() || "this subcategory";
  if (!window.confirm('Delete "' + title + '"? This cannot be undone.')) {
    return;
  }
  const removed = await library.removeSection(categoryId, section.id);
  if (!removed) {
    return;
  }
  await leaveSection(categoryId, section.id);
}

watch(outlines, () => {
  if (!selectedCategoryId.value) {
    return;
  }
  const live = new Set(sectionsOf(selectedCategoryId.value).map((section) => section.id));
  const ids = selectedIds.value.filter((id) => live.has(id));
  if (!live.has(selectionAnchor.value)) {
    selectionAnchor.value = ids[0] ?? "";
  }
  if (ids.length === selectedIds.value.length) {
    return;
  }
  selectedIds.value = ids;
  if (ids.length === 0) {
    clearSectionSelection();
  }
});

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
  if (draggingSection.value) {
    if (draggingSection.value.categoryId === over.id) {
      if (sectionFolderDrop.value === over.id) {
        sectionFolderDrop.value = "";
      }
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
    sectionFolderDrop.value = over.id;
    sectionDrop.value = null;
    dropHint.value = null;
    return;
  }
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
  if (draggingSection.value) {
    await onSectionDropOnFolder(over, event);
    return;
  }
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
  if (draggingSection.value?.categoryId === categoryId && draggingSectionIds.value.includes(sectionId)) {
    return "opacity-40";
  }
  const hint = sectionDrop.value;
  if (!hint || hint.categoryId !== categoryId || hint.sectionId !== sectionId) {
    return "";
  }
  if (hint.position === "inside") {
    return "!bg-pea ring-2 ring-mint";
  }
  return hint.position === "before" ? "shadow-[inset_0_2px_0_0_#00665A]" : "shadow-[inset_0_-2px_0_0_#00665A]";
}

function movingSectionIds(categoryId: string, sectionId: string): string[] {
  const order = orderedSectionIds(categoryId);
  const selected = sectionSelection(categoryId);
  if (selected.length > 1 && selected.includes(sectionId)) {
    return order.filter((id) => selected.includes(id));
  }
  return [sectionId];
}

function onSectionDragStart(categoryId: string, sectionId: string, event: DragEvent): void {
  const moving = movingSectionIds(categoryId, sectionId);
  draggingSection.value = { categoryId, sectionId };
  draggingSectionIds.value = moving;
  event.dataTransfer?.setData("text/plain", moving.join("\n"));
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
  if (!drag || draggingSectionIds.value.includes(sectionId)) {
    if (sectionDrop.value?.categoryId === categoryId && sectionDrop.value.sectionId === sectionId) {
      sectionDrop.value = null;
    }
    return;
  }
  const row = event.currentTarget;
  if (!(row instanceof HTMLElement)) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "move";
  }
  sectionFolderDrop.value = "";
  const bounds = row.getBoundingClientRect();
  const ratio = bounds.height === 0 ? 0.5 : (event.clientY - bounds.top) / bounds.height;
  const samePage = drag.categoryId === categoryId;
  const canNest = samePage && placeSectionDrop(sectionsOf(categoryId), draggingSectionIds.value, sectionId, "inside");
  const position = canNest && ratio > 0.28 && ratio < 0.72
    ? "inside"
    : ratio < 0.5 ? "before" : "after";
  sectionDrop.value = { categoryId, sectionId, position };
}

async function onSectionDrop(categoryId: string, sectionId: string, event: DragEvent): Promise<void> {
  event.preventDefault();
  event.stopPropagation();
  const drag = draggingSection.value;
  const moving = draggingSectionIds.value.slice();
  const hint = sectionDrop.value;
  draggingSection.value = null;
  draggingSectionIds.value = [];
  sectionDrop.value = null;
  sectionFolderDrop.value = "";
  if (!drag || moving.length === 0) {
    return;
  }
  const position = hint?.sectionId === sectionId ? hint.position : "before";
  if (drag.categoryId !== categoryId) {
    const edge = position === "after" ? "after" : "before";
    const ids = sectionFamily(drag.categoryId, moving);
    const index = sectionInsertIndex(sectionsOf(categoryId).map((section) => section.id), ids, sectionId, edge);
    if (index === null) {
      return;
    }
    const moved = await library.moveSections(drag.categoryId, categoryId, ids, index);
    if (moved && position === "inside") {
      const placed = placeSectionDrop(sectionsOf(categoryId), ids, sectionId, "inside");
      if (placed && nestSignature(placed) !== nestSignature(sectionsOf(categoryId))) {
        await library.arrangeSections(categoryId, placed);
      }
    }
    if (moved && !openIds.value.includes(categoryId)) {
      openIds.value = [...openIds.value, categoryId];
    }
    return;
  }
  const current = sectionsOf(categoryId);
  const placed = placeSectionDrop(current, moving, sectionId, position);
  if (!placed || nestSignature(placed) === nestSignature(current)) {
    return;
  }
  await library.arrangeSections(categoryId, placed);
}

async function onSectionDropOnFolder(over: LibraryCategory, event: DragEvent): Promise<void> {
  event.preventDefault();
  event.stopPropagation();
  const drag = draggingSection.value;
  const moving = draggingSectionIds.value.slice();
  draggingSection.value = null;
  draggingSectionIds.value = [];
  sectionDrop.value = null;
  sectionFolderDrop.value = "";
  if (!drag || drag.categoryId === over.id || moving.length === 0) {
    return;
  }
  const moved = await library.moveSections(drag.categoryId, over.id, sectionFamily(drag.categoryId, moving), sectionsOf(over.id).length);
  if (moved && !openIds.value.includes(over.id)) {
    openIds.value = [...openIds.value, over.id];
  }
}

function onSectionDragEnd(): void {
  draggingSection.value = null;
  draggingSectionIds.value = [];
  sectionDrop.value = null;
  sectionFolderDrop.value = "";
}

function onPointerDown(event: PointerEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  if (target.closest("[data-sidebar-resize]")) {
    return;
  }
  if (!target.closest("[data-folder-menu]")) {
    menuId.value = "";
  }
  if (!target.closest("[data-section-row]") && !target.closest("[data-section-selection]")) {
    clearSectionSelection();
  }
}

async function signOut(): Promise<void> {
  await session.logout();
  await router.push("/admin/login");
}

onMounted(async () => {
  document.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("resize", onViewportResize);
  await library.load();
  void library.loadOutlines();
  void refreshAccessCount();
  void refreshInboxCount();
  void refreshAssetNotes();
  if (openIds.value.length === 0) {
    openIds.value = roots.value.map((category) => category.id);
  }
});

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", onPointerDown);
  window.removeEventListener("resize", onViewportResize);
  window.removeEventListener("pointermove", onSidebarResizeMove, true);
  window.removeEventListener("pointerup", onSidebarResizeEnd, true);
  window.removeEventListener("pointercancel", onSidebarResizeEnd, true);
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
});
</script>

<template>
  <div
    class="min-h-screen bg-zinc-50 text-zinc-900"
    :style="{ '--admin-sidebar-width': sidebarWidth + 'px' }"
  >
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
      class="admin-sidebar relative z-30 flex w-full shrink-0 flex-col border-b border-zinc-200 bg-white md:sticky md:border-b-0 md:border-r"
      :class="assetBrowser ? 'md:top-0 md:h-screen' : 'md:top-16 md:h-[calc(100vh-4rem)]'"
      @keydown="onSectionKeydown"
    >
      <div
        class="group/resize absolute inset-y-0 -right-2.5 z-30 hidden w-5 cursor-col-resize touch-none md:block"
        data-sidebar-resize
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize menu"
        :aria-valuemin="adminSidebarMin"
        :aria-valuemax="adminSidebarMax"
        :aria-valuenow="sidebarWidth"
        tabindex="0"
        title="Drag to widen the menu. Double-click to reset."
        @pointerdown="onSidebarResizeStart"
        @keydown="onSidebarResizeKey"
        @dblclick="resetSidebarWidth"
      >
        <span
          class="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-transparent group-hover/resize:bg-mint group-focus-visible/resize:bg-mint"
          :class="sidebarResizing ? 'bg-mint' : ''"
        />
      </div>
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
        <router-link
          class="mt-2 flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium text-squid hover:bg-parsnip"
          to="/"
        >
          Hub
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
          :class="accessActive ? 'bg-mint font-semibold text-parsnip' : 'text-squid hover:bg-parsnip'"
          type="button"
          :aria-label="pendingAccess ? 'Access, ' + pendingAccess + ' waiting' : 'Access'"
          @click="openAccess"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M8 2.2a2.3 2.3 0 0 1 2.3 2.3v.7h.9a1.3 1.3 0 0 1 1.3 1.3v5.2a1.3 1.3 0 0 1-1.3 1.3H4.8a1.3 1.3 0 0 1-1.3-1.3V6.5a1.3 1.3 0 0 1 1.3-1.3h.9v-.7A2.3 2.3 0 0 1 8 2.2Z"
              stroke="currentColor"
              stroke-width="1.4"
            />
            <path
              d="M6.4 5.2h3.2v-.7a1.6 1.6 0 0 0-3.2 0v.7Z"
              stroke="currentColor"
              stroke-width="1.4"
            />
          </svg>
          <span class="min-w-0 flex-1">Access</span>
          <span
            v-if="pendingAccess"
            class="rounded-full bg-pea px-2 py-0.5 text-xs font-bold text-squid"
          >{{ pendingAccess > 9 ? "9+" : pendingAccess }}</span>
        </button>
        <button
          class="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left"
          :class="inboxActive ? 'bg-mint font-semibold text-parsnip' : 'text-squid hover:bg-parsnip'"
          type="button"
          :aria-label="inboxCount ? 'Tasks & Comments, ' + inboxCount + ' waiting' : 'Tasks & Comments'"
          @click="openInbox"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M3 3.2h10a1.2 1.2 0 0 1 1.2 1.2v7.2a1.2 1.2 0 0 1-1.2 1.2H3A1.2 1.2 0 0 1 1.8 11.6V4.4A1.2 1.2 0 0 1 3 3.2Z"
              stroke="currentColor"
              stroke-width="1.4"
            />
            <path
              d="M2.2 4.2 8 8.4l5.8-4.2"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linejoin="round"
            />
          </svg>
          <span class="min-w-0 flex-1">Tasks & Comments</span>
          <span
            v-if="inboxCount"
            class="rounded-full bg-pea px-2 py-0.5 text-xs font-bold text-squid"
          >{{ inboxCount > 9 ? "9+" : inboxCount }}</span>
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
          :class="deletedActive ? 'bg-mint font-semibold text-parsnip' : 'text-squid hover:bg-parsnip'"
          type="button"
          @click="openDeleted"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M6 2.5h4l.5 1H13v1.5H3V3.5h2.5l.5-1ZM4.5 6h1.2l.4 7h3.8l.4-7h1.2l-.5 8.2a1 1 0 0 1-1 .8H6a1 1 0 0 1-1-.8L4.5 6Z"
              fill="currentColor"
            />
          </svg>
          Deleted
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
          class="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left"
          :class="fillerActive ? 'bg-mint font-semibold text-parsnip' : 'text-squid hover:bg-parsnip'"
          type="button"
          @click="openFiller"
        >
          <svg
            class="h-4 w-4 shrink-0"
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
          Brand Manual Filler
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
          :class="[row.depth ? 'ml-7' : '', dropClass(row.category), draggingId === row.category.id ? 'opacity-40' : '', sectionFolderDrop === row.category.id ? 'bg-pea/50 ring-1 ring-mint' : '']"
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
              data-folder-rename
              @blur="onFolderRenameBlur"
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
            class="mb-1 select-none"
            :class="row.depth ? 'ml-12' : 'ml-9'"
          >
            <li
              v-if="sectionSelection(row.category.id).length"
              class="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-1 py-0.5"
              data-section-selection
            >
              <span class="text-xs font-medium text-zinc-500">{{ sectionSelection(row.category.id).length }} selected</span>
              <span class="flex items-center gap-0.5">
                <button
                  v-if="sectionSelection(row.category.id).length < sectionsOf(row.category.id).length"
                  class="rounded px-1 py-0.5 text-xs text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                  type="button"
                  @click="selectAllSections(row.category.id)"
                >
                  All
                </button>
                <button
                  class="rounded px-1 py-0.5 text-xs text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                  type="button"
                  @click="clearSectionSelection"
                >
                  Clear
                </button>
                <button
                  class="rounded px-1 py-0.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40"
                  type="button"
                  :disabled="duplicatingSection || sectionsOf(row.category.id).length + sectionSelection(row.category.id).length > 30"
                  @click="duplicateSections(row.category.id, sectionSelection(row.category.id))"
                >
                  Duplicate
                </button>
                <button
                  class="rounded px-1 py-0.5 text-xs font-medium text-red-700 hover:bg-red-50"
                  type="button"
                  @click="removeSelectedSections(row.category.id)"
                >
                  Delete
                </button>
              </span>
            </li>
            <li
              v-for="entry in sectionRows(sectionsOf(row.category.id))"
              :key="entry.section.id"
              class="group/section flex items-center rounded-lg"
              :class="[entry.depth ? 'ml-5' : '', sectionDropClass(row.category.id, entry.section.id), isSectionSelected(row.category.id, entry.section.id) ? 'bg-parsnip' : '']"
              data-section-row
              @dragover="onSectionDragOver(row.category.id, entry.section.id, $event)"
              @drop="onSectionDrop(row.category.id, entry.section.id, $event)"
            >
              <template v-for="section in [entry.section]" :key="section.id">
              <button
                class="grid h-7 w-6 shrink-0 place-items-center rounded"
                type="button"
                role="checkbox"
                :aria-checked="isSectionSelected(row.category.id, section.id)"
                :aria-label="'Select ' + section.title"
                title="Select"
                @click="toggleSection(row.category.id, section.id, $event)"
              >
                <span
                  class="grid h-3.5 w-3.5 place-items-center rounded border"
                  :class="isSectionSelected(row.category.id, section.id) ? 'border-squid bg-squid text-white' : 'border-zinc-300 bg-white'"
                >
                  <svg
                    v-if="isSectionSelected(row.category.id, section.id)"
                    class="h-2.5 w-2.5"
                    viewBox="0 0 12 12"
                    aria-hidden="true"
                  >
                    <path
                      d="M2.2 6.2 4.7 8.6 9.8 3.4"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </span>
              </button>
              <input
                v-if="editingSection?.categoryId === row.category.id && editingSection.sectionId === section.id"
                :ref="focusOnMount"
                v-model="sectionDraft"
                class="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm"
                maxlength="120"
                :aria-label="'Rename ' + section.title"
                data-section-rename
                @blur="onSectionRenameBlur"
                @click.stop
                @keydown.enter.prevent="saveSectionRename"
                @keydown.esc.prevent="cancelSectionRename"
              >
              <button
                v-else
                class="flex min-w-0 flex-1 items-center gap-1 rounded-lg px-2 py-1 text-left text-sm"
                :class="sectionActive(row.category.id, section.id) ? 'bg-pea font-semibold text-squid' : 'text-squid/80 hover:bg-parsnip'"
                type="button"
                :title="sectionNoteMark(section) ? section.title + ' · ' + sectionNoteMark(section)?.label : section.title"
                @click="onSectionClick(row.category.id, section.id, $event)"
                @dblclick.stop.prevent="startSectionRename(row.category.id, section)"
              >
                <span class="min-w-0 truncate">{{ section.title }}</span>
                <span
                  v-if="sectionNoteMark(section)"
                  class="shrink-0 text-[11px] font-semibold"
                  :class="sectionActive(row.category.id, section.id) ? 'text-squid' : 'text-zinc-500'"
                >{{ sectionNoteMark(section)?.label }}</span>
              </button>
              <button
                class="grid h-7 w-5 shrink-0 place-items-center rounded text-zinc-400 opacity-0 hover:text-zinc-800 focus:opacity-100 disabled:opacity-40 group-hover/section:opacity-100 group-focus-within/section:opacity-100"
                :class="sectionActive(row.category.id, section.id) || isSectionSelected(row.category.id, section.id) ? 'opacity-100' : ''"
                type="button"
                :disabled="duplicatingSection || sectionsOf(row.category.id).length >= 30"
                :aria-label="isSectionSelected(row.category.id, section.id) && sectionSelection(row.category.id).length > 1 ? 'Duplicate selected' : 'Duplicate ' + section.title"
                :title="isSectionSelected(row.category.id, section.id) && sectionSelection(row.category.id).length > 1 ? 'Duplicate selected' : 'Duplicate subcategory'"
                @click="duplicateSection(row.category.id, section)"
              >
                <svg
                  class="h-3.5 w-3.5"
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M6 1.5h6.5A1.5 1.5 0 0 1 14 3v7.5h-1.5V3.25a.25.25 0 0 0-.25-.25H6V1.5ZM2.5 4h7A1.5 1.5 0 0 1 11 5.5v7A1.5 1.5 0 0 1 9.5 14h-7A1.5 1.5 0 0 1 1 12.5v-7A1.5 1.5 0 0 1 2.5 4Z"
                    fill="currentColor"
                  />
                </svg>
              </button>
              <button
                class="grid h-7 w-5 shrink-0 place-items-center rounded text-zinc-400 opacity-0 hover:text-red-700 focus:opacity-100 group-hover/section:opacity-100 group-focus-within/section:opacity-100"
                :class="sectionActive(row.category.id, section.id) || isSectionSelected(row.category.id, section.id) ? 'opacity-100' : ''"
                type="button"
                :aria-label="isSectionSelected(row.category.id, section.id) && sectionSelection(row.category.id).length > 1 ? 'Remove selected' : 'Remove ' + section.title"
                :title="isSectionSelected(row.category.id, section.id) && sectionSelection(row.category.id).length > 1 ? 'Remove selected' : 'Remove subcategory'"
                @click="removeSection(row.category.id, section)"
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
              <button
                class="grid h-7 w-5 shrink-0 cursor-grab place-items-center text-zinc-400 active:cursor-grabbing"
                draggable="true"
                type="button"
                :aria-label="isSectionSelected(row.category.id, section.id) && sectionSelection(row.category.id).length > 1 ? 'Drag to move the selected subcategories' : 'Drag to move subcategory'"
                :title="isSectionSelected(row.category.id, section.id) && sectionSelection(row.category.id).length > 1 ? 'Drop onto the middle of a subcategory to make these subtitles' : 'Drop onto the middle of a subcategory to make this a subtitle'"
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
              </template>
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
  </div>
</template>
