<script setup lang="ts">
import { BRAND_GUIDELINE_PAGES, embedCode, filesForBlock, imagesForBlock, layoutBlocks, normalizeAssetLink, releaseSection, reorderWithinLevel, sectionArrangementKey, sectionParentId, sectionRows, sectionsInArrangement, type GuidelineBlock, type PictureDisplaySize } from "@tfhub/shared";
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from "vue";
import { useRoute } from "vue-router";
import { api, uploadFile } from "../../api";
import { noteCountMark, sumNoteCounts, type NoteCount } from "../../collaboration";
import AssetDate from "../../components/AssetDate.vue";
import FileNoteStatus from "../../components/FileNoteStatus.vue";
import ColorCombinationCard from "../../components/ColorCombinationCard.vue";
import FileGroupTabs from "../../components/FileGroupTabs.vue";
import FileKindMark from "../../components/FileKindMark.vue";
import ImageLightbox from "../../components/ImageLightbox.vue";
import LoadingSpinner from "../../components/LoadingSpinner.vue";
import PageNotes from "../../components/PageNotes.vue";
import PictureTile from "../../components/PictureTile.vue";
import PdfPreview from "../../components/PdfPreview.vue";
import RichText from "../../components/RichText.vue";
import RichTextEditor from "../../components/RichTextEditor.vue";
import SimplifiedToggle from "../../components/SimplifiedToggle.vue";
import SwatchStrip from "../../components/SwatchStrip.vue";
import { blockColumnClass } from "../../block-columns";
import { beginDownload, fileExtension, isPdfFile, openDownload, type DownloadFile } from "../../download";
import { archivePath, downloadExtensionLabel, packedFilePath, packedFiles, zipFileName, type PackedFile } from "../../pack";
import { ensureTypeTab, filesForTab, MAX_FILE_TABS, noteForTabName, retargetTabNote, shareTabNotes, TAB_NOTE_MAX, tabsForFiles, writeTabNote } from "../../file-groups";
import { inlineFileSrc, isPreviewImage, isPreviewVideo } from "../../file-url";
import { canAddSectionImage, copiedPictureDisplaySize, copiedPictureFile, onCopiedPicture, picturePasteFile, storeCopiedPicture } from "../../picture-clipboard";
import { pictureDropSlot, placePicture } from "../../picture-order";
import { pictureDisplaySize, pictureDisplaySizes, pictureSizeLabel, pictureSizeNote } from "../../picture-size";
import { duplicateSectionContent, renameSectionTitle } from "../../section-copy";
import { canPickLibraryAsset, libraryPickHaystack } from "../../library-pick";
import { omitRichBlocks } from "../../rich-text";
import { type WorkspaceMember } from "../../members";
import { useCategoriesStore } from "../../stores/categories";

type PageImage = { id: string; storageKey: string; originalName: string; contentType: string; blockId?: string; displaySize?: PictureDisplaySize };
type ColorValue = { label: string; value: string };
type FontStyle = { id: string; style: string; file: { originalName: string; contentType: string; sizeBytes: number } | null };
type PageFile = {
  id: string;
  storageKey?: string;
  assetId?: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  colors: ColorValue[];
  styles: string[];
  groupId?: string;
  blockId?: string;
};
type PageGroup = { id: string; name: string; note?: string };
type ColorCombinationLink = { categoryId: string; id: string; label: string; note: string; colorIds: string[] };
type LibraryAsset = {
  id: string;
  name: string;
  createdAt?: string;
  tags: string[];
  colors?: ColorValue[];
  fonts?: FontStyle[];
  downloads?: { id: string; name: string; href?: string | null; file: { originalName: string; contentType: string; sizeBytes: number } | null }[];
  pack?: boolean;
  palette?: { role: "group"; memberIds: string[] } | { role: "member"; groupId: string } | null;
  combination?: ColorCombinationLink | null;
  categoryId?: string | null;
  file: { originalName: string; contentType: string; sizeBytes: number } | null;
  link?: string | null;
};

const COLOR_LABELS = ["HEX", "RGB", "CMYK", "Pantone", "RAL"];
const COLOR_ORDER = ["hex", "rgb", "cmyk", "pantone", "ral"];
const FONT_STYLES = ["Thin", "Extra Light", "Light", "Regular", "Italic", "Medium", "Semibold", "Semibold Italic", "Bold", "Bold Italic", "Extra Bold", "Black"];
type ColorCombination = {
  id: string;
  label: string;
  note: string;
  colorIds: string[];
};
type PageBlock = GuidelineBlock;
type PageSection = {
  id: string;
  title: string;
  kind: "files" | "text" | "combinations";
  body: string;
  images: PageImage[];
  files: PageFile[];
  combinations: ColorCombination[];
  groups: PageGroup[];
  blocks: PageBlock[];
  parentId?: string;
};
type PageDocument = { intro: string; sections: PageSection[] };

const props = withDefaults(defineProps<{
  folderId: string;
  folderName: string;
  simplifiedVersions?: { id: string; name: string }[];
  simplifiedVersionId?: string;
  simplifiedAssetIds?: string[];
  simplifiedReady?: boolean;
}>(), {
  simplifiedVersions: () => [],
  simplifiedVersionId: "",
  simplifiedAssetIds: () => [],
  simplifiedReady: false,
});
const emit = defineEmits<{
  preview: [value: boolean];
  created: [];
  editing: [value: boolean];
  pageAssets: [ids: string[]];
  pageSections: [sections: { id: string; title: string; assetIds: string[]; parentId?: string }[]];
  simplifiedChange: [assetId: string, include: boolean];
  simplifiedPick: [versionId: string];
}>();
const route = useRoute();
const folders = useCategoriesStore();

const error = ref("");
const editing = ref(false);
const previewing = ref(false);
const saving = ref(false);
const savedInPlace = ref(false);
let savedNoticeTimer = 0;
const clearing = ref(false);
const renaming = ref(false);
const nameDraft = ref("");
let savingName = false;
const draft = ref<PageDocument>(blankPage());
const notesOpen = ref(false);
const notesFocusId = ref("");
const assetNoteCounts = inject<Ref<Record<string, NoteCount>>>("assetNoteCounts", ref({}));
const placeNoteCounts = inject<Ref<Record<string, NoteCount>>>("placeNoteCounts", ref({}));
const members = inject<Ref<WorkspaceMember[]>>("workspaceMembers", ref([]));
const noteCountsReady = inject<Ref<boolean>>("noteCountsReady", ref(false));

function collectedNoteCount(section: PageSection): NoteCount {
  const seen = new Set<string>();
  const parts: (NoteCount | undefined)[] = [placeNoteCounts.value[section.id]];
  for (const file of section.files) {
    if (!file.assetId || seen.has(file.assetId)) {
      continue;
    }
    seen.add(file.assetId);
    parts.push(assetNoteCounts.value[file.assetId]);
  }
  return sumNoteCounts(parts);
}

function sectionNoteMark(section: PageSection): { label: string; task: boolean } | null {
  return noteCountMark(collectedNoteCount(section));
}

const pageNoteMark = computed(() => {
  const seen = new Set<string>();
  const parts: (NoteCount | undefined)[] = [placeNoteCounts.value[props.folderId]];
  for (const section of draft.value.sections) {
    parts.push(placeNoteCounts.value[section.id]);
    for (const file of section.files) {
      if (!file.assetId || seen.has(file.assetId)) {
        continue;
      }
      seen.add(file.assetId);
      parts.push(assetNoteCounts.value[file.assetId]);
    }
  }
  return noteCountMark(sumNoteCounts(parts));
});

const noteSections = computed(() => draft.value.sections.map((section) => ({
  id: section.id,
  title: section.title,
  parentId: section.parentId,
  assetIds: [...new Set(section.files.flatMap((file) => (file.assetId ? [file.assetId] : [])))],
  noteLabel: sectionNoteMark(section)?.label ?? "",
})));

function openNotes(sectionId = ""): void {
  notesFocusId.value = sectionId;
  notesOpen.value = true;
}

function closeNotes(): void {
  notesOpen.value = false;
  notesFocusId.value = "";
}
const noteSectionId = computed(() => (typeof route.query.section === "string" ? route.query.section : ""));
const noteHighlightId = computed(() => (typeof route.query.note === "string" ? route.query.note : ""));
const saved = ref<PageDocument | null>(null);
const storedArrangement = ref("");
let pageEpoch = 0;
let savingWaiters: (() => void)[] = [];
const removedOnPage = new Set<string>();
const pickerSectionId = ref("");
const pickerBlockId = ref("");
const library = ref<LibraryAsset[]>([]);
const libraryQuery = ref("");
const libraryLoading = ref(false);
const linkDraft = ref("https://");
const linkName = ref("");
const linkError = ref("");
const savingLink = ref(false);
const outsideCombinations = ref<Array<ColorCombination & { source: string }>>([]);
const openFile = ref<PageFile | null>(null);
const duplicatingAsset = ref(false);
const deletingAsset = ref(false);
const dialogError = ref("");
const gallery = ref<{ images: PageImage[]; index: number } | null>(null);
const copiedKey = ref("");
const draggedImage = ref<{ sectionId: string; imageId: string } | null>(null);
const pictureOrderDrop = ref<{ sectionId: string; blockId: string; imageId: string; position: "before" | "after" } | null>(null);
const dropTargetId = ref("");
const draggedBlock = ref<{ sectionId: string; blockId: string } | null>(null);
const draggedFile = ref<{ sectionId: string; fileId: string; fileIds: string[] } | null>(null);
const selectedFileIds = ref<string[]>([]);
const renamingFileId = ref("");
const renamingFileDraft = ref("");
let selectionAnchor = "";
let renameLocked = false;
const blockDrop = ref<{ sectionId: string; blockId: string; position: "before" | "after" } | null>(null);
let draggedBlockEl: HTMLElement | null = null;
let draggedFileEl: HTMLElement | null = null;
let draggedImageEl: HTMLElement | null = null;
const draggedSectionId = ref("");
const sectionDropId = ref("");
const sectionDescriptionOpen = ref(false);
const pictureDropId = ref("");
const pictureHoverId = ref("");
const pictureHoverBlockId = ref("");
const pictureBusyId = ref("");
const copiedPictureName = ref(copiedPictureFile()?.name ?? "");
const copyingImageId = ref("");
const copiedImageId = ref("");
let copiedImageTimer = 0;
let stopCopiedPicture = (): void => {};
const pictureSizeQueue = ref<{ sectionId: string; imageId: string }[]>([]);
const pictureSizeChoice = ref<PictureDisplaySize>("large");
const pictureSizeSaving = ref(false);
const pictureSizeTotal = ref(0);
const pictureSizeStep = ref(1);
const pictureSizeDialog = ref<HTMLElement | null>(null);
const assetDropId = ref("");
const assetHoverId = ref("");
const assetHoverBlockId = ref("");
const assetBusyId = ref("");
const assetGroupTab = ref<Record<string, string>>({});
const viewGroupTab = ref<Record<string, string>>({});
const namingGroupId = ref("");
const namingGroupBackup = ref("");
const coverPicker = ref(false);
const coverError = ref("");
const coverBusy = ref(false);
const coverVersion = ref(0);
const coverInput = ref<HTMLInputElement | null>(null);
const PICTURE_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/gif", "image/webp", "video/mp4", "video/quicktime", "video/mov", "video/x-quicktime"]);
const PICTURE_ACCEPT = "image/png,image/jpeg,image/gif,image/webp,video/mp4,video/quicktime,.mp4,.mov";

watch(previewing, (value) => {
  emit("preview", value);
  if (!value) {
    openFile.value = null;
    gallery.value = null;
  }
});

watch(editing, (value) => {
  emit("editing", value);
});

const pickerAssets = computed(() => {
  const section = draft.value.sections.find((item) => item.id === pickerSectionId.value);
  const chosen = new Set((section?.files ?? []).flatMap((file) => (file.assetId ? [file.assetId] : [])));
  const query = libraryQuery.value.trim().toLowerCase();
  return library.value.filter((asset) => {
    if (!canPickLibraryAsset(asset) || chosen.has(asset.id)) {
      return false;
    }
    if (!query) {
      return true;
    }
    const names = asset.combination ? resolvedColors(asset.combination).map((color) => color.name) : [];
    return libraryPickHaystack(asset, names).includes(query);
  }).sort((left, right) => {
    const leftHidden = left.tags.includes("download") ? 1 : 0;
    const rightHidden = right.tags.includes("download") ? 1 : 0;
    if (leftHidden !== rightHidden) {
      return leftHidden - rightHidden;
    }
    return left.name.localeCompare(right.name);
  });
});

watch(() => props.folderId, () => {
  removedOnPage.clear();
  editing.value = false;
  previewing.value = false;
  renaming.value = false;
  nameDraft.value = "";
  pickerSectionId.value = "";
  selectedFileIds.value = [];
  selectionAnchor = "";
  renamingFileId.value = "";
  bindPage();
  void loadPage();
});

watch(() => folders.pageRevision, () => {
  editing.value = false;
  previewing.value = false;
  void loadPage();
});

watch(
  () => props.folderId + "\0" + (folders.outlines[props.folderId] ?? []).map((section) => section.id + (section.parentId ? ">" + section.parentId : "")).join("\n"),
  (next, prev) => {
    const split = (value: string): { folderId: string; links: { id: string; parentId: string }[] } => {
      const mark = value.indexOf("\0");
      const order = mark >= 0 ? value.slice(mark + 1) : value;
      const links = order
        ? order.split("\n").map((item) => {
          const cut = item.indexOf(">");
          return cut < 0 ? { id: item, parentId: "" } : { id: item.slice(0, cut), parentId: item.slice(cut + 1) };
        })
        : [];
      return { folderId: mark >= 0 ? value.slice(0, mark) : props.folderId, links };
    };
    const currentKey = split(next);
    const previousKey = prev ? split(prev) : null;
    if (!previousKey || previousKey.folderId !== currentKey.folderId) {
      return;
    }
    const ids = currentKey.links.map((link) => link.id);
    const current = draft.value.sections.map((section) => section.id);
    if (ids.length !== current.length || !ids.every((id) => current.includes(id))) {
      return;
    }
    const draftKey = draft.value.sections.map((section) => section.id + (section.parentId ? ">" + section.parentId : "")).join("\n");
    const nextKey = currentKey.links.map((link) => link.id + (link.parentId ? ">" + link.parentId : "")).join("\n");
    if (draftKey === nextKey) {
      return;
    }
    const byId = new Map(draft.value.sections.map((section) => [section.id, section]));
    draft.value.sections = currentKey.links.flatMap((link) => {
      const section = byId.get(link.id);
      if (!section) {
        return [];
      }
      if (link.parentId) {
        section.parentId = link.parentId;
      } else {
        delete section.parentId;
      }
      return [section];
    });
    syncSavedArrangement();
  },
);

watch(() => folders.removedSection, (event) => {
  if (!event || event.categoryId !== props.folderId) {
    return;
  }
  noteRemoved(event.sectionIds);
});

watch(() => props.folderName, () => {
  if (!saved.value && !editing.value) {
    adoptPage(normalize(copyPage(startingPage())));
  }
});

onMounted(() => {
  bindPage();
  void loadPage();
  void loadLibrary();
  stopCopiedPicture = onCopiedPicture(() => {
    copiedPictureName.value = copiedPictureFile()?.name ?? "";
  });
  window.addEventListener("paste", onWindowPaste);
  window.addEventListener("keydown", onPreviewKey);
});

onBeforeUnmount(() => {
  detachPage();
  stopCopiedPicture();
  window.clearTimeout(savedNoticeTimer);
  window.clearTimeout(copiedImageTimer);
  window.removeEventListener("paste", onWindowPaste);
  window.removeEventListener("keydown", onPreviewKey);
  emit("editing", false);
});

const colorAssets = computed(() => library.value.filter((asset) => asset.palette?.role !== "group" && hexOf(asset)));

const colorChoices = computed(() => {
  const byName = new Map<string, LibraryAsset>();
  for (const asset of colorAssets.value) {
    const key = colorName(asset).toLowerCase();
    const current = byName.get(key);
    if (!current || (!current.file && asset.file)) {
      byName.set(key, asset);
    }
  }
  return [...byName.values()].sort((left, right) => colorName(left).localeCompare(colorName(right)));
});

const folderKind = computed(() => {
  const name = props.folderName.trim().toLowerCase();
  if (name === "color" || name === "colors" || name === "colour" || name === "colours") {
    return "color";
  }
  if (name === "typography" || name === "type" || name === "typo" || name.startsWith("typograph")) {
    return "type";
  }
  return "";
});

function copyPage(page: PageDocument): PageDocument {
  return JSON.parse(JSON.stringify(page)) as PageDocument;
}

function section(id: string, title: string, kind: PageSection["kind"], body = ""): PageSection {
  const next: PageSection = { id, title, kind, body, images: [], files: [], combinations: [], groups: [], blocks: [] };
  next.blocks = layoutBlocks(next);
  return next;
}

function blankPage(): PageDocument {
  return { intro: "", sections: [] };
}

function hasIntro(value: string): boolean {
  return value.replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").trim().length > 0;
}

function withoutRemoved<T extends { id: string }>(sections: T[]): T[] {
  if (removedOnPage.size === 0) {
    return sections;
  }
  const next = sections.filter((section) => !removedOnPage.has(section.id));
  return next.length === sections.length ? sections : next;
}

function noteRemoved(ids: string[]): void {
  for (const id of ids) {
    if (id) {
      removedOnPage.add(id);
    }
  }
  for (const section of draft.value.sections) {
    if (section.parentId && removedOnPage.has(section.parentId)) {
      delete section.parentId;
    }
  }
  const next = withoutRemoved(draft.value.sections);
  if (next !== draft.value.sections) {
    draft.value.sections = next;
  }
  if (pickerSectionId.value && removedOnPage.has(pickerSectionId.value)) {
    pickerSectionId.value = "";
  }
  if (saved.value) {
    const nextSaved = withoutRemoved(saved.value.sections);
    if (nextSaved !== saved.value.sections) {
      saved.value = { ...saved.value, sections: nextSaved };
    }
  }
  publishOutline();
  storedArrangement.value = sectionArrangementKey(draft.value.sections);
}

function adoptPage(page: PageDocument): void {
  const sections = withoutRemoved(page.sections);
  const next = sections === page.sections ? page : { ...page, sections };
  draft.value = next;
  sectionDescriptionOpen.value = hasIntro(next.intro);
}

function startingPage(): PageDocument {
  const branded = BRAND_GUIDELINE_PAGES[props.folderName];
  return branded ? copyPage(branded as unknown as PageDocument) : blankPage();
}

function normalize(page: PageDocument): PageDocument {
  const built = (page.sections ?? []).map((item) => {
      const kind = item.kind === "files" || item.kind === "combinations" ? item.kind : "text";
      const next: PageSection = {
        id: item.id,
        title: item.title ?? "",
        kind,
        body: item.body ?? "",
        images: item.images ?? [],
        combinations: (item.combinations ?? []).map((combo) => ({
          id: combo.id,
          label: combo.label ?? "",
          note: combo.note ?? "",
          colorIds: [...(combo.colorIds ?? [])],
        })),
        files: (item.files ?? []).map((file) => ({
          id: file.id,
          ...(file.storageKey ? { storageKey: file.storageKey } : {}),
          ...(file.assetId ? { assetId: file.assetId } : {}),
          originalName: file.originalName,
          contentType: file.contentType,
          sizeBytes: file.sizeBytes,
          colors: file.colors ?? [],
          styles: file.styles ?? [],
          ...(file.groupId ? { groupId: file.groupId } : {}),
          ...(file.blockId ? { blockId: file.blockId } : {}),
        })),
        groups: (item.groups ?? [])
          .filter((group) => group?.id)
          .map((group) => {
            const note = (group.note ?? "").trim().slice(0, TAB_NOTE_MAX);
            return note
              ? { id: group.id, name: group.name ?? "", note }
              : { id: group.id, name: group.name ?? "" };
          })
          .slice(0, 40),
        blocks: [],
      };
      next.blocks = layoutBlocks({ ...next, blocks: item.blocks });
      anchorAssetFiles(next);
      if (item.parentId) {
        next.parentId = item.parentId;
      }
      return next;
    });
  for (const section of built) {
    const parentId = sectionParentId(built, section.id);
    if (parentId) {
      section.parentId = parentId;
    } else {
      delete section.parentId;
    }
  }
  shareTabNotes(built);
  return {
    intro: page.intro ?? "",
    sections: sectionRows(built).map((row) => row.section),
  };
}

const pageAssetIds = computed(() => [
  ...new Set(draft.value.sections.flatMap((section) => section.files.flatMap((file) => (file.assetId ? [file.assetId] : [])))),
]);

watch(pageAssetIds, (ids) => {
  emit("pageAssets", ids);
}, { immediate: true });

const pageSections = computed(() => draft.value.sections.map((section) => {
  const parentId = sectionParentId(draft.value.sections, section.id);
  return {
    id: section.id,
    title: section.title.trim() || "Untitled",
    assetIds: [...new Set(section.files.flatMap((file) => (file.assetId ? [file.assetId] : [])))],
    ...(parentId ? { parentId } : {}),
  };
}));

const arrangedSections = computed(() => sectionRows(draft.value.sections).map((row) => row.section));

function isSubtitle(item: PageSection): boolean {
  return sectionParentId(draft.value.sections, item.id) !== "";
}

watch(noteHighlightId, (note) => {
  if (note && !previewing.value) {
    notesOpen.value = true;
  }
}, { immediate: true });

watch(previewing, (value) => {
  if (value) {
    notesOpen.value = false;
  }
});

watch(pageSections, (sections) => {
  emit("pageSections", sections);
}, { immediate: true });

let pageLoad: Promise<void> = Promise.resolve();
let detachPage = () => {};

function bindPage(): void {
  detachPage();
  detachPage = folders.attachPage(props.folderId, {
    duplicateSections: duplicateFromSidebar,
    exportSections,
    receiveSections,
    renameSection: renameFromSidebar,
    arrangeSections: arrangeFromSidebar,
  });
}

function loadPage(): Promise<void> {
  const folderId = props.folderId;
  const epoch = pageEpoch;
  const run = (async () => {
    try {
      const page = await api<{ document: PageDocument | null }>("/api/admin/categories/" + folderId + "/page");
      if (epoch !== pageEpoch || folderId !== props.folderId) {
        return;
      }
      saved.value = page.document ? normalize(page.document) : null;
      adoptPage(normalize(copyPage(saved.value ?? startingPage())));
      storedArrangement.value = sectionArrangementKey(draft.value.sections);
      publishOutline();
      await revealSection();
      emit("created");
    } catch (caught) {
      if (folderId === props.folderId) {
        error.value = caught instanceof Error ? caught.message : "The page could not be loaded.";
      }
    }
  })();
  pageLoad = run;
  return run;
}

function finishSaving(): void {
  saving.value = false;
  const waiters = savingWaiters;
  savingWaiters = [];
  for (const resolve of waiters) {
    resolve();
  }
}

function waitUntilSaved(): Promise<void> {
  if (!saving.value) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    savingWaiters.push(resolve);
  });
}

function syncSavedArrangement(): void {
  if (!saved.value) {
    return;
  }
  const next = sectionsInArrangement(saved.value.sections, draft.value.sections);
  if (!next) {
    return;
  }
  saved.value = { ...saved.value, sections: next };
}

async function writeArrangementNow(folderId: string): Promise<boolean> {
  const base = saved.value;
  const arranged = base ? sectionsInArrangement(base.sections, draft.value.sections) : null;
  if (!base || !arranged) {
    return false;
  }
  if (sectionArrangementKey(arranged) === storedArrangement.value) {
    return true;
  }
  const response = await api<{ document: PageDocument }>("/api/admin/categories/" + folderId + "/page", {
    method: "PUT",
    body: JSON.stringify(cleanPage({ ...base, sections: arranged })),
  });
  if (folderId !== props.folderId) {
    return true;
  }
  const document = normalize(response.document);
  saved.value = document;
  storedArrangement.value = sectionArrangementKey(document.sections);
  const aligned = sectionsInArrangement(draft.value.sections, document.sections);
  if (aligned && sectionArrangementKey(aligned) !== sectionArrangementKey(draft.value.sections)) {
    draft.value.sections = aligned;
    syncSavedArrangement();
    publishOutline();
  }
  return true;
}

async function persistArrangement(): Promise<boolean> {
  const folderId = props.folderId;
  await waitUntilSaved();
  if (folderId !== props.folderId) {
    return true;
  }
  if (sectionArrangementKey(draft.value.sections) === storedArrangement.value) {
    return true;
  }
  if (!saved.value || !sectionsInArrangement(saved.value.sections, draft.value.sections)) {
    await persist(false);
    return folderId === props.folderId && error.value === "";
  }
  saving.value = true;
  error.value = "";
  try {
    let guard = 0;
    while (guard < 3 && sectionArrangementKey(draft.value.sections) !== storedArrangement.value) {
      guard += 1;
      const wrote = await writeArrangementNow(folderId);
      if (!wrote) {
        return false;
      }
    }
    return true;
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The page could not be saved.";
    return false;
  } finally {
    finishSaving();
  }
}

async function commitArrangement(previous: PageSection[]): Promise<boolean> {
  const folderId = props.folderId;
  syncSavedArrangement();
  publishOutline();
  pageEpoch += 1;
  const ok = await persistArrangement();
  if (!ok && folderId === props.folderId) {
    draft.value.sections = previous;
    syncSavedArrangement();
    publishOutline();
    storedArrangement.value = sectionArrangementKey(draft.value.sections);
  }
  return ok || folderId !== props.folderId;
}

async function arrangeFromSidebar(placed: { id: string; parentId?: string }[]): Promise<"done" | "missing" | "failed"> {
  await pageLoad;
  if (saving.value) {
    error.value = "The page is still saving.";
    return "failed";
  }
  const next = sectionsInArrangement(draft.value.sections, placed);
  if (!next) {
    return "missing";
  }
  if (sectionArrangementKey(next) === sectionArrangementKey(draft.value.sections)) {
    return "done";
  }
  const previous = draft.value.sections.map((section) => ({ ...section }));
  draft.value.sections = next;
  const ok = await commitArrangement(previous);
  return ok ? "done" : "failed";
}

async function exportSections(sectionIds: string[]): Promise<PageSection[] | "missing" | "failed"> {
  await pageLoad;
  if (saving.value) {
    error.value = "The page is still saving.";
    return "failed";
  }
  const wanted = new Set(sectionIds);
  const taken = draft.value.sections.filter((section) => wanted.has(section.id));
  if (taken.length === 0) {
    return "missing";
  }
  return JSON.parse(JSON.stringify(taken)) as PageSection[];
}

async function receiveSections(sections: unknown[], index: number): Promise<"done" | "failed"> {
  await pageLoad;
  if (saving.value) {
    error.value = "The page is still saving.";
    return "failed";
  }
  const incoming = normalize({ intro: "", sections: sections as PageSection[] }).sections;
  const existing = new Set(draft.value.sections.map((section) => section.id));
  const fresh = incoming.filter((section) => !existing.has(section.id));
  if (draft.value.sections.length + fresh.length > 30) {
    error.value = "This page already has 30 subcategories.";
    return "failed";
  }
  const next = draft.value.sections.slice();
  next.splice(Math.max(0, Math.min(index, next.length)), 0, ...fresh);
  draft.value.sections = next;
  for (const section of fresh) {
    removedOnPage.delete(section.id);
  }
  publishOutline();
  const first = fresh[0];
  if (first) {
    revealSectionCard(first.id);
  }
  return "done";
}

async function renameFromSidebar(sectionId: string, title: string): Promise<"done" | "missing" | "failed"> {
  await pageLoad;
  if (saving.value) {
    error.value = "The page is still saving.";
    return "failed";
  }
  const index = draft.value.sections.findIndex((item) => item.id === sectionId);
  const previous = draft.value.sections[index];
  if (!previous) {
    return "missing";
  }
  const next = title.trim().slice(0, 120);
  if (!next || next === previous.title.trim()) {
    return "done";
  }
  draft.value.sections[index] = renameSectionTitle(previous, next);
  publishOutline();
  await persist(false);
  if (error.value) {
    const current = draft.value.sections[index];
    if (current?.id === sectionId) {
      draft.value.sections[index] = previous;
      publishOutline();
    }
    return "failed";
  }
  return "done";
}

async function duplicateFromSidebar(sectionIds: string[]): Promise<"done" | "missing" | "failed"> {
  await pageLoad;
  if (saving.value) {
    error.value = "The page is still saving.";
    return "failed";
  }
  const ordered = draft.value.sections.map((section) => section.id).filter((id) => sectionIds.includes(id));
  if (ordered.length !== sectionIds.length) {
    return "missing";
  }
  if (draft.value.sections.length + ordered.length > 30) {
    error.value = "This page already has 30 subcategories.";
    return "failed";
  }
  const copies: string[] = [];
  for (const id of ordered) {
    const index = draft.value.sections.findIndex((section) => section.id === id);
    const source = draft.value.sections[index];
    if (!source) {
      return "missing";
    }
    const copy = duplicateSectionContent(source);
    draft.value.sections.splice(index + 1, 0, copy);
    copies.push(copy.id);
  }
  publishOutline();
  await persist(false);
  if (error.value) {
    return "failed";
  }
  const created = copies[0];
  if (created) {
    revealSectionCard(created);
  }
  return "done";
}

async function revealSection(): Promise<void> {
  const section = route.query.section;
  if (typeof section !== "string" || !section) {
    return;
  }
  await nextTick();
  document.getElementById("section-" + section)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

watch(() => route.query.section, () => {
  void revealSection();
});

function togglePreview(): void {
  previewing.value = !previewing.value;
  if (previewing.value) {
    editing.value = false;
  }
}

function scrollToAssets(): void {
  document.getElementById("folder-assets")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function focusName(element: unknown): void {
  if (element instanceof HTMLInputElement) {
    element.focus();
    element.select();
  }
}

function startRename(): void {
  if (previewing.value || editing.value) {
    return;
  }
  error.value = "";
  nameDraft.value = props.folderName;
  renaming.value = true;
}

function cancelRename(): void {
  renaming.value = false;
}

async function commitName(nextRaw: string): Promise<boolean> {
  const next = nextRaw.trim();
  if (!next) {
    error.value = "The page needs a name.";
    return false;
  }
  if (next.length > 80) {
    error.value = "Page names can be up to 80 characters.";
    return false;
  }
  if (next === props.folderName) {
    return true;
  }
  const renamed = await folders.rename(props.folderId, next);
  if (!renamed) {
    error.value = folders.error || "The page name could not be saved.";
    return false;
  }
  return true;
}

async function saveRename(): Promise<void> {
  if (!renaming.value || savingName) {
    return;
  }
  const next = nameDraft.value;
  savingName = true;
  renaming.value = false;
  try {
    const renamed = await commitName(next);
    if (!renamed) {
      nameDraft.value = next;
      renaming.value = true;
    }
  } finally {
    savingName = false;
  }
}

async function openEditor(): Promise<void> {
  previewing.value = false;
  renaming.value = false;
  if (!savingName) {
    nameDraft.value = props.folderName;
  }
  editing.value = true;
  adoptPage(normalize(copyPage(saved.value ?? startingPage())));
  publishOutline();
  if (folderKind.value === "color") {
    await loadLibrary();
    hydratedColorFiles.clear();
    for (const section of draft.value.sections) {
      for (const file of section.files) {
        ensureFileColors(file);
      }
    }
  }
  void loadOutsideCombinations();
}

function addSection(kind: PageSection["kind"]): void {
  if (!canAddSection()) {
    return;
  }
  const title = kind === "files" ? "New files" : kind === "combinations" ? "Color combinations" : "New explanation";
  draft.value.sections.push(section(crypto.randomUUID(), title, kind));
  publishOutline();
}

function addCombination(item: PageSection): void {
  item.combinations.push({
    id: crypto.randomUUID(),
    label: "Combination " + (item.combinations.length + 1),
    note: "",
    colorIds: [],
  });
}

function removeCombination(item: PageSection, id: string): void {
  const combo = item.combinations.find((entry) => entry.id === id);
  const label = combo?.label.trim() || "this combination";
  if (!window.confirm('Delete "' + label + '"? This cannot be undone.')) {
    return;
  }
  item.combinations = item.combinations.filter((entry) => entry.id !== id);
}

function addSectionDescription(): void {
  sectionDescriptionOpen.value = true;
}

function removeSectionDescription(): void {
  if (hasIntro(draft.value.intro) && !window.confirm("Delete the section description? This cannot be undone.")) {
    return;
  }
  draft.value.intro = "";
  sectionDescriptionOpen.value = false;
}

function removeSection(id: string): void {
  const item = draft.value.sections.find((section) => section.id === id);
  const noun = item && isSubtitle(item) ? "subtitle" : "subcategory";
  const title = item?.title.trim() || "this " + noun;
  if (!window.confirm('Delete "' + title + '"? This cannot be undone.')) {
    return;
  }
  for (const section of draft.value.sections) {
    if (section.parentId === id) {
      delete section.parentId;
    }
  }
  draft.value.sections = draft.value.sections.filter((section) => section.id !== id);
  publishOutline();
}

function emptySection(): PageSection {
  return {
    id: crypto.randomUUID(),
    title: "",
    kind: "text",
    body: "",
    images: [],
    files: [],
    combinations: [],
    groups: [],
    blocks: [
      { id: crypto.randomUUID(), type: "title", body: "" },
      { id: crypto.randomUUID(), type: "text", body: "" },
    ],
  };
}

function canAddSection(): boolean {
  if (draft.value.sections.length >= 30) {
    error.value = "This page already has 30 subcategories.";
    return false;
  }
  error.value = "";
  return true;
}

function insertEmptySection(before: number | string): void {
  if (!canAddSection()) {
    return;
  }
  const index = typeof before === "number" ? before : draft.value.sections.findIndex((item) => item.id === before);
  if (index < 0) {
    return;
  }
  const created = emptySection();
  draft.value.sections.splice(index, 0, created);
  publishOutline();
  revealSectionCard(created.id);
}

function addSubtitle(parentId: string): void {
  if (!canAddSection()) {
    return;
  }
  const parentIndex = draft.value.sections.findIndex((item) => item.id === parentId);
  if (parentIndex < 0) {
    return;
  }
  let last = parentIndex;
  draft.value.sections.forEach((item, index) => {
    if (sectionParentId(draft.value.sections, item.id) === parentId) {
      last = index;
    }
  });
  const created = emptySection();
  created.parentId = parentId;
  draft.value.sections.splice(last + 1, 0, created);
  publishOutline();
  revealSectionCard(created.id);
}

function makeSubcategory(id: string): void {
  const previous = draft.value.sections.map((section) => ({ ...section }));
  const next = releaseSection(draft.value.sections, id);
  if (!next) {
    return;
  }
  draft.value.sections = next;
  void commitArrangement(previous);
}

function duplicateSection(id: string): void {
  const index = draft.value.sections.findIndex((item) => item.id === id);
  const source = draft.value.sections[index];
  if (!source || !canAddSection()) {
    return;
  }
  const copy = duplicateSectionContent(source);
  draft.value.sections.splice(index + 1, 0, copy);
  draft.value.sections = sectionRows(draft.value.sections).map((row) => row.section);
  publishOutline();
  revealSectionCard(copy.id);
}

function revealSectionCard(id: string): void {
  void nextTick(() => {
    const card = document.getElementById("section-" + id);
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
    const title = card?.querySelector("input");
    if (title instanceof HTMLInputElement) {
      title.focus();
      title.select();
    }
  });
}

function publishOutline(): void {
  folders.setOutline(
    props.folderId,
    draft.value.sections.map((section) => {
      const parentId = sectionParentId(draft.value.sections, section.id);
      return {
        id: section.id,
        title: section.title.trim() || "Untitled",
        assetIds: section.files.flatMap((file) => (file.assetId ? [file.assetId] : [])),
        ...(parentId ? { parentId } : {}),
      };
    }),
  );
}

function startSectionDrag(sectionId: string, event: DragEvent): void {
  draggedSectionId.value = sectionId;
  event.dataTransfer?.setData("text/plain", sectionId);
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
  }
  const handle = event.currentTarget;
  const card = handle instanceof HTMLElement ? handle.closest("article") : null;
  if (card instanceof HTMLElement && event.dataTransfer) {
    event.dataTransfer.setDragImage(card, 28, 28);
  }
}

function endSectionDrag(): void {
  draggedSectionId.value = "";
  sectionDropId.value = "";
}

function allowSectionDrop(sectionId: string, event: DragEvent): void {
  if (draggedImage.value) {
    return;
  }
  if (draggedBlock.value?.sectionId === sectionId || draggedFile.value?.sectionId === sectionId) {
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
    placeBlockGap(sectionId, event);
    return;
  }
  if (!draggedSectionId.value || draggedSectionId.value === sectionId) {
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "move";
  }
  sectionDropId.value = sectionId;
}

function dropSection(sectionId: string, event: DragEvent): void {
  if (draggedFile.value?.sectionId === sectionId) {
    event.preventDefault();
    const section = draft.value.sections.find((item) => item.id === sectionId);
    if (section) {
      finishFileMove(section);
    } else {
      draggedFile.value = null;
      blockDrop.value = null;
    }
    return;
  }
  if (draggedBlock.value?.sectionId === sectionId) {
    event.preventDefault();
    const section = draft.value.sections.find((item) => item.id === sectionId);
    if (section) {
      finishBlockMove(section);
    } else {
      draggedBlock.value = null;
      blockDrop.value = null;
    }
    return;
  }
  event.preventDefault();
  const fromId = draggedSectionId.value;
  draggedSectionId.value = "";
  sectionDropId.value = "";
  if (!fromId || fromId === sectionId) {
    return;
  }
  const previous = draft.value.sections.map((section) => ({ ...section }));
  const next = reorderWithinLevel(draft.value.sections, fromId, sectionId);
  if (!next) {
    return;
  }
  draft.value.sections = next;
  void commitArrangement(previous);
}

function addTextBlock(item: PageSection): void {
  if (item.blocks.filter((block) => block.type === "text").length >= 8) {
    return;
  }
  item.blocks.push({ id: crypto.randomUUID(), type: "text", body: "" });
}

function addTitleBlock(item: PageSection): void {
  if (item.blocks.length >= 16 || item.blocks.filter((block) => block.type === "title").length >= 8) {
    return;
  }
  materializeTitles(item);
  const created: PageBlock = { id: crypto.randomUUID(), type: "title", body: "" };
  item.blocks.push(created);
  void nextTick(() => {
    const input = document.querySelector("[data-block-id='" + CSS.escape(created.id) + "'] input");
    if (input instanceof HTMLInputElement) {
      input.focus();
    }
  });
}

function titleValue(section: PageSection, block: PageBlock): string {
  if (block.body.length > 0) {
    return block.body;
  }
  const first = section.blocks.find((entry) => entry.type === "title");
  return first?.id === block.id ? section.title : "";
}

function shownTitle(section: PageSection, block: PageBlock): string {
  return titleValue(section, block).trim();
}

function materializeTitles(section: PageSection): void {
  const first = section.blocks.find((block) => block.type === "title");
  if (first && first.body.length === 0 && section.title) {
    first.body = section.title.slice(0, 120);
  }
}

function syncSectionTitle(section: PageSection): void {
  const first = section.blocks.find((block) => block.type === "title");
  const next = (first?.body ?? "").slice(0, 120);
  if (section.title !== next) {
    section.title = next;
    publishOutline();
  }
}

function renameTitle(section: PageSection, block: PageBlock, event: Event): void {
  const value = event.target instanceof HTMLInputElement ? event.target.value.slice(0, 120) : "";
  block.body = value;
  const first = section.blocks.find((entry) => entry.type === "title");
  if (first?.id === block.id) {
    section.title = value;
    publishOutline();
  }
}

function addPicturesBlock(item: PageSection): void {
  if (item.blocks.length >= 16 || item.blocks.filter((block) => block.type === "pictures").length >= 8) {
    return;
  }
  item.blocks.push({ id: crypto.randomUUID(), type: "pictures", body: "" });
}

function addAssetBlock(item: PageSection): void {
  if (item.blocks.length >= 16 || item.blocks.filter((block) => block.type === "assets").length >= 8) {
    return;
  }
  anchorAssetFiles(item);
  item.blocks.push({ id: crypto.randomUUID(), type: "assets", body: "" });
}

function anchorAssetFiles(section: PageSection): void {
  const ids = section.blocks.filter((block) => block.type === "assets").map((block) => block.id);
  const first = ids[0];
  if (!first) {
    return;
  }
  const known = new Set(ids);
  for (const file of section.files) {
    if (!file.blockId || !known.has(file.blockId)) {
      file.blockId = first;
    }
  }
}

function blockPictures(item: PageSection, blockId: string): PageImage[] {
  return imagesForBlock(item.images, item.blocks, blockId);
}

function addSingletonBlock(item: PageSection, type: "assets" | "pictures" | "combinations"): void {
  if (item.blocks.some((block) => block.type === type)) {
    return;
  }
  item.blocks.push({ id: crypto.randomUUID(), type, body: "" });
  if (type === "combinations") {
    void loadOutsideCombinations();
  }
}

function existingCombinations(item: PageSection): Array<ColorCombination & { source: string }> {
  const taken = new Set(item.combinations.map((combo) => combo.colorIds.join("|") + "|" + combo.label.trim().toLowerCase()));
  const found: Array<ColorCombination & { source: string }> = [];
  const consider = (combo: ColorCombination, source: string) => {
    const key = combo.colorIds.join("|") + "|" + combo.label.trim().toLowerCase();
    if (combo.colorIds.length === 0 || taken.has(key)) {
      return;
    }
    taken.add(key);
    found.push({ ...combo, source });
  };
  for (const section of draft.value.sections) {
    if (section.id === item.id) {
      continue;
    }
    for (const combo of section.combinations) {
      consider(combo, "");
    }
  }
  for (const combo of outsideCombinations.value) {
    consider(combo, combo.source);
  }
  return found;
}

async function loadOutsideCombinations(): Promise<void> {
  if (folders.categories.length === 0) {
    await folders.load();
  }
  const rows = await Promise.all(folders.categories.filter((category) => category.id !== props.folderId).map(async (category) => {
    try {
      const page = await api<{ document: { sections?: PageSection[] } | null }>("/api/admin/categories/" + category.id + "/page");
      return (page.document?.sections ?? []).flatMap((section) =>
        (section.combinations ?? [])
          .filter((combo) => combo.colorIds.length > 0)
          .map((combo) => ({ ...combo, source: category.name })),
      );
    } catch {
      return [];
    }
  }));
  outsideCombinations.value = rows.flat();
}

function copyCombination(item: PageSection, combo: ColorCombination): void {
  addSingletonBlock(item, "combinations");
  item.combinations.push({
    id: crypto.randomUUID(),
    label: combo.label,
    note: combo.note,
    colorIds: [...combo.colorIds],
  });
}

function canRemoveBlock(item: PageSection, block: PageBlock): boolean {
  if (block.type === "title") {
    return item.blocks.filter((entry) => entry.type === "title").length > 1;
  }
  if (block.type === "text") {
    return true;
  }
  if (block.type === "assets") {
    return blockFiles(item, block.id).length === 0;
  }
  if (block.type === "pictures") {
    return blockPictures(item, block.id).length === 0;
  }
  return item.combinations.length === 0;
}

function removeBlock(item: PageSection, blockId: string): void {
  const block = item.blocks.find((entry) => entry.id === blockId);
  if (!block || !canRemoveBlock(item, block)) {
    return;
  }
  if (!window.confirm("Delete this " + blockLabel(block.type).toLowerCase() + " block? This cannot be undone.")) {
    return;
  }
  item.blocks = item.blocks.filter((entry) => entry.id !== blockId);
  if (block.type === "title") {
    syncSectionTitle(item);
  }
}

const columnChoices = [
  { columns: 1 as const, label: "Full", title: "Full width" },
  { columns: 2 as const, label: "1/2", title: "Half width. A neighbouring half sits beside it." },
  { columns: 3 as const, label: "1/3", title: "One third. Neighbouring thirds sit beside it." },
];

function canChooseColumns(block: PageBlock): boolean {
  return block.type === "text" || block.type === "pictures" || block.type === "assets";
}

function chosenColumns(block: PageBlock): 1 | 2 | 3 {
  return block.columns === 2 || block.columns === 3 ? block.columns : 1;
}

function setBlockColumns(block: PageBlock, columns: 1 | 2 | 3): void {
  if (columns === 1) {
    delete block.columns;
    return;
  }
  block.columns = columns;
}

function blockLabel(type: PageBlock["type"]): string {
  if (type === "title") {
    return "Title";
  }
  if (type === "text") {
    return "Description";
  }
  if (type === "assets") {
    return "Assets";
  }
  if (type === "pictures") {
    return "Pictures";
  }
  return "Color combinations";
}

function rememberBlockDrop(next: { sectionId: string; blockId: string; position: "before" | "after" } | null): void {
  const current = blockDrop.value;
  if (!next) {
    blockDrop.value = null;
    return;
  }
  if (current && current.sectionId === next.sectionId && current.blockId === next.blockId && current.position === next.position) {
    return;
  }
  blockDrop.value = next;
}

function placeBlockGap(sectionId: string, event: DragEvent): void {
  const article = event.currentTarget;
  if (!(article instanceof HTMLElement)) {
    return;
  }
  const dragId = draggedBlock.value?.blockId ?? "";
  const rows = [...article.querySelectorAll<HTMLElement>("[data-block-id]")].filter((row) => {
    const id = row.dataset.blockId ?? "";
    return id !== "" && id !== dragId;
  });
  const articleBounds = article.getBoundingClientRect();
  const hit = rows.find((row) => {
    const bounds = row.getBoundingClientRect();
    return event.clientX >= bounds.left && event.clientX <= bounds.right
      && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
  });
  if (hit) {
    const bounds = hit.getBoundingClientRect();
    const narrow = bounds.width < articleBounds.width * 0.75;
    const before = narrow
      ? event.clientX < bounds.left + bounds.width / 2
      : event.clientY < bounds.top + bounds.height / 2;
    rememberBlockDrop({ sectionId, blockId: hit.dataset.blockId ?? "", position: before ? "before" : "after" });
    return;
  }
  let blockId = "";
  let position: "before" | "after" = "before";
  for (const row of rows) {
    const bounds = row.getBoundingClientRect();
    if (event.clientY < bounds.top + bounds.height / 2) {
      blockId = row.dataset.blockId ?? "";
      position = "before";
      break;
    }
    blockId = row.dataset.blockId ?? "";
    position = "after";
  }
  rememberBlockDrop(blockId ? { sectionId, blockId, position } : null);
}

function finishBlockMove(section: PageSection): void {
  const drag = draggedBlock.value;
  const hint = blockDrop.value;
  draggedBlock.value = null;
  blockDrop.value = null;
  if (!drag || drag.sectionId !== section.id || !hint || hint.sectionId !== section.id || hint.blockId === drag.blockId) {
    return;
  }
  const from = section.blocks.findIndex((block) => block.id === drag.blockId);
  let to = section.blocks.findIndex((block) => block.id === hint.blockId);
  if (from < 0 || to < 0) {
    return;
  }
  materializeTitles(section);
  const [moved] = section.blocks.splice(from, 1);
  if (!moved) {
    return;
  }
  if (from < to) {
    to -= 1;
  }
  if (hint.position === "after") {
    to += 1;
  }
  section.blocks.splice(to, 0, moved);
  syncSectionTitle(section);
}

function startBlockDrag(sectionId: string, blockId: string, event: DragEvent): void {
  draggedBlock.value = { sectionId, blockId };
  event.stopPropagation();
  event.dataTransfer?.setData("text/plain", blockId);
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
  }
  const handle = event.currentTarget;
  const card = handle instanceof HTMLElement ? handle.closest("[data-block-id]") : null;
  if (card instanceof HTMLElement) {
    event.dataTransfer?.setDragImage(card, 28, 20);
    card.style.opacity = "0.45";
    draggedBlockEl = card;
  }
}

function endBlockDrag(): void {
  draggedBlock.value = null;
  blockDrop.value = null;
  if (draggedBlockEl) {
    draggedBlockEl.style.opacity = "";
    draggedBlockEl = null;
  }
}

function allowBlockDrop(section: PageSection, blockId: string, event: DragEvent): void {
  const drag = draggedBlock.value;
  const movingFile = draggedFile.value?.sectionId === section.id;
  if (draggedImage.value || (!movingFile && (!drag || drag.sectionId !== section.id || drag.blockId === blockId))) {
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "move";
  }
  const row = event.currentTarget;
  const position = row instanceof HTMLElement && event.clientY > row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2
    ? "after"
    : "before";
  rememberBlockDrop({ sectionId: section.id, blockId, position });
  if (event.eventPhase === Event.BUBBLING_PHASE) {
    event.stopPropagation();
  }
}

function dropBlock(section: PageSection, event: DragEvent): void {
  if (draggedFile.value?.sectionId === section.id) {
    event.preventDefault();
    event.stopPropagation();
    finishFileMove(section);
    return;
  }
  if (!draggedBlock.value || draggedBlock.value.sectionId !== section.id) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  finishBlockMove(section);
}

function startFileDrag(sectionId: string, fileId: string, event: DragEvent): void {
  draggedFile.value = { sectionId, fileId, fileIds: dragFileIds(sectionId, fileId) };
  event.stopPropagation();
  event.dataTransfer?.setData("text/plain", fileId);
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
  }
  const handle = event.currentTarget;
  const card = handle instanceof HTMLElement ? handle.closest("li") : null;
  if (card instanceof HTMLElement) {
    event.dataTransfer?.setDragImage(card, 28, 20);
    card.style.opacity = "0.45";
    draggedFileEl = card;
  }
}

function endFileDrag(): void {
  draggedFile.value = null;
  blockDrop.value = null;
  if (draggedFileEl) {
    draggedFileEl.style.opacity = "";
    draggedFileEl = null;
  }
}

function dragFileIds(sectionId: string, fileId: string): string[] {
  const section = draft.value.sections.find((item) => item.id === sectionId);
  if (!section || !selectedFileIds.value.includes(fileId)) {
    return [fileId];
  }
  const chosen = new Set(selectedFileIds.value);
  const ordered = section.files.filter((file) => chosen.has(file.id)).map((file) => file.id);
  return ordered.length > 0 ? ordered : [fileId];
}

function finishFileMove(section: PageSection): void {
  const drag = draggedFile.value;
  const hint = blockDrop.value;
  draggedFile.value = null;
  blockDrop.value = null;
  if (!drag || drag.sectionId !== section.id || !hint || hint.sectionId !== section.id) {
    return;
  }
  anchorAssetFiles(section);
  const moving = drag.fileIds.flatMap((id) => {
    const file = section.files.find((item) => item.id === id);
    return file ? [file] : [];
  });
  if (moving.length === 0) {
    return;
  }
  let to = section.blocks.findIndex((block) => block.id === hint.blockId);
  if (to < 0) {
    return;
  }
  if (hint.position === "after") {
    to += 1;
  }
  const sourceIds = [...new Set(moving.flatMap((file) => (file.blockId ? [file.blockId] : [])))];
  const sourceBlock = sourceIds.length === 1
    ? section.blocks.find((block) => block.id === sourceIds[0] && block.type === "assets")
    : undefined;
  const sourceFiles = sourceBlock ? section.files.filter((item) => item.blockId === sourceBlock.id) : [];
  const movingWholeBlock = Boolean(sourceBlock)
    && sourceFiles.length === moving.length
    && sourceFiles.every((file) => moving.some((item) => item.id === file.id));
  if (movingWholeBlock && sourceBlock) {
    const from = section.blocks.findIndex((block) => block.id === sourceBlock.id);
    if (from < 0) {
      return;
    }
    if (from < to) {
      to -= 1;
    }
    if (from === to) {
      return;
    }
    const [moved] = section.blocks.splice(from, 1);
    if (moved) {
      section.blocks.splice(to, 0, moved);
    }
    return;
  }
  if (section.blocks.length >= 16 || section.blocks.filter((block) => block.type === "assets").length >= 8) {
    error.value = "This subcategory cannot take another asset block.";
    return;
  }
  const created: PageBlock = { id: crypto.randomUUID(), type: "assets", body: "" };
  section.blocks.splice(to, 0, created);
  for (const file of moving) {
    file.blockId = created.id;
  }
  error.value = "";
}

function selectGroup(blockId: string, groupId: string): void {
  assetGroupTab.value = { ...assetGroupTab.value, [blockId]: groupId };
}

function activeGroupId(section: PageSection, blockId: string): string {
  const current = assetGroupTab.value[blockId] ?? "";
  return current && section.groups.some((group) => group.id === current) ? current : "";
}

function activeNamedGroup(section: PageSection, blockId: string): PageGroup | null {
  const id = activeGroupId(section, blockId);
  if (!id || namingGroupId.value === id) {
    return null;
  }
  const group = section.groups.find((item) => item.id === id) ?? null;
  return group?.name.trim() ? group : null;
}

function onTabNote(name: string, event: Event): void {
  const value = event.target instanceof HTMLTextAreaElement ? event.target.value : "";
  writeTabNote(draft.value.sections, name, value);
}

function blockFiles(section: PageSection, blockId: string): PageFile[] {
  return filesForBlock(section.files, section.blocks, blockId);
}

function editorFiles(section: PageSection, blockId: string): PageFile[] {
  const owned = blockFiles(section, blockId);
  const active = activeGroupId(section, blockId);
  if (!active) {
    return owned;
  }
  return owned.filter((file) => file.groupId === active);
}

function groupName(section: PageSection, file: PageFile): string {
  if (!file.groupId) {
    return "";
  }
  return section.groups.find((group) => group.id === file.groupId)?.name.trim() ?? "";
}

function editorIndex(section: PageSection, blockId: string, fileId: string): number {
  return editorFiles(section, blockId).findIndex((file) => file.id === fileId);
}

let typeTabLimitHit = false;

function withActiveGroup(file: PageFile, section: PageSection, blockId = ""): PageFile {
  const active = activeGroupId(section, blockId);
  const next = { ...file };
  if (blockId) {
    next.blockId = blockId;
  }
  if (active) {
    return { ...next, groupId: active };
  }
  const placed = ensureTypeTab(section.groups, fileBadge(next), () => crypto.randomUUID());
  section.groups = placed.groups;
  if (placed.limitReached) {
    typeTabLimitHit = true;
  }
  if (placed.groupId) {
    next.groupId = placed.groupId;
    const created = section.groups.find((item) => item.id === placed.groupId);
    if (created && !(created.note ?? "").trim()) {
      const shared = noteForTabName(draft.value.sections, created.name, created.id);
      if (shared) {
        created.note = shared;
      }
    }
    return next;
  }
  delete next.groupId;
  return next;
}

function flushTypeTabLimit(): void {
  const hit = typeTabLimitHit;
  typeTabLimitHit = false;
  if (hit && !error.value) {
    error.value = "This subcategory already has 40 tabs.";
  }
}

function focusGroupInput(groupId: string): void {
  void nextTick(() => {
    const input = document.querySelector('[data-group-name="' + groupId + '"]');
    if (input instanceof HTMLInputElement) {
      input.focus();
      input.select();
    }
  });
}

function addGroup(section: PageSection, blockId: string): void {
  if (section.groups.length >= MAX_FILE_TABS) {
    error.value = "This subcategory already has 40 tabs.";
    return;
  }
  error.value = "";
  const group = { id: crypto.randomUUID(), name: "" };
  section.groups.push(group);
  selectGroup(blockId, group.id);
  namingGroupId.value = group.id;
  namingGroupBackup.value = "";
  focusGroupInput(group.id);
}

function renameGroup(blockId: string, group: PageGroup): void {
  selectGroup(blockId, group.id);
  namingGroupId.value = group.id;
  namingGroupBackup.value = group.name;
  focusGroupInput(group.id);
}

function dropGroup(section: PageSection, groupId: string): void {
  section.groups = section.groups.filter((item) => item.id !== groupId);
  for (const file of section.files) {
    if (file.groupId === groupId) {
      delete file.groupId;
    }
  }
  if (namingGroupId.value === groupId) {
    namingGroupId.value = "";
    namingGroupBackup.value = "";
  }
  const nextTabs = { ...assetGroupTab.value };
  let changed = false;
  for (const [key, value] of Object.entries(nextTabs)) {
    if (value === groupId) {
      nextTabs[key] = "";
      changed = true;
    }
  }
  if (changed) {
    assetGroupTab.value = nextTabs;
  }
}

function commitGroup(section: PageSection, blockId: string, group: PageGroup): void {
  if (namingGroupId.value !== group.id) {
    return;
  }
  const name = group.name.trim().slice(0, 40);
  if (!name) {
    if (namingGroupBackup.value.trim()) {
      group.name = namingGroupBackup.value;
      namingGroupId.value = "";
      return;
    }
    if (!section.files.some((file) => file.groupId === group.id)) {
      dropGroup(section, group.id);
      return;
    }
    error.value = "Name this tab.";
    focusGroupInput(group.id);
    return;
  }
  const duplicate = section.groups.some((item) => item.id !== group.id && item.name.trim().toLowerCase() === name.toLowerCase());
  if (duplicate) {
    error.value = "That tab already exists.";
    focusGroupInput(group.id);
    return;
  }
  const previousName = namingGroupBackup.value;
  group.name = name;
  namingGroupId.value = "";
  namingGroupBackup.value = "";
  error.value = "";
  retargetTabNote(draft.value.sections, group.id, previousName);
  if (blockId) {
    selectGroup(blockId, group.id);
  }
}

function cancelGroup(section: PageSection, group: PageGroup): void {
  if (!namingGroupBackup.value.trim() && !section.files.some((file) => file.groupId === group.id)) {
    dropGroup(section, group.id);
    return;
  }
  group.name = namingGroupBackup.value;
  namingGroupId.value = "";
}

function settleOpenTab(): void {
  if (!namingGroupId.value) {
    return;
  }
  for (const section of draft.value.sections) {
    const group = section.groups.find((item) => item.id === namingGroupId.value);
    if (group) {
      commitGroup(section, "", group);
    }
  }
}

function removeGroup(section: PageSection, groupId: string): void {
  const group = section.groups.find((item) => item.id === groupId);
  if (!group) {
    return;
  }
  const count = section.files.filter((file) => file.groupId === groupId).length;
  const label = group.name.trim() || "Untitled";
  if (count > 0 && !window.confirm(
    'Remove the "' + label + '" tab? ' + count + (count === 1 ? " file stays" : " files stay") + " in All.",
  )) {
    return;
  }
  dropGroup(section, groupId);
}

function assignFileGroup(file: PageFile, groupId: string): void {
  if (groupId) {
    file.groupId = groupId;
    return;
  }
  delete file.groupId;
}

function onFileGroup(file: PageFile, event: Event): void {
  const value = event.target instanceof HTMLSelectElement ? event.target.value : "";
  assignFileGroup(file, value);
}

function viewTabs(section: PageSection) {
  return tabsForFiles(section.groups);
}

function viewFiles(section: PageSection, blockId: string): PageFile[] {
  return filesForTab(blockFiles(section, blockId), viewTabs(section), viewGroupTab.value[blockId] ?? "");
}

function pickViewTab(sectionId: string, groupId: string): void {
  viewGroupTab.value = { ...viewGroupTab.value, [sectionId]: groupId };
}

function moveFile(item: PageSection, blockId: string, fileId: string, direction: -1 | 1): void {
  const visible = editorFiles(item, blockId);
  const index = visible.findIndex((file) => file.id === fileId);
  const neighbor = visible[index + direction];
  if (!neighbor) {
    return;
  }
  const from = item.files.findIndex((file) => file.id === fileId);
  const to = item.files.findIndex((file) => file.id === neighbor.id);
  if (from < 0 || to < 0) {
    return;
  }
  const [current] = item.files.splice(from, 1);
  if (current) {
    item.files.splice(to, 0, current);
  }
}

function isFileSelected(fileId: string): boolean {
  return selectedFileIds.value.includes(fileId);
}

function selectedBlockFiles(section: PageSection, blockId: string): PageFile[] {
  const chosen = new Set(selectedFileIds.value);
  return blockFiles(section, blockId).filter((file) => chosen.has(file.id));
}

function onFileSelectClick(section: PageSection, blockId: string, fileId: string, event: MouseEvent): void {
  const visible = editorFiles(section, blockId).map((file) => file.id);
  const selected = new Set(selectedFileIds.value);
  const anchor = selectionAnchor;
  if (event.shiftKey && anchor && visible.includes(anchor) && visible.includes(fileId)) {
    const start = visible.indexOf(anchor);
    const end = visible.indexOf(fileId);
    const from = Math.min(start, end);
    const to = Math.max(start, end);
    if (!event.metaKey && !event.ctrlKey) {
      for (const id of visible) {
        selected.delete(id);
      }
    }
    for (let index = from; index <= to; index += 1) {
      const id = visible[index];
      if (id) {
        selected.add(id);
      }
    }
  } else if (selected.has(fileId)) {
    selected.delete(fileId);
    selectionAnchor = fileId;
  } else {
    selected.add(fileId);
    selectionAnchor = fileId;
  }
  selectedFileIds.value = [...selected];
}

function allVisibleSelected(section: PageSection, blockId: string): boolean {
  const visible = editorFiles(section, blockId);
  return visible.length > 0 && visible.every((file) => selectedFileIds.value.includes(file.id));
}

function toggleSelectVisible(section: PageSection, blockId: string): void {
  const visible = editorFiles(section, blockId);
  const selected = new Set(selectedFileIds.value);
  const all = allVisibleSelected(section, blockId);
  for (const file of visible) {
    if (all) {
      selected.delete(file.id);
    } else {
      selected.add(file.id);
    }
  }
  const first = visible[0];
  if (first) {
    selectionAnchor = first.id;
  }
  selectedFileIds.value = [...selected];
}

function clearBlockSelection(section: PageSection, blockId: string): void {
  const ids = new Set(blockFiles(section, blockId).map((file) => file.id));
  selectedFileIds.value = selectedFileIds.value.filter((id) => !ids.has(id));
}

function pruneFileSelection(): void {
  const ids = new Set(draft.value.sections.flatMap((section) => section.files.map((file) => file.id)));
  const next = selectedFileIds.value.filter((id) => ids.has(id));
  if (next.length !== selectedFileIds.value.length) {
    selectedFileIds.value = next;
  }
}

function shiftSelectedIds(ids: string[], chosen: Set<string>, direction: -1 | 1): string[] {
  const next = [...ids];
  if (direction === -1) {
    for (let index = 1; index < next.length; index += 1) {
      const id = next[index];
      const previous = next[index - 1];
      if (id && previous && chosen.has(id) && !chosen.has(previous)) {
        next[index - 1] = id;
        next[index] = previous;
      }
    }
    return next;
  }
  for (let index = next.length - 2; index >= 0; index -= 1) {
    const id = next[index];
    const following = next[index + 1];
    if (id && following && chosen.has(id) && !chosen.has(following)) {
      next[index] = following;
      next[index + 1] = id;
    }
  }
  return next;
}

function applyVisibleOrder(section: PageSection, before: string[], after: string[]): void {
  const positions = before.flatMap((id) => {
    const index = section.files.findIndex((file) => file.id === id);
    return index < 0 ? [] : [index];
  }).sort((left, right) => left - right);
  const byId = new Map(section.files.map((file) => [file.id, file]));
  after.forEach((id, index) => {
    const slot = positions[index];
    const file = byId.get(id);
    if (slot !== undefined && file) {
      section.files[slot] = file;
    }
  });
}

function canNudgeSelection(section: PageSection, blockId: string, direction: -1 | 1): boolean {
  const ids = editorFiles(section, blockId).map((file) => file.id);
  const chosen = new Set(ids.filter((id) => selectedFileIds.value.includes(id)));
  if (chosen.size === 0) {
    return false;
  }
  return shiftSelectedIds(ids, chosen, direction).some((id, index) => id !== ids[index]);
}

function nudgeSelected(section: PageSection, blockId: string, direction: -1 | 1): void {
  const ids = editorFiles(section, blockId).map((file) => file.id);
  const chosen = new Set(ids.filter((id) => selectedFileIds.value.includes(id)));
  const next = shiftSelectedIds(ids, chosen, direction);
  if (next.every((id, index) => id === ids[index])) {
    return;
  }
  applyVisibleOrder(section, ids, next);
}

function assignSelectedGroup(section: PageSection, blockId: string, event: Event): void {
  const select = event.target;
  if (!(select instanceof HTMLSelectElement)) {
    return;
  }
  const value = select.value;
  select.value = "";
  if (!value) {
    return;
  }
  const groupId = value === "none" ? "" : value;
  for (const file of selectedBlockFiles(section, blockId)) {
    assignFileGroup(file, groupId);
  }
}

function removeSelectedDownloads(section: PageSection, blockId: string): void {
  const owned = selectedBlockFiles(section, blockId);
  const count = owned.length;
  if (count === 0) {
    return;
  }
  const noun = count === 1 ? "asset" : "assets";
  if (!window.confirm("Remove " + count + " " + noun + " from this page? Assets already in the library stay there. This cannot be undone.")) {
    return;
  }
  const ids = new Set(owned.map((file) => file.id));
  section.files = section.files.filter((file) => !ids.has(file.id));
  pruneFileSelection();
}

function startFileRename(file: PageFile): void {
  renamingFileId.value = file.id;
  renamingFileDraft.value = fileLabel(file);
  void nextTick(() => {
    const input = document.querySelector("[data-file-rename]");
    if (input instanceof HTMLInputElement) {
      input.focus();
      input.select();
    }
  });
}

function cancelFileRename(): void {
  renameLocked = true;
  renamingFileId.value = "";
  queueMicrotask(() => {
    renameLocked = false;
  });
}

function rememberAssetName(asset: { id: string; name: string; file: { originalName: string; contentType: string; sizeBytes: number } | null }): void {
  const index = library.value.findIndex((item) => item.id === asset.id);
  const current = library.value[index];
  if (current) {
    library.value[index] = {
      ...current,
      name: asset.name,
      file: asset.file ?? current.file,
    };
  }
  const originalName = asset.file?.originalName || asset.name;
  for (const page of [draft.value, saved.value]) {
    if (!page) {
      continue;
    }
    for (const section of page.sections) {
      for (const file of section.files) {
        if (file.assetId === asset.id) {
          file.originalName = originalName;
        }
      }
    }
  }
}

async function commitFileRename(file: PageFile): Promise<void> {
  if (renameLocked || renamingFileId.value !== file.id) {
    return;
  }
  const next = renamingFileDraft.value.trim().slice(0, 180);
  const current = fileLabel(file);
  if (!next || next === current) {
    renamingFileId.value = "";
    return;
  }
  if (next.includes("/") || next.includes("\\")) {
    error.value = "Enter a name for this asset.";
    return;
  }
  if (!file.assetId) {
    file.originalName = next;
    renamingFileId.value = "";
    error.value = "";
    return;
  }
  renameLocked = true;
  try {
    const renamed = await api<{ id: string; name: string; file: { originalName: string; contentType: string; sizeBytes: number } | null }>(
      "/api/admin/assets/" + file.assetId + "/name",
      { method: "PATCH", body: JSON.stringify({ name: next }) },
    );
    rememberAssetName(renamed);
    renamingFileId.value = "";
    error.value = "";
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "Could not rename the asset.";
  } finally {
    renameLocked = false;
  }
}

function isPictureFile(file: File): boolean {
  const type = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (PICTURE_TYPES.has(type)) {
    return true;
  }
  return (!type || type === "application/octet-stream" || type === "binary/octet-stream") && /\.(png|jpe?g|gif|webp|mp4|mov)$/i.test(file.name.trim());
}

function pictureFileType(file: File): string {
  const type = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  const normalized = type === "image/jpg" ? "image/jpeg" : type === "video/mov" || type === "video/x-quicktime" ? "video/quicktime" : type;
  if (PICTURE_TYPES.has(normalized) || normalized === "image/jpeg" || normalized === "video/quicktime") {
    return normalized;
  }
  const name = file.name.trim().toLowerCase();
  if (name.endsWith(".mp4")) {
    return "video/mp4";
  }
  if (name.endsWith(".mov")) {
    return "video/quicktime";
  }
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) {
    return "image/jpeg";
  }
  if (name.endsWith(".gif")) {
    return "image/gif";
  }
  if (name.endsWith(".webp")) {
    return "image/webp";
  }
  return "image/png";
}

function namedPicture(file: File): File {
  const type = pictureFileType(file);
  const fallback = type === "video/mp4"
    ? "Pasted video.mp4"
    : type === "video/quicktime"
      ? "Pasted video.mov"
      : type === "image/jpeg"
        ? "Pasted image.jpg"
        : type === "image/gif"
          ? "Pasted image.gif"
          : type === "image/webp"
            ? "Pasted image.webp"
            : "Pasted image.png";
  const name = file.name.trim() || fallback;
  if (name === file.name && type === file.type) {
    return file;
  }
  return new File([file], name, { type });
}

function isOsFileDrag(event: DragEvent): boolean {
  if (draggedImage.value || draggedBlock.value || draggedFile.value || draggedSectionId.value) {
    return false;
  }
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}

function blockFrameClass(section: PageSection, block: PageBlock): string {
  const receivingFile = (block.type === "pictures" && pictureDropId.value === section.id)
    || (block.type === "assets" && assetDropId.value === block.id);
  if (receivingFile) {
    return "border-dashed border-zinc-900 bg-zinc-50";
  }
  const order = pictureOrderDrop.value;
  if (order && block.type === "pictures" && order.sectionId === section.id && order.blockId === block.id && !order.imageId) {
    return "border-zinc-200 shadow-[inset_0_0_0_2px_#00665A]";
  }
  const hint = blockDrop.value;
  const partial = block.columns === 2 || block.columns === 3;
  const frame = hint && hint.sectionId === section.id && hint.blockId === block.id
    ? "border-zinc-200 " + (hint.position === "before"
      ? (partial ? "shadow-[inset_3px_0_0_0_#00665A]" : "shadow-[inset_0_3px_0_0_#00665A]")
      : (partial ? "shadow-[inset_-3px_0_0_0_#00665A]" : "shadow-[inset_0_-3px_0_0_#00665A]"))
    : "border-zinc-200";
  return block.type === "pictures" || block.type === "assets"
    ? frame + " focus-visible:ring-2 focus-visible:ring-zinc-400"
    : frame;
}

function dragOverBlock(section: PageSection, block: PageBlock, event: DragEvent): void {
  if (block.type === "pictures" && draggedImage.value && !draggedBlock.value && !draggedFile.value && !draggedSectionId.value) {
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
    const overGrid = event.target instanceof Element && Boolean(event.target.closest("[data-picture-grid]"));
    if (!overGrid && event.eventPhase !== Event.CAPTURING_PHASE) {
      const last = blockPictures(section, block.id).at(-1);
      rememberPictureDrop(last
        ? { sectionId: section.id, blockId: block.id, imageId: last.id, position: "after" }
        : { sectionId: section.id, blockId: block.id, imageId: "", position: "after" });
    }
  }
  if (block.type === "pictures") {
    allowPictureDrop(section, event);
  }
  if (block.type === "assets") {
    allowAssetDrop(block.id, event);
  }
  allowBlockDrop(section, block.id, event);
}

function dropOnBlock(section: PageSection, block: PageBlock, event: DragEvent): void {
  if (block.type === "pictures" && draggedImage.value && !isOsFileDrag(event)) {
    finishPictureReorder(section, block.id, event);
    return;
  }
  if (block.type === "pictures" && isOsFileDrag(event)) {
    event.preventDefault();
    event.stopPropagation();
    pictureDropId.value = "";
    void addPictureFiles(section, Array.from(event.dataTransfer?.files ?? []), block.id);
    return;
  }
  if (block.type === "assets" && isOsFileDrag(event)) {
    event.preventDefault();
    event.stopPropagation();
    assetDropId.value = "";
    void addAssetFiles(section, Array.from(event.dataTransfer?.files ?? []), block.id);
    return;
  }
  dropBlock(section, event);
}

function allowPictureDrop(section: PageSection, event: DragEvent): void {
  if (!isOsFileDrag(event) || pictureBusyId.value) {
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "copy";
  }
  pictureDropId.value = section.id;
}

function leaveFileDrop(section: PageSection, block: PageBlock, event: DragEvent): void {
  const next = event.relatedTarget;
  if (next instanceof Node && event.currentTarget instanceof Node && event.currentTarget.contains(next)) {
    return;
  }
  if (block.type === "pictures" && pictureDropId.value === section.id) {
    pictureDropId.value = "";
  }
  if (
    block.type === "pictures"
    && pictureOrderDrop.value?.sectionId === section.id
    && pictureOrderDrop.value.blockId === block.id
    && next instanceof Node
    && event.currentTarget instanceof Node
    && !event.currentTarget.contains(next)
  ) {
    pictureOrderDrop.value = null;
  }
  if (block.type === "assets" && assetDropId.value === block.id) {
    assetDropId.value = "";
  }
}

function enterDropZone(block: PageBlock, sectionId: string): void {
  if (block.type === "pictures") {
    pictureHoverId.value = sectionId;
    pictureHoverBlockId.value = block.id;
  }
  if (block.type === "assets") {
    assetHoverId.value = sectionId;
    assetHoverBlockId.value = block.id;
  }
}

function leaveDropZone(block: PageBlock, sectionId: string): void {
  if (block.type === "pictures" && pictureHoverId.value === sectionId && pictureHoverBlockId.value === block.id) {
    pictureHoverId.value = "";
    pictureHoverBlockId.value = "";
  }
  if (block.type === "assets" && assetHoverId.value === sectionId && assetHoverBlockId.value === block.id) {
    assetHoverId.value = "";
    assetHoverBlockId.value = "";
  }
}

function allowAssetDrop(blockId: string, event: DragEvent): void {
  if (!isOsFileDrag(event) || assetBusyId.value) {
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "copy";
  }
  assetDropId.value = blockId;
}

function clipboardFiles(data: DataTransfer | null): File[] {
  if (!data) {
    return [];
  }
  const found: File[] = [];
  const seen = new Set<string>();
  const add = (file: File | null): void => {
    if (!file) {
      return;
    }
    const key = [file.name, file.size, file.type, file.lastModified].join(":");
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    found.push(file);
  };
  for (const item of data.items) {
    if (item.kind === "file") {
      add(item.getAsFile());
    }
  }
  for (const file of data.files) {
    add(file);
  }
  return found;
}

function pastingIntoField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const field = target.closest("textarea, select, [contenteditable='true']");
  const input = target.closest("input");
  return Boolean(field || (input instanceof HTMLInputElement && input.type !== "file"));
}

function sectionById(sectionId: string | null): PageSection | null {
  if (!sectionId) {
    return null;
  }
  return draft.value.sections.find((item) => item.id === sectionId) ?? null;
}

function pastePictures(item: PageSection, event: ClipboardEvent, blockId = ""): void {
  const files = clipboardFiles(event.clipboardData).filter(isPictureFile);
  if (files.length) {
    event.preventDefault();
    void addPictureFiles(item, files, blockId);
    return;
  }
  if (!copiedPictureFile()) {
    return;
  }
  event.preventDefault();
  void pasteCopiedPicture(item, blockId);
}

async function copySectionImage(image: PageImage): Promise<File | null> {
  if (copyingImageId.value === image.id) {
    return null;
  }
  copyingImageId.value = image.id;
  error.value = "";
  try {
    const response = await fetch(imageUrl(image.id), { credentials: "same-origin" });
    if (!response.ok) {
      throw new Error("The image could not be copied.");
    }
    const blob = await response.blob();
    if (!blob.size) {
      throw new Error("The image could not be copied.");
    }
    const file = new File([blob], image.originalName, { type: image.contentType || blob.type || "image/png" });
    storeCopiedPicture(file, pictureDisplaySize(image.displaySize));
    copiedImageId.value = image.id;
    window.clearTimeout(copiedImageTimer);
    copiedImageTimer = window.setTimeout(() => {
      if (copiedImageId.value === image.id) {
        copiedImageId.value = "";
      }
    }, 2000);
    return file;
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The image could not be copied.";
    return null;
  } finally {
    if (copyingImageId.value === image.id) {
      copyingImageId.value = "";
    }
  }
}

async function duplicateSectionImage(item: PageSection, blockId: string, image: PageImage): Promise<void> {
  if (!canAddSectionImage(item.images.length)) {
    error.value = "A subcategory can hold 12 images.";
    return;
  }
  const file = await copySectionImage(image);
  if (!file) {
    return;
  }
  await pasteCopiedPicture(item, blockId);
}

async function pasteCopiedPicture(item: PageSection, blockId: string): Promise<void> {
  const source = copiedPictureFile();
  if (!source || pictureBusyId.value) {
    return;
  }
  if (!canAddSectionImage(item.images.length)) {
    error.value = "A subcategory can hold 12 images.";
    return;
  }
  error.value = "";
  await addPictureFiles(item, [picturePasteFile(source)], blockId, copiedPictureDisplaySize());
}

function pasteAssets(item: PageSection, event: ClipboardEvent, blockId = ""): void {
  const files = clipboardFiles(event.clipboardData);
  if (!files.length) {
    return;
  }
  event.preventDefault();
  void addAssetFiles(item, files, blockId);
}

function onWindowPaste(event: ClipboardEvent): void {
  if (!editing.value || pastingIntoField(event.target)) {
    return;
  }
  const target = event.target;
  const pictureZone = target instanceof Element ? target.closest("[data-picture-paste]") : null;
  if (pictureZone) {
    const section = sectionById(pictureZone.getAttribute("data-picture-paste"));
    if (section) {
      pastePictures(section, event, pictureZone.getAttribute("data-picture-block") ?? "");
    }
    return;
  }
  const assetZone = target instanceof Element ? target.closest("[data-asset-paste]") : null;
  if (assetZone) {
    const section = sectionById(assetZone.getAttribute("data-asset-paste"));
    if (section) {
      pasteAssets(section, event, assetZone.getAttribute("data-asset-block") ?? "");
    }
    return;
  }
  const picture = sectionById(pictureHoverId.value);
  if (picture?.blocks.some((block) => block.type === "pictures")) {
    pastePictures(picture, event, pictureHoverBlockId.value);
    return;
  }
  const asset = sectionById(assetHoverId.value);
  if (asset?.blocks.some((block) => block.type === "assets")) {
    pasteAssets(asset, event, assetHoverBlockId.value);
  }
}

async function addPictureFiles(item: PageSection, files: File[], blockId = "", displaySize?: PictureDisplaySize): Promise<void> {
  const pictures = files.filter(isPictureFile).map(namedPicture);
  if (!pictures.length) {
    error.value = files.length ? "Choose a PNG, JPG, GIF, WEBP, MP4, or MOV file." : "";
    return;
  }
  if (pictureBusyId.value) {
    return;
  }
  error.value = "";
  pictureBusyId.value = item.id;
  const addedIds: string[] = [];
  let failure = "";
  try {
    for (const file of pictures) {
      const image = await uploadFile<PageImage>("/api/admin/categories/" + props.folderId + "/page/images", file);
      const placed = blockId ? { ...image, blockId } : image;
      const next = displaySize ? { ...placed, displaySize } : placed;
      item.images.push(next);
      addedIds.push(next.id);
    }
  } catch (caught) {
    failure = caught instanceof Error ? caught.message : "The image could not be added.";
  } finally {
    pictureBusyId.value = "";
    if (addedIds.length) {
      await persist(false);
      if (!displaySize) {
        queuePictureSizes(item.id, addedIds);
      }
    }
    if (failure) {
      error.value = failure;
    }
  }
}

const pictureSizeImage = computed(() => {
  const prompt = pictureSizeQueue.value[0];
  if (!prompt) {
    return null;
  }
  return sectionById(prompt.sectionId)?.images.find((image) => image.id === prompt.imageId) ?? null;
});

function queuePictureSizes(sectionId: string, imageIds: string[]): void {
  const prompts = imageIds.flatMap((imageId) => {
    const image = sectionById(sectionId)?.images.find((item) => item.id === imageId);
    return image ? [{ sectionId, imageId }] : [];
  });
  if (!prompts.length) {
    return;
  }
  if (pictureSizeQueue.value.length === 0) {
    const first = sectionById(sectionId)?.images.find((item) => item.id === prompts[0]?.imageId);
    pictureSizeChoice.value = pictureDisplaySize(first?.displaySize);
    pictureSizeTotal.value = prompts.length;
    pictureSizeStep.value = 1;
  } else {
    pictureSizeTotal.value += prompts.length;
  }
  pictureSizeQueue.value = [...pictureSizeQueue.value, ...prompts];
}

function openPictureSize(sectionId: string, imageId: string): void {
  const image = sectionById(sectionId)?.images.find((item) => item.id === imageId);
  if (!image || pictureSizeQueue.value.length > 0) {
    return;
  }
  pictureSizeChoice.value = pictureDisplaySize(image.displaySize);
  pictureSizeTotal.value = 1;
  pictureSizeStep.value = 1;
  pictureSizeQueue.value = [{ sectionId, imageId }];
}

function advancePictureSize(): void {
  const rest = pictureSizeQueue.value.slice(1);
  for (let index = 0; index < rest.length; index += 1) {
    const prompt = rest[index];
    const image = prompt ? sectionById(prompt.sectionId)?.images.find((item) => item.id === prompt.imageId) : undefined;
    if (prompt && image) {
      pictureSizeChoice.value = pictureDisplaySize(image.displaySize);
      pictureSizeStep.value += 1;
      pictureSizeQueue.value = rest.slice(index);
      return;
    }
  }
  pictureSizeQueue.value = [];
}

function dismissPictureSize(): void {
  if (pictureSizeSaving.value) {
    return;
  }
  advancePictureSize();
}

async function confirmPictureSize(): Promise<void> {
  const image = pictureSizeImage.value;
  if (!image || pictureSizeSaving.value) {
    return;
  }
  image.displaySize = pictureSizeChoice.value;
  pictureSizeSaving.value = true;
  await persist(false);
  pictureSizeSaving.value = false;
  if (error.value) {
    return;
  }
  advancePictureSize();
}

watch(pictureSizeImage, async (image) => {
  if (!image) {
    if (pictureSizeQueue.value.length > 0) {
      advancePictureSize();
    }
    return;
  }
  await nextTick();
  pictureSizeDialog.value?.focus();
});

async function addImage(item: PageSection, blockId: string, event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = "";
  await addPictureFiles(item, files, blockId);
}

async function openPicker(sectionId: string, blockId: string): Promise<void> {
  pickerSectionId.value = sectionId;
  pickerBlockId.value = blockId;
  libraryQuery.value = "";
  libraryLoading.value = true;
  error.value = "";
  try {
    library.value = await api<LibraryAsset[]>("/api/admin/assets");
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The library could not be loaded.";
  } finally {
    libraryLoading.value = false;
  }
}

function closePicker(): void {
  pickerSectionId.value = "";
  pickerBlockId.value = "";
  libraryQuery.value = "";
  linkDraft.value = "https://";
  linkName.value = "";
  linkError.value = "";
}

function externalLink(file: PageFile): string {
  const asset = assetFor(file);
  return asset?.link && !asset.file ? asset.link : "";
}

function embedHref(file: PageFile): string {
  const asset = assetFor(file);
  if (!asset) {
    return "";
  }
  if (asset.link) {
    return asset.link;
  }
  return asset.downloads?.find((item) => item.href)?.href ?? "";
}

function embedSnippet(file: PageFile): string {
  const href = embedHref(file);
  return href ? embedCode(href) : "";
}

function openPageItem(file: PageFile): void {
  const link = externalLink(file);
  if (link) {
    window.open(link, "_blank", "noopener,noreferrer");
    return;
  }
  dialogError.value = "";
  openFile.value = file;
}

const previewQueue = computed(() => {
  const files: PageFile[] = [];
  for (const section of draft.value.sections) {
    for (const block of section.blocks) {
      if (block.type !== "assets") {
        continue;
      }
      for (const file of viewFiles(section, block.id)) {
        if (!externalLink(file)) {
          files.push(file);
        }
      }
    }
  }
  return files;
});

const previewIndex = computed(() => {
  const current = openFile.value;
  return current ? previewQueue.value.findIndex((file) => file.id === current.id) : -1;
});

function stepPreview(delta: number): void {
  const files = previewQueue.value;
  const index = previewIndex.value;
  if (index < 0 || files.length < 2) {
    return;
  }
  dialogError.value = "";
  openFile.value = files[(index + delta + files.length) % files.length] ?? null;
}

function onPreviewKey(event: KeyboardEvent): void {
  if (editing.value && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    void saveAndStay();
    return;
  }
  if (!openFile.value || previewQueue.value.length < 2) {
    return;
  }
  const target = event.target;
  if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']")) {
    return;
  }
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    stepPreview(-1);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    stepPreview(1);
  }
}

function isParentAsset(file: PageFile): boolean {
  const asset = assetFor(file);
  if (!asset) {
    return false;
  }
  return Boolean(asset.pack || asset.palette?.role === "group" || asset.fonts?.length || asset.downloads?.length);
}

function paletteMembersOf(file: PageFile): LibraryAsset[] {
  const asset = assetFor(file);
  if (asset?.palette?.role !== "group") {
    return [];
  }
  return asset.palette.memberIds.flatMap((id) => {
    const member = library.value.find((item) => item.id === id);
    return member ? [member] : [];
  });
}

function editAssetPath(file: PageFile): string {
  if (!file.assetId) {
    return "";
  }
  const asset = assetFor(file);
  if (asset?.palette?.role === "group") {
    return "/admin/palettes/" + file.assetId;
  }
  return "/admin/assets/" + file.assetId;
}

function locatePageFile(fileId: string): { section: PageSection; index: number } | null {
  for (const section of draft.value.sections) {
    const index = section.files.findIndex((item) => item.id === fileId);
    if (index !== -1) {
      return { section, index };
    }
  }
  return null;
}

function downloadOpenPart(part: PackedFile): void {
  const file = openFile.value;
  if (!file?.assetId) {
    return;
  }
  beginDownload([{
    extension: fileExtension(part.originalName),
    href: packedFilePath("admin", file.assetId, part),
    name: part.originalName,
  }]);
}

async function duplicateOpenAsset(): Promise<void> {
  const file = openFile.value;
  if (!file?.assetId || duplicatingAsset.value) {
    return;
  }
  duplicatingAsset.value = true;
  dialogError.value = "";
  try {
    const created = await api<{ asset: LibraryAsset; members: LibraryAsset[] }>("/api/admin/assets/" + file.assetId + "/duplicate", {
      method: "POST",
    });
    const added = [created.asset, ...created.members];
    const addedIds = new Set(added.map((item) => item.id));
    library.value = [...added, ...library.value.filter((item) => !addedIds.has(item.id))];
    const located = locatePageFile(file.id);
    if (located) {
      const copy: PageFile = {
        id: crypto.randomUUID(),
        assetId: created.asset.id,
        originalName: created.asset.file?.originalName || created.asset.name,
        contentType: created.asset.file?.contentType || file.contentType,
        sizeBytes: created.asset.file?.sizeBytes ?? 0,
        colors: created.asset.colors ?? [],
        styles: (created.asset.fonts ?? []).map((font) => font.style),
        ...(file.groupId ? { groupId: file.groupId } : {}),
        ...(file.blockId ? { blockId: file.blockId } : {}),
      };
      located.section.files.splice(located.index + 1, 0, copy);
      await persist(false);
    }
    emit("created");
    openFile.value = null;
  } catch (caught) {
    dialogError.value = caught instanceof Error ? caught.message : "Could not duplicate the asset.";
  } finally {
    duplicatingAsset.value = false;
  }
}

async function deleteOpenAsset(): Promise<void> {
  const file = openFile.value;
  if (!file || deletingAsset.value) {
    return;
  }
  if (!file.assetId) {
    const located = locatePageFile(file.id);
    if (located) {
      removeDownload(located.section, file.id);
      if (!located.section.files.some((item) => item.id === file.id)) {
        openFile.value = null;
      }
    }
    return;
  }
  const asset = assetFor(file);
  const extra = asset?.palette?.role === "group" ? " and its colors" : "";
  if (!window.confirm('Delete "' + file.originalName + extra + '"? It leaves the library and stays in Deleted assets, where you can restore it.')) {
    return;
  }
  deletingAsset.value = true;
  dialogError.value = "";
  try {
    await api("/api/admin/assets/" + file.assetId, { method: "DELETE" });
    const memberIds = asset?.palette?.role === "group" ? asset.palette.memberIds : [];
    const removed = new Set([file.assetId, ...memberIds]);
    for (const section of draft.value.sections) {
      section.files = section.files.filter((item) => !item.assetId || !removed.has(item.assetId));
    }
    library.value = library.value.filter((item) => !removed.has(item.id));
    openFile.value = null;
    await persist(false);
    emit("created");
  } catch (caught) {
    dialogError.value = caught instanceof Error ? caught.message : "Could not delete the asset.";
  } finally {
    deletingAsset.value = false;
  }
}

async function loadLibrary(): Promise<void> {
  try {
    library.value = await api<LibraryAsset[]>("/api/admin/assets");
  } catch {
    library.value = [];
  }
}

function cleanPage(page: PageDocument): PageDocument {
  return {
    intro: page.intro,
    sections: page.sections.map((section) => {
      const blocks = layoutBlocks(section);
      const title = (blocks.find((block) => block.type === "title")?.body ?? "").trim().slice(0, 120);
      const body = blocks
        .filter((block) => block.type === "text")
        .map((block) => block.body.trim())
        .filter(Boolean)
        .join("\n\n")
        .slice(0, 32000);
      const groups = section.groups
        .map((group) => {
          const note = (group.note ?? "").trim().slice(0, TAB_NOTE_MAX);
          return {
            id: group.id,
            name: group.name.trim().slice(0, 40),
            ...(note ? { note } : {}),
          };
        })
        .filter((group) => group.name)
        .slice(0, 40);
      const groupIds = new Set(groups.map((group) => group.id));
      const cleaned: PageSection = {
        ...section,
        title,
        body,
        blocks,
        groups,
        files: section.files.map((file) => {
          const next = {
            ...file,
            colors: file.colors
              .map((row) => ({ label: row.label.trim(), value: row.value.trim() }))
              .filter((row) => row.label && row.value),
            styles: [...new Set(file.styles.map((style) => style.trim()).filter(Boolean))],
          };
          if (!file.groupId || !groupIds.has(file.groupId)) {
            delete next.groupId;
          }
          return next;
        }),
      };
      anchorAssetFiles(cleaned);
      return cleaned;
    }),
  };
}

function assetFor(file: PageFile): LibraryAsset | undefined {
  return file.assetId ? library.value.find((asset) => asset.id === file.assetId) : undefined;
}

const simplifiedLabel = computed(() =>
  props.simplifiedVersions.find((version) => version.id === props.simplifiedVersionId)?.name ?? "",
);

function fileInSimplified(file: PageFile): boolean {
  return Boolean(file.assetId && props.simplifiedAssetIds.includes(file.assetId));
}

function toggleFileSimplified(file: PageFile, include: boolean): void {
  if (file.assetId) {
    emit("simplifiedChange", file.assetId, include);
  }
}

function hexOf(asset: LibraryAsset): string {
  const value = asset.colors?.find((row) => row.label.trim().toLowerCase() === "hex")?.value.trim() ?? "";
  const match = value.match(/^#?([0-9a-fA-F]{6})$/);
  return match ? "#" + match[1] : "";
}

function colorName(asset: LibraryAsset): string {
  const fileName = asset.file?.originalName.replace(/\.[^.]+$/, "").trim();
  return fileName || asset.name.trim();
}

function assetForColorRef(ref: string): LibraryAsset | undefined {
  const key = ref.trim().toLowerCase();
  return colorAssets.value.find((asset) => asset.id === ref)
    ?? colorAssets.value.find((asset) => colorName(asset).toLowerCase() === key);
}

function findColor(ref: string): LibraryAsset | undefined {
  const match = assetForColorRef(ref);
  if (!match) {
    return undefined;
  }
  const key = colorName(match).toLowerCase();
  return colorChoices.value.find((asset) => colorName(asset).toLowerCase() === key) ?? match;
}

function sameColorRef(ref: string, asset: LibraryAsset): boolean {
  if (ref === asset.id || ref.trim().toLowerCase() === colorName(asset).toLowerCase()) {
    return true;
  }
  const other = assetForColorRef(ref);
  return Boolean(other && colorName(other).toLowerCase() === colorName(asset).toLowerCase());
}

function resolvedColors(combo: ColorCombination): { name: string; hex: string }[] {
  const seen = new Set<string>();
  const colors = [];
  for (const ref of combo.colorIds) {
    const asset = findColor(ref);
    const hex = asset ? hexOf(asset) : "";
    const key = asset ? colorName(asset).toLowerCase() : "";
    if (!asset || !hex || seen.has(key)) {
      continue;
    }
    seen.add(key);
    colors.push({ name: colorName(asset), hex });
  }
  return colors;
}

function combinationIncludes(combo: ColorCombination, asset: LibraryAsset): boolean {
  return combo.colorIds.some((ref) => sameColorRef(ref, asset));
}

function combinationOrder(combo: ColorCombination, asset: LibraryAsset): number {
  return resolvedColors(combo).findIndex((color) => color.name.toLowerCase() === colorName(asset).toLowerCase()) + 1;
}

function toggleCombinationColor(combo: ColorCombination, asset: LibraryAsset): void {
  const without = combo.colorIds.filter((ref) => !sameColorRef(ref, asset));
  if (combinationIncludes(combo, asset)) {
    combo.colorIds = without;
    return;
  }
  if (resolvedColors({ ...combo, colorIds: without }).length >= 4) {
    return;
  }
  combo.colorIds = [...without, asset.id];
}

function colorsOf(file: PageFile): ColorValue[] {
  const linked = assetFor(file)?.colors?.filter((row) => row.label.trim() && row.value.trim()) ?? [];
  const present = new Set(linked.map((row) => row.label.trim().toLowerCase()));
  const extra = file.colors.filter((row) => row.label.trim() && row.value.trim() && !present.has(row.label.trim().toLowerCase()));
  return orderColors([...linked, ...extra]);
}

function soloHex(file: PageFile): string {
  if (externalLink(file) || isCombinationFile(file) || assetFor(file)?.palette?.role === "group") {
    return "";
  }
  const hex = colorsOf(file).find((row) => row.label.trim().toLowerCase() === "hex")?.value.trim() ?? "";
  const match = hex.match(/^#?([0-9a-fA-F]{6})$/);
  return match ? "#" + match[1] : "";
}

function orderColors(rows: ColorValue[]): ColorValue[] {
  return rows.slice().sort((left, right) => {
    const leftIndex = COLOR_ORDER.indexOf(left.label.trim().toLowerCase());
    const rightIndex = COLOR_ORDER.indexOf(right.label.trim().toLowerCase());
    return (leftIndex === -1 ? COLOR_ORDER.length : leftIndex) - (rightIndex === -1 ? COLOR_ORDER.length : rightIndex);
  });
}

function normalizeColor(value: string): string {
  return value.replace(/^#/, "").replace(/[\s,]+/g, "").toLowerCase();
}

function visibleText(section: PageSection, body: string): string {
  return visibleBody({ ...section, body, kind: section.files.length > 0 ? "files" : section.kind });
}

function visibleBody(section: PageSection): string {
  if (section.kind !== "files" || !section.body) {
    return section.body;
  }
  const names = new Set<string>();
  const values = new Set<string>();
  for (const file of section.files) {
    const colors = colorsOf(file);
    if (colors.length === 0) {
      continue;
    }
    const stem = file.originalName.replace(/\.[^.]+$/, "").trim().toLowerCase();
    if (stem) {
      names.add(stem);
    }
    const assetName = assetFor(file)?.name.trim().toLowerCase();
    if (assetName) {
      names.add(assetName);
    }
    for (const color of colors) {
      const value = normalizeColor(color.value);
      if (value) {
        values.add(value);
      }
    }
  }
  if (names.size === 0 && values.size === 0) {
    return section.body;
  }
  return omitRichBlocks(section.body, (line) => coveredColorLine(line, names, values));
}

function coveredColorLine(line: string, names: Set<string>, values: Set<string>): boolean {
  const trimmed = line.trim();
  if (!/\b(HEX|RGB|CMYK|Pantone|RAL)\b/i.test(trimmed)) {
    return false;
  }
  const name = trimmed.split(/[—–]/)[0]?.trim().toLowerCase() ?? "";
  if (name && names.has(name)) {
    return true;
  }
  return trimmed.split(/[—–]/).slice(1).some((part) => {
    const value = normalizeColor(part.replace(/^(HEX|RGB|CMYK|Pantone|RAL)\s+/i, ""));
    return value.length > 0 && values.has(value);
  });
}

function stylesOf(file: PageFile): string[] {
  const linked = assetFor(file)?.fonts?.map((font) => font.style) ?? [];
  return linked.length > 0 ? linked : file.styles;
}

function fontDownloads(file: PageFile): FontStyle[] {
  return (assetFor(file)?.fonts ?? []).filter((font) => font.file);
}

function savedDownloads(file: PageFile) {
  return (assetFor(file)?.downloads ?? []).filter((item) => item.file);
}

const hydratedColorFiles = new Set<string>();

function ensureFileColors(file: PageFile): void {
  const assetColors = (assetFor(file)?.colors ?? []).filter((row) => row.label.trim());
  if (assetColors.length > 0 && !hydratedColorFiles.has(file.id)) {
    hydratedColorFiles.add(file.id);
    const extras = file.colors.filter((row) => row.label.trim() && !assetColors.some((item) => item.label.toLowerCase() === row.label.toLowerCase()));
    file.colors = [
      ...assetColors.map((row) => ({ label: row.label.trim(), value: row.value })),
      ...extras.map((row) => ({ label: row.label.trim(), value: row.value })),
    ];
  }
  for (const label of COLOR_LABELS) {
    if (!file.colors.some((row) => row.label.toLowerCase() === label.toLowerCase())) {
      file.colors.push({ label, value: "" });
    }
  }
}

function toggleFileStyle(file: PageFile, style: string): void {
  const exists = file.styles.some((item) => item.toLowerCase() === style.toLowerCase());
  file.styles = exists
    ? file.styles.filter((item) => item.toLowerCase() !== style.toLowerCase())
    : [...file.styles, style];
}

function downloadLabel(file: PageFile): string {
  if (externalLink(file)) {
    return "Open link";
  }
  return extension(file.originalName) === "TTF" ? "Download .ttf" : "Download";
}

function isCombinationFile(file: PageFile): boolean {
  return file.contentType === "combination" || Boolean(assetFor(file)?.combination);
}

function fileSwatches(file: PageFile): string[] {
  const asset = assetFor(file);
  if (asset?.combination) {
    return resolvedColors(asset.combination).map((color) => color.hex);
  }
  if (asset && !asset.file && hexOf(asset)) {
    return [hexOf(asset)];
  }
  return [];
}

function assetSwatches(asset: LibraryAsset): string[] {
  if (asset.combination) {
    return resolvedColors(asset.combination).map((color) => color.hex);
  }
  if (!asset.file && hexOf(asset)) {
    return [hexOf(asset)];
  }
  return [];
}

function fileCombinationColors(file: PageFile): { name: string; hex: string }[] {
  const combination = assetFor(file)?.combination;
  return combination ? resolvedColors(combination) : [];
}

function canDownloadFile(file: PageFile): boolean {
  if (embedHref(file)) {
    return false;
  }
  if (externalLink(file)) {
    return true;
  }
  if (isCombinationFile(file)) {
    return false;
  }
  if (fontDownloads(file).length || savedDownloads(file).length) {
    return true;
  }
  const asset = assetFor(file);
  return !asset || Boolean(asset.file || asset.link);
}

function shownFile(file: PageFile): { originalName: string; sizeBytes: number } {
  return assetFor(file)?.file ?? file;
}

function fileLabel(file: PageFile): string {
  const name = assetFor(file)?.name.trim() ?? "";
  return name || file.originalName;
}

function fileBadge(file: PageFile): string {
  if (isCombinationFile(file)) {
    return "MIX";
  }
  return externalLink(file) ? "LINK" : extension(shownFile(file).originalName);
}

async function copyEmbed(file: PageFile): Promise<void> {
  const snippet = embedSnippet(file);
  if (!snippet) {
    return;
  }
  const key = "embed:" + file.id;
  try {
    await navigator.clipboard.writeText(snippet);
    copiedKey.value = key;
  } catch {
    const area = document.createElement("textarea");
    area.value = snippet;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    if (!copied) {
      error.value = "Could not copy that code.";
      return;
    }
    copiedKey.value = key;
  }
  window.setTimeout(() => {
    if (copiedKey.value === key) {
      copiedKey.value = "";
    }
  }, 1500);
}

async function copyColor(fileId: string, color: ColorValue): Promise<void> {
  const key = fileId + ":" + color.label + ":" + color.value;
  try {
    await navigator.clipboard.writeText(color.value);
    copiedKey.value = key;
  } catch {
    const area = document.createElement("textarea");
    area.value = color.value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    if (!copied) {
      error.value = "Could not copy that value.";
      return;
    }
    copiedKey.value = key;
  }
  window.setTimeout(() => {
    if (copiedKey.value === key) {
      copiedKey.value = "";
    }
  }, 1500);
}

function downloadFontFile(assetId: string, font: FontStyle): void {
  if (!font.file) {
    return;
  }
  beginDownload([{
    extension: "TTF",
    href: "/api/admin/assets/" + assetId + "/fonts/" + font.id + "/file",
    name: font.file.originalName,
  }]);
}

function downloadLinkedFont(file: PageFile, style: string): void {
  const font = fontDownloads(file).find((item) => item.style === style);
  if (file.assetId && font) {
    downloadFontFile(file.assetId, font);
  }
}

function downloadLinkedFile(file: PageFile, downloadId: string): void {
  const item = savedDownloads(file).find((download) => download.id === downloadId);
  if (!file.assetId || !item?.file) {
    return;
  }
  beginDownload([{
    extension: fileExtension(item.file.originalName),
    href: packedFilePath("admin", file.assetId, { kind: "download", id: downloadId, label: item.name, originalName: item.file.originalName }),
    name: item.file.originalName,
  }]);
}

function fontDownloadLabel(file: PageFile, style: string): string {
  const font = fontDownloads(file).find((item) => item.style === style);
  const extension = font?.file?.originalName.split(".").pop()?.toLowerCase() ?? "";
  return extension === "otf" || extension === "ttf" ? "Download ." + extension : "Download";
}

function namedAssetFile(file: File): File {
  const type = file.type === "image/jpg" ? "image/jpeg" : file.type;
  const name = file.name.trim();
  if (name && type === file.type) {
    return file;
  }
  const known: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/svg+xml": "svg",
    "image/tiff": "tiff",
    "application/pdf": "pdf",
    "video/mp4": "mp4",
    "video/quicktime": "mov",
    "font/ttf": "ttf",
    "font/otf": "otf",
    "application/zip": "zip",
    "text/plain": "txt",
  };
  const extension = known[type] || "";
  const nextName = name || "Pasted file" + (extension ? "." + extension : "");
  return new File([file], nextName, { type: type || "application/octet-stream" });
}

async function addAssetFiles(item: PageSection, files: File[], blockId = ""): Promise<void> {
  const accepted = files.filter((file) => file.size > 0).map(namedAssetFile);
  if (!accepted.length) {
    error.value = files.length ? "The file is empty." : "";
    return;
  }
  if (assetBusyId.value) {
    return;
  }
  error.value = "";
  assetBusyId.value = item.id;
  let added = 0;
  let failure = "";
  try {
    for (const file of accepted) {
      const savedFile = await uploadFile<PageFile>("/api/admin/categories/" + props.folderId + "/page/files", file);
      const next = { ...savedFile, colors: savedFile.colors ?? [], styles: savedFile.styles ?? [] };
      if (folderKind.value === "color") {
        ensureFileColors(next);
      }
      item.files.push(withActiveGroup(next, item, blockId));
      added += 1;
    }
  } catch (caught) {
    failure = caught instanceof Error ? caught.message : "The file could not be added.";
  } finally {
    assetBusyId.value = "";
    if (added) {
      await persist(false);
    }
    if (failure) {
      error.value = failure;
    } else {
      flushTypeTabLimit();
    }
  }
}

async function addDownload(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = "";
  const item = draft.value.sections.find((section) => section.id === pickerSectionId.value);
  if (!files.length || !item) {
    return;
  }
  await addAssetFiles(item, files, pickerBlockId.value);
  if (!error.value) {
    closePicker();
  }
}

async function chooseAsset(asset: LibraryAsset): Promise<void> {
  const item = draft.value.sections.find((section) => section.id === pickerSectionId.value);
  if (!item || !canPickLibraryAsset(asset) || item.files.some((file) => file.assetId === asset.id)) {
    return;
  }
  error.value = "";
  const next: PageFile = {
    id: crypto.randomUUID(),
    assetId: asset.id,
    originalName: asset.file?.originalName || asset.name,
    contentType: asset.file?.contentType || (asset.combination ? "combination" : "text/uri-list"),
    sizeBytes: asset.file?.sizeBytes ?? 0,
    colors: asset.colors ?? [],
    styles: (asset.fonts ?? []).map((font) => font.style),
  };
  if (folderKind.value === "color") {
    ensureFileColors(next);
  }
  item.files.push(withActiveGroup(next, item, pickerBlockId.value));
  closePicker();
  await persist(false);
  flushTypeTabLimit();
}

async function addLink(): Promise<void> {
  const href = normalizeAssetLink(linkDraft.value);
  if (!href) {
    linkError.value = "Use an http or https link.";
    return;
  }
  const item = draft.value.sections.find((section) => section.id === pickerSectionId.value);
  if (!item) {
    return;
  }
  const label = linkName.value.trim() || new URL(href).hostname.replace(/^www\./, "");
  savingLink.value = true;
  linkError.value = "";
  error.value = "";
  try {
    const created = await api<LibraryAsset>("/api/admin/assets", {
      method: "POST",
      body: JSON.stringify({
        name: label,
        categoryId: props.folderId,
        status: "published",
        link: href,
      }),
    });
    library.value = [created, ...library.value.filter((asset) => asset.id !== created.id)];
    emit("created");
    await chooseAsset(created);
  } catch (caught) {
    linkError.value = caught instanceof Error ? caught.message : "The link could not be saved.";
  } finally {
    savingLink.value = false;
  }
}

function removeImage(item: PageSection, imageId: string): void {
  const image = item.images.find((entry) => entry.id === imageId);
  const label = image?.originalName || "this picture";
  if (!window.confirm('Delete "' + label + '"? This cannot be undone.')) {
    return;
  }
  item.images = item.images.filter((entry) => entry.id !== imageId);
}

function rememberPictureDrop(next: { sectionId: string; blockId: string; imageId: string; position: "before" | "after" } | null): void {
  const current = pictureOrderDrop.value;
  if (!next) {
    pictureOrderDrop.value = null;
    return;
  }
  if (current && current.sectionId === next.sectionId && current.blockId === next.blockId && current.imageId === next.imageId && current.position === next.position) {
    return;
  }
  pictureOrderDrop.value = next;
}

function pictureIndex(section: PageSection, blockId: string, imageId: string): number {
  return blockPictures(section, blockId).findIndex((image) => image.id === imageId);
}

function pictureSlotClass(sectionId: string, imageId: string): string {
  const hint = pictureOrderDrop.value;
  if (!hint || hint.sectionId !== sectionId || hint.imageId !== imageId) {
    return "";
  }
  return hint.position === "before"
    ? "shadow-[inset_4px_0_0_0_#00665A]"
    : "shadow-[inset_-4px_0_0_0_#00665A]";
}

function movePicture(item: PageSection, blockId: string, imageId: string, direction: -1 | 1): void {
  const visible = blockPictures(item, blockId);
  const index = visible.findIndex((image) => image.id === imageId);
  const image = visible[index];
  const neighbor = visible[index + direction];
  if (!image || !neighbor) {
    return;
  }
  item.images = placePicture(item.images, image, image.blockId || blockId, neighbor.id, direction < 0 ? "before" : "after");
}

function allowPictureReorder(section: PageSection, blockId: string, event: DragEvent): void {
  if (!draggedImage.value || draggedBlock.value || draggedFile.value || draggedSectionId.value) {
    return;
  }
  const grid = event.currentTarget;
  if (!(grid instanceof HTMLElement)) {
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "move";
  }
  const cards = [...grid.querySelectorAll<HTMLElement>("[data-picture-id]")].flatMap((card) => {
    const id = card.dataset.pictureId ?? "";
    if (!id) {
      return [];
    }
    const rect = card.getBoundingClientRect();
    return [{ id, left: rect.left, top: rect.top, width: rect.width, height: rect.height }];
  });
  const slot = pictureDropSlot(cards, event.clientX, event.clientY);
  rememberPictureDrop({
    sectionId: section.id,
    blockId,
    imageId: slot?.id ?? "",
    position: slot?.position ?? "after",
  });
}

function relocatePicture(source: PageSection, target: PageSection, image: PageImage, blockId: string, targetId: string, position: "before" | "after"): void {
  const placed = placePicture(target.images, image, blockId, targetId, position);
  if (source.id === target.id) {
    source.images = placed;
    return;
  }
  source.images = source.images.filter((item) => item.id !== image.id);
  target.images = placed;
}

function finishPictureReorder(section: PageSection, blockId: string, event: DragEvent): void {
  const drag = draggedImage.value;
  const hint = pictureOrderDrop.value;
  if (!drag || isOsFileDrag(event)) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  pictureOrderDrop.value = null;
  dropTargetId.value = "";
  if (!hint || hint.sectionId !== section.id || hint.blockId !== blockId || hint.imageId === drag.imageId) {
    return;
  }
  const source = draft.value.sections.find((item) => item.id === drag.sectionId);
  const image = source?.images.find((item) => item.id === drag.imageId);
  if (!source || !image) {
    return;
  }
  relocatePicture(source, section, image, blockId, hint.imageId, hint.position);
}

function startImageDrag(sectionId: string, imageId: string, event: DragEvent): void {
  if (event.target instanceof Element && event.target.closest("button")) {
    event.preventDefault();
    return;
  }
  draggedImage.value = { sectionId, imageId };
  event.dataTransfer?.setData("text/plain", imageId);
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "copyMove";
  }
  const card = event.currentTarget;
  if (card instanceof HTMLElement) {
    card.style.opacity = "0.4";
    draggedImageEl = card;
  }
}

function endImageDrag(): void {
  draggedImage.value = null;
  dropTargetId.value = "";
  pictureOrderDrop.value = null;
  if (draggedImageEl) {
    draggedImageEl.style.opacity = "";
    draggedImageEl = null;
  }
}

function onAssetFilesDrop(section: PageSection, block: PageBlock, event: DragEvent): void {
  if (draggedBlock.value || draggedFile.value || draggedSectionId.value) {
    return;
  }
  event.stopPropagation();
  void dropImageOnFiles(section, block.id, event);
}

function allowImageDrop(section: PageSection, blockId: string, event: DragEvent): void {
  if (draggedBlock.value || draggedFile.value || draggedSectionId.value || !draggedImage.value || !section.blocks.some((block) => block.type === "assets")) {
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "copy";
  }
  dropTargetId.value = blockId;
}

function leaveImageDrop(blockId: string, event: DragEvent): void {
  const next = event.relatedTarget;
  if (next instanceof Node && event.currentTarget instanceof Node && event.currentTarget.contains(next)) {
    return;
  }
  if (dropTargetId.value === blockId) {
    dropTargetId.value = "";
  }
}

async function dropImageOnFiles(target: PageSection, blockId: string, event: DragEvent): Promise<void> {
  if (isOsFileDrag(event)) {
    event.preventDefault();
    assetDropId.value = "";
    void addAssetFiles(target, Array.from(event.dataTransfer?.files ?? []), blockId);
    return;
  }
  event.preventDefault();
  const drag = draggedImage.value;
  dropTargetId.value = "";
  draggedImage.value = null;
  if (!drag || !target.blocks.some((block) => block.type === "assets")) {
    return;
  }
  const source = draft.value.sections.find((section) => section.id === drag.sectionId);
  const image = source?.images.find((item) => item.id === drag.imageId);
  if (!source || !image || target.files.some((file) => file.storageKey === image.storageKey)) {
    return;
  }
  error.value = "";
  let sizeBytes = 0;
  try {
    const response = await fetch(imageUrl(image.id), { credentials: "same-origin" });
    if (!response.ok) {
      throw new Error("The photo could not be added.");
    }
    sizeBytes = (await response.blob()).size;
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The photo could not be added.";
    return;
  }
  target.files.push(withActiveGroup({
    id: crypto.randomUUID(),
    storageKey: image.storageKey,
    originalName: image.originalName,
    contentType: image.contentType,
    sizeBytes,
    colors: [],
    styles: [],
  }, target, blockId));
  await persist(false);
  flushTypeTabLimit();
}

function removeDownload(item: PageSection, fileId: string): void {
  const file = item.files.find((entry) => entry.id === fileId);
  const label = file ? fileLabel(file) : "this file";
  if (!window.confirm('Delete "' + label + '" from this page? This cannot be undone.')) {
    return;
  }
  item.files = item.files.filter((entry) => entry.id !== fileId);
  pruneFileSelection();
}

function removeAllDownloads(item: PageSection, blockId: string): void {
  const owned = blockFiles(item, blockId);
  const count = owned.length;
  if (count === 0) {
    return;
  }
  const noun = count === 1 ? "asset" : "assets";
  if (!window.confirm("Remove all " + count + " " + noun + " from this block? This takes them off this page. Assets already in the library stay there. This cannot be undone.")) {
    return;
  }
  const ids = new Set(owned.map((file) => file.id));
  item.files = item.files.filter((file) => !ids.has(file.id));
  pruneFileSelection();
}

async function clearPage(): Promise<void> {
  if (clearing.value) {
    return;
  }
  const name = (nameDraft.value.trim() || props.folderName).trim() || "this page";
  if (!window.confirm('Delete all content on "' + name + '"? The text and pictures on this page will be removed. Every asset in this folder, and every asset this page includes, will be removed from the whole hub and kept in Deleted assets, where you can restore it.')) {
    return;
  }
  clearing.value = true;
  error.value = "";
  pageEpoch += 1;
  try {
    await api("/api/admin/categories/" + props.folderId + "/page", { method: "DELETE" });
    saved.value = blankPage();
    adoptPage(blankPage());
    nameDraft.value = props.folderName;
    previewing.value = false;
    editing.value = true;
    openFile.value = null;
    gallery.value = null;
    publishOutline();
    storedArrangement.value = sectionArrangementKey(draft.value.sections);
    void folders.loadOutlines();
    emit("created");
    try {
      library.value = await api<LibraryAsset[]>("/api/admin/assets");
    } catch {
      library.value = [];
    }
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The page could not be cleared.";
  } finally {
    clearing.value = false;
  }
}

function markSavedInPlace(): void {
  savedInPlace.value = true;
  window.clearTimeout(savedNoticeTimer);
  savedNoticeTimer = window.setTimeout(() => {
    savedInPlace.value = false;
  }, 2200);
}

async function saveDocument(stayInEditor: boolean): Promise<void> {
  if (saving.value) {
    return;
  }
  error.value = "";
  savedInPlace.value = false;
  window.clearTimeout(savedNoticeTimer);
  const next = nameDraft.value.trim();
  if (!next) {
    error.value = "The page needs a name.";
    return;
  }
  const scrollY = window.scrollY;
  await persist(false);
  if (error.value) {
    return;
  }
  const renamed = await commitName(next);
  if (!renamed) {
    return;
  }
  if (stayInEditor) {
    markSavedInPlace();
    await nextTick();
    window.scrollTo(0, scrollY);
    return;
  }
  editing.value = false;
}

function saveAndStay(): Promise<void> {
  return saveDocument(true);
}

function savePage(): Promise<void> {
  return saveDocument(false);
}

async function persist(closeEditor: boolean): Promise<void> {
  settleOpenTab();
  if (draft.value.sections.some((section) => section.groups.some((group) => !group.name.trim()))) {
    error.value = "Name each tab before saving.";
    return;
  }
  const folderId = props.folderId;
  const sentKey = sectionArrangementKey(draft.value.sections);
  pageEpoch += 1;
  saving.value = true;
  error.value = "";
  try {
    const savedPage = await api<{ document: PageDocument }>("/api/admin/categories/" + folderId + "/page", {
      method: "PUT",
      body: JSON.stringify(cleanPage(draft.value)),
    });
    if (folderId !== props.folderId) {
      return;
    }
    const document = normalize(savedPage.document);
    saved.value = document;
    storedArrangement.value = sectionArrangementKey(document.sections);
    if (sectionArrangementKey(draft.value.sections) !== sentKey) {
      await writeArrangementNow(folderId);
    } else {
      adoptPage(copyPage(saved.value));
      publishOutline();
    }
    if (folderKind.value === "color") {
      if (!closeEditor) {
        for (const section of draft.value.sections) {
          for (const file of section.files) {
            ensureFileColors(file);
          }
        }
      }
      await loadLibrary();
    }
    void folders.loadOutlines();
    emit("created");
    if (closeEditor) {
      editing.value = false;
    }
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The page could not be saved.";
  } finally {
    finishSaving();
  }
}

const folderCategory = computed(() => folders.categories.find((item) => item.id === props.folderId) ?? null);
const isRootFolder = computed(() => folderCategory.value !== null && folderCategory.value.parentId === null);
const savedCover = computed(() => folderCategory.value?.cover ?? "");
const coverPreview = computed(() => (
  savedCover.value && savedCover.value !== "palette"
    ? "/api/admin/categories/" + props.folderId + "/cover?v=" + coverVersion.value
    : ""
));
const coverSwatches = computed(() => {
  if (savedCover.value !== "palette") {
    return [];
  }
  const group = library.value.find((asset) => asset.id === folderCategory.value?.coverAssetId);
  return group ? paletteSwatches(group) : [];
});
const pageCoverChoices = computed(() => draft.value.sections.flatMap((section) => section.images).filter((image) => !isPreviewVideo(image.contentType, image.originalName)));
const paletteCoverChoices = computed(() => library.value.filter((asset) => (
  asset.categoryId === props.folderId && asset.palette?.role === "group"
)));
const assetCoverChoices = computed(() => library.value.filter((asset) => (
  asset.categoryId === props.folderId && asset.palette?.role !== "group" && isLogo(asset.file?.contentType ?? "", asset.file?.originalName ?? "")
)));

function paletteSwatches(asset: LibraryAsset): string[] {
  if (asset.palette?.role !== "group") {
    return [];
  }
  return asset.palette.memberIds.flatMap((id) => {
    const member = library.value.find((item) => item.id === id);
    return member ? [hexOf(member) || "#e4e4e7"] : [];
  });
}

async function rememberCover(): Promise<void> {
  coverVersion.value += 1;
  await folders.refresh();
}

async function choosePageCover(image: PageImage): Promise<void> {
  const contentType = image.contentType === "image/jpg" ? "image/jpeg" : image.contentType;
  await saveCover({ storageKey: image.storageKey, contentType });
}

async function chooseAssetCover(asset: LibraryAsset): Promise<void> {
  await saveCover({ assetId: asset.id });
}

async function saveCover(body: { storageKey: string; contentType: string } | { assetId: string }): Promise<void> {
  coverBusy.value = true;
  coverError.value = "";
  try {
    await api("/api/admin/categories/" + props.folderId + "/cover", {
      method: "POST",
      body: JSON.stringify(body),
    });
    coverPicker.value = false;
    await rememberCover();
  } catch (caught) {
    coverError.value = caught instanceof Error ? caught.message : "The cover could not be saved.";
  } finally {
    coverBusy.value = false;
  }
}

async function uploadCover(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) {
    return;
  }
  coverBusy.value = true;
  coverError.value = "";
  try {
    await uploadFile("/api/admin/categories/" + props.folderId + "/cover", file);
    await rememberCover();
  } catch (caught) {
    coverError.value = caught instanceof Error ? caught.message : "The image could not be uploaded.";
  } finally {
    coverBusy.value = false;
  }
}

async function clearCover(): Promise<void> {
  coverBusy.value = true;
  coverError.value = "";
  try {
    await api("/api/admin/categories/" + props.folderId + "/cover", { method: "DELETE" });
    await rememberCover();
  } catch (caught) {
    coverError.value = caught instanceof Error ? caught.message : "The cover could not be removed.";
  } finally {
    coverBusy.value = false;
  }
}

function imageUrl(imageId: string): string {
  return "/api/admin/categories/" + props.folderId + "/page/images/" + imageId;
}

function openPictures(images: PageImage[], index: number): void {
  gallery.value = { images, index };
}

function fileUrl(fileId: string): string {
  return "/api/admin/categories/" + props.folderId + "/page/files/" + fileId;
}

function liveContentType(file: PageFile): string {
  return assetFor(file)?.file?.contentType || file.contentType;
}

function previewUrl(file: PageFile): string {
  const live = assetFor(file)?.file;
  if (file.assetId) {
    return inlineFileSrc("/api/admin/assets/" + file.assetId + "/file", live ?? file);
  }
  return inlineFileSrc(fileUrl(file.id), file);
}

function assetPreviewUrl(asset: { id: string; file: { originalName: string; sizeBytes: number } | null }): string {
  return inlineFileSrc("/api/admin/assets/" + asset.id + "/file", asset.file);
}

function siblingDownloads(): DownloadFile[] {
  return [
    ...draft.value.sections.flatMap((section) => section.files.flatMap((item) => (canDownloadFile(item) && !externalLink(item)
      ? [{
          name: item.originalName,
          href: item.assetId ? "/api/admin/assets/" + item.assetId + "/file" : fileUrl(item.id),
          sizeBytes: item.sizeBytes,
        }]
      : []))),
    ...library.value.flatMap((asset) => (asset.file
      ? [{
          name: asset.file.originalName,
          href: "/api/admin/assets/" + asset.id + "/file",
          sizeBytes: asset.file.sizeBytes,
        }]
      : [])),
  ];
}

async function downloadPageFile(file: PageFile): Promise<void> {
  const link = externalLink(file);
  if (link) {
    window.open(link, "_blank", "noopener,noreferrer");
    return;
  }
  if (library.value.length === 0) {
    try {
      library.value = await api<LibraryAsset[]>("/api/admin/assets");
    } catch {
      library.value = [];
    }
  }
  const asset = file.assetId ? assetFor(file) : undefined;
  if (file.assetId && asset && packedFiles(asset).length) {
    beginDownload([{
      extension: "ZIP",
      href: archivePath("admin", file.assetId),
      name: zipFileName(asset.name || "download"),
    }]);
    return;
  }
  const href = file.assetId ? "/api/admin/assets/" + file.assetId + "/file" : fileUrl(file.id);
  openDownload(file.originalName, href, siblingDownloads());
}

function isLogo(contentType: string, name = ""): boolean {
  return isPreviewImage(contentType, name);
}

function isMotion(contentType: string, name = ""): boolean {
  return isPreviewVideo(contentType, name);
}

function extension(name: string): string {
  const raw = name.split(".").pop()?.toUpperCase() ?? "FILE";
  return raw === "JPEG" ? "JPG" : raw.slice(0, 8);
}

function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return bytes + " B";
  }
  if (bytes < 1024 * 1024) {
    return (bytes / 1024).toFixed(1) + " KB";
  }
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}
</script>

<template>
  <section class="mt-4">
    <div class="sticky z-20 -mx-5 border-b border-zinc-200 bg-zinc-50 px-5 py-3 sm:-mx-8 sm:px-8" style="top: var(--page-sticky-top, 8rem)">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <form
        v-if="renaming"
        class="flex min-w-0 items-baseline gap-2"
        @submit.prevent="saveRename"
      >
        <input
          :ref="focusName"
          v-model="nameDraft"
          class="min-w-0 max-w-md rounded-lg border border-zinc-300 bg-white px-2 py-1 text-lg font-semibold"
          aria-label="Page name"
          maxlength="80"
          autocomplete="off"
          @blur="saveRename"
          @keydown.esc.prevent="cancelRename"
        >
        <span class="text-lg font-semibold text-zinc-400">page</span>
      </form>
      <h2
        v-else
        class="min-w-0 text-lg font-semibold"
      >
        <span v-if="previewing">Stakeholder preview</span>
        <span v-else-if="editing">{{ (nameDraft.trim() || folderName) + " page" }}</span>
        <button
          v-else
          class="inline-flex max-w-full items-baseline gap-2 text-left"
          type="button"
          @click="startRename"
        >
          <span>{{ folderName }} page</span>
          <span class="text-xs font-medium text-zinc-400">Edit name</span>
        </button>
      </h2>
      <div class="flex gap-2">
        <button
          v-if="!previewing"
          class="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
          type="button"
          @click="openNotes()"
        >
          {{ pageNoteMark ? "Tasks & Comments · " + pageNoteMark.label : "Tasks & Comments" }}
        </button>
        <button
          class="rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 disabled:opacity-50"
          type="button"
          :disabled="clearing"
          @click="clearPage"
        >
          {{ clearing ? "Clearing…" : "Clear page" }}
        </button>
        <button
          class="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
          type="button"
          @click="scrollToAssets"
        >
          All assets
        </button>
        <button
          v-if="!previewing"
          class="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
          type="button"
          @click="editing ? (editing = false) : openEditor()"
        >
          {{ editing ? "Close editor" : "Edit page" }}
        </button>
        <button
          class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid"
          type="button"
          @click="togglePreview"
        >
          {{ previewing ? "Close preview" : "Preview" }}
        </button>
      </div>
    </div>
    </div>

    <p
      v-if="error"
      class="mt-3 text-sm text-red-700"
      role="alert"
    >
      {{ error }}
    </p>

    <div
      v-if="isRootFolder && !previewing"
      class="mt-4 flex flex-wrap items-center gap-4 rounded-2xl border border-zinc-200 bg-white p-4"
    >
      <div class="flex h-24 w-40 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-zinc-100">
        <img
          v-if="coverPreview"
          class="h-full w-full object-cover"
          :src="coverPreview"
          alt=""
        >
        <span
          v-else-if="coverSwatches.length"
          class="flex h-full w-full"
        >
          <span
            v-for="(hex, index) in coverSwatches"
            :key="hex + index"
            class="h-full min-w-0 flex-1"
            :style="{ backgroundColor: hex }"
          />
        </span>
        <span
          v-else
          class="px-3 text-center text-xs text-zinc-500"
        >Automatic</span>
      </div>
      <div class="min-w-0 flex-1">
        <p class="text-sm font-medium">
          Cover in the user library
        </p>
        <p class="mt-1 max-w-xl text-sm text-zinc-500">
          This is the folder card people see. Choose a photo from this page, an image, a palette, or upload a new one.
        </p>
        <div class="mt-3 flex flex-wrap gap-2">
          <button
            class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50"
            type="button"
            :disabled="coverBusy"
            @click="coverPicker = true"
          >
            Choose a cover
          </button>
          <button
            class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50"
            type="button"
            :disabled="coverBusy"
            @click="coverInput?.click()"
          >
            Upload
          </button>
          <button
            v-if="savedCover"
            class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50"
            type="button"
            :disabled="coverBusy"
            @click="clearCover"
          >
            Use automatic
          </button>
        </div>
        <input
          ref="coverInput"
          class="hidden"
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
          @change="uploadCover"
        >
        <p
          v-if="coverError"
          class="mt-2 text-sm text-red-700"
          role="alert"
        >
          {{ coverError }}
        </p>
      </div>
    </div>

    <Teleport to="body">
      <div
        v-if="coverPicker"
        class="fixed inset-0 z-50 flex items-end justify-center bg-squid/40 p-4 sm:items-center"
        @click.self="coverPicker = false"
      >
        <div
          class="flex max-h-[80vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cover-picker-title"
        >
          <div class="flex items-center justify-between gap-3 px-5 py-4">
            <h3
              id="cover-picker-title"
              class="text-lg font-semibold"
            >
              Choose the cover
            </h3>
            <button
              class="rounded-lg px-3 py-2 text-sm"
              type="button"
              @click="coverPicker = false"
            >
              Close
            </button>
          </div>
          <div class="space-y-6 overflow-y-auto px-5 pb-5">
            <section>
              <h4 class="text-sm font-medium">
                Photos on this page
              </h4>
              <ul
                v-if="pageCoverChoices.length"
                class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3"
              >
                <li
                  v-for="image in pageCoverChoices"
                  :key="image.id"
                >
                  <button
                    class="block w-full overflow-hidden rounded-xl border border-zinc-200 text-left disabled:opacity-50"
                    type="button"
                    :disabled="coverBusy"
                    @click="choosePageCover(image)"
                  >
                    <span class="flex aspect-[5/3] items-center justify-center bg-zinc-100">
                      <img
                        class="h-full w-full object-cover"
                        :src="imageUrl(image.id)"
                        :alt="image.originalName"
                      >
                    </span>
                    <span class="block truncate px-2 py-2 text-xs">{{ image.originalName }}</span>
                  </button>
                </li>
              </ul>
              <p
                v-else
                class="mt-2 text-sm text-zinc-500"
              >
                This page has no photos yet.
              </p>
            </section>
            <section>
              <h4 class="text-sm font-medium">
                Palettes in this folder
              </h4>
              <ul
                v-if="paletteCoverChoices.length"
                class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3"
              >
                <li
                  v-for="asset in paletteCoverChoices"
                  :key="asset.id"
                >
                  <button
                    class="block w-full overflow-hidden rounded-xl border border-zinc-200 bg-white text-left disabled:opacity-50"
                    type="button"
                    :disabled="coverBusy"
                    @click="chooseAssetCover(asset)"
                  >
                    <span class="flex aspect-[5/3] overflow-hidden bg-zinc-100">
                      <span
                        v-for="(hex, index) in paletteSwatches(asset)"
                        :key="asset.id + index"
                        class="h-full min-w-0 flex-1"
                        :style="{ backgroundColor: hex }"
                      />
                    </span>
                    <span class="block truncate px-2 py-2 text-xs font-medium">{{ asset.name }}</span>
                  </button>
                </li>
              </ul>
              <p
                v-else
                class="mt-2 text-sm text-zinc-500"
              >
                This folder has no palettes yet.
              </p>
            </section>
            <section>
              <h4 class="text-sm font-medium">
                Image assets in this folder
              </h4>
              <ul
                v-if="assetCoverChoices.length"
                class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3"
              >
                <li
                  v-for="asset in assetCoverChoices"
                  :key="asset.id"
                >
                  <button
                    class="block w-full overflow-hidden rounded-xl border border-zinc-200 text-left disabled:opacity-50"
                    type="button"
                    :disabled="coverBusy"
                    @click="chooseAssetCover(asset)"
                  >
                    <span class="flex aspect-[5/3] items-center justify-center bg-zinc-100">
                      <img
                        class="h-full w-full object-cover"
                        :src="assetPreviewUrl(asset)"
                        :alt="asset.name"
                      >
                    </span>
                    <span class="block truncate px-2 py-2 text-xs">{{ asset.name }}</span>
                  </button>
                </li>
              </ul>
              <p
                v-else
                class="mt-2 text-sm text-zinc-500"
              >
                This folder has no image assets yet.
              </p>
            </section>
          </div>
        </div>
      </div>
    </Teleport>

    <div
      v-if="previewing"
      class="mt-4 space-y-4"
    >
      <div class="rounded-2xl border border-zinc-200 bg-white p-6 sm:p-8">
        <p class="text-xs font-medium uppercase tracking-wide text-zinc-400">
          What stakeholders see in the library
        </p>
        <h3 class="mt-2 text-3xl font-semibold tracking-tight">
          {{ folderName }}
        </h3>
        <RichText
          v-if="draft.intro"
          class="mt-4 max-w-3xl text-base leading-7 text-zinc-700"
          :text="draft.intro"
        />
      </div>
      <article
        v-for="item in arrangedSections"
        :id="'section-' + item.id"
        :key="item.id"
        class="scroll-mt-56 bg-white shadow-sm"
        :class="isSubtitle(item) ? 'ml-8 rounded-xl border border-pea/50 p-4 sm:p-5' : 'rounded-2xl border border-zinc-200 p-5 sm:p-6'"
      >
        <div class="grid grid-cols-1 items-start gap-x-4 md:grid-cols-6">
        <template
          v-for="block in item.blocks"
          :key="block.id"
        >
          <h4
            v-if="block.type === 'title' && shownTitle(item, block)"
            class="border-l-4 border-pea pl-3 font-semibold first:mt-0"
            :class="[isSubtitle(item) ? 'mt-6 text-base' : 'mt-8 text-xl', blockColumnClass(block)]"
          >
            {{ shownTitle(item, block) }}
          </h4>
          <RichText
            v-else-if="block.type === 'text' && visibleText(item, block.body)"
            class="mt-3 max-w-3xl leading-7 text-zinc-700"
            :class="blockColumnClass(block)"
            :text="visibleText(item, block.body)"
          />
          <div
            v-else-if="block.type === 'assets' && blockFiles(item, block.id).length"
            class="mt-3"
            :class="blockColumnClass(block)"
          >
          <FileGroupTabs
            :groups="viewTabs(item)"
            :model-value="viewGroupTab[block.id] ?? ''"
            @update:model-value="pickViewTab(block.id, $event)"
          />
          <p
            v-if="viewFiles(item, block.id).length === 0"
            class="rounded-xl border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-500"
          >
            No files in this tab.
          </p>
          <div
            v-else
            class="grid gap-3"
            :class="viewFiles(item, block.id).some((file) => soloHex(file)) ? 'sm:grid-cols-2 lg:grid-cols-3' : 'sm:grid-cols-2'"
          >
          <div
            v-for="file in viewFiles(item, block.id)"
            :key="file.id"
            class="rounded-xl border border-zinc-200 p-3"
            :class="soloHex(file) ? '' : viewFiles(item, block.id).some((entry) => soloHex(entry)) ? 'lg:col-span-2' : ''"
          >
            <button
              class="w-full text-left"
              type="button"
              @click="openPageItem(file)"
            >
              <span
                class="relative flex items-center justify-center overflow-hidden rounded-lg"
                :class="soloHex(file) ? 'h-14' : 'h-36 bg-zinc-100'"
                :style="soloHex(file) ? { backgroundColor: soloHex(file) } : undefined"
              >
                <template v-if="!soloHex(file)">
                  <SwatchStrip
                    v-if="fileSwatches(file).length && !isLogo(liveContentType(file), shownFile(file).originalName) && !isMotion(liveContentType(file), shownFile(file).originalName)"
                    :colors="fileSwatches(file)"
                  />
                  <video
                    v-else-if="isMotion(liveContentType(file), shownFile(file).originalName)"
                    class="pointer-events-none max-h-32 max-w-full object-contain"
                    :src="previewUrl(file)"
                    muted
                    playsinline
                    preload="metadata"
                    tabindex="-1"
                  />
                  <img
                    v-else-if="isLogo(liveContentType(file), shownFile(file).originalName)"
                    class="max-h-32 max-w-full object-contain"
                    :src="previewUrl(file)"
                    :alt="fileLabel(file)"
                  >
                  <FileKindMark
                    v-else
                    :kind="fileBadge(file)"
                  />
                </template>
              </span>
              <span
                class="block truncate text-sm font-medium"
                :class="soloHex(file) ? 'mt-2' : 'mt-3'"
              >{{ fileLabel(file) }}</span>
              <span class="text-xs text-zinc-500">{{ fileBadge(file) }}<template v-if="!externalLink(file) && !isCombinationFile(file)"> · {{ formatSize(shownFile(file).sizeBytes) }}</template><template v-if="!(viewGroupTab[block.id]) && groupName(item, file)"> · {{ groupName(item, file) }}</template></span>
              <AssetDate :value="assetFor(file)?.createdAt" />
            </button>
            <ul
              v-if="colorsOf(file).length"
              :class="soloHex(file) ? 'mt-2 space-y-0.5' : 'mt-3 space-y-1'"
            >
              <li
                v-for="color in colorsOf(file)"
                :key="color.label + color.value"
                class="flex items-center gap-2"
              >
                <span class="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-400">{{ color.label }}</span>
                <span class="min-w-0 flex-1 font-mono text-xs" :class="soloHex(file) ? 'break-words' : 'truncate'">{{ color.value }}</span>
                <button
                  class="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                  type="button"
                  :aria-label="copiedKey === file.id + ':' + color.label + ':' + color.value ? 'Copied' : 'Copy ' + color.label + ' ' + color.value"
                  :title="copiedKey === file.id + ':' + color.label + ':' + color.value ? 'Copied' : 'Copy ' + color.label"
                  @click="copyColor(file.id, color)"
                >
                  <svg
                    v-if="copiedKey === file.id + ':' + color.label + ':' + color.value"
                    class="h-3.5 w-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  <svg
                    v-else
                    class="h-3.5 w-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <rect
                      x="9"
                      y="9"
                      width="11"
                      height="11"
                      rx="2"
                    />
                    <path d="M5 15V5a2 2 0 0 1 2-2h10" />
                  </svg>
                </button>
              </li>
            </ul>
            <ul
              v-if="stylesOf(file).length || fontDownloads(file).length"
              class="mt-3 space-y-1"
            >
              <li
                v-for="style in stylesOf(file)"
                :key="style"
                class="flex items-center justify-between gap-2 text-sm"
              >
                <span>{{ style }}</span>
                <button
                  v-if="file.assetId && fontDownloads(file).find((font) => font.style === style)"
                  class="btn-download"
                  type="button"
                  @click="downloadLinkedFont(file, style)"
                >
                  {{ fontDownloadLabel(file, style) }}
                </button>
              </li>
            </ul>
            <ul
              v-if="savedDownloads(file).length"
              class="mt-3 space-y-1"
            >
              <li
                v-for="item in savedDownloads(file)"
                :key="item.id"
                class="flex items-center justify-between gap-2 text-sm"
              >
                <span>{{ item.name }}</span>
                <button
                  class="btn-download"
                  type="button"
                  @click="downloadLinkedFile(file, item.id)"
                >
                  {{ item.file ? downloadExtensionLabel(item.file.originalName) : "Download" }}
                </button>
              </li>
            </ul>
            <div
              v-if="embedSnippet(file)"
              :class="soloHex(file) ? 'mt-2' : 'mt-3'"
            >
              <p class="break-all rounded-lg bg-zinc-100 px-3 py-2 font-mono text-xs">
                {{ embedSnippet(file) }}
              </p>
              <button
                class="btn-download mt-2"
                type="button"
                @click="copyEmbed(file)"
              >
                {{ copiedKey === "embed:" + file.id ? "Copied" : "Copy code" }}
              </button>
            </div>
            <button
              v-else-if="canDownloadFile(file)"
              :class="soloHex(file) ? 'btn-download mt-2' : 'btn-download mt-3'"
              type="button"
              @click="downloadPageFile(file)"
            >
              {{ downloadLabel(file) }}
            </button>
          </div>
          </div>
        </div>
        <template v-else-if="block.type === 'pictures'">
          <div
            v-if="blockPictures(item, block.id).length"
            class="mt-4 flex flex-wrap items-start gap-3"
            :class="blockColumnClass(block)"
          >
            <PictureTile
              v-for="(image, index) in blockPictures(item, block.id)"
              :key="image.id"
              :src="imageUrl(image.id)"
              :alt="image.originalName"
              :size="image.displaySize"
              :content-type="image.contentType"
              @open="openPictures(blockPictures(item, block.id), index)"
            />
          </div>
        </template>
        <template v-else-if="block.type === 'combinations'">
          <div
            v-if="item.combinations.length"
            class="mt-4 grid gap-3 sm:grid-cols-2"
            :class="blockColumnClass(block)"
          >
            <ColorCombinationCard
              v-for="combo in item.combinations"
              :key="combo.id"
              :label="combo.label"
              :note="combo.note"
              :colors="resolvedColors(combo)"
            />
          </div>
          <p
            v-else
            class="mt-3 text-sm text-zinc-500"
            :class="blockColumnClass(block)"
          >
            No combinations yet.
          </p>
        </template>
        </template>
        </div>
      </article>
    </div>

    <div
      v-else-if="editing"
      class="mt-4 space-y-5"
    >
      <label class="block rounded-2xl border border-zinc-200 bg-white p-5">
        <span class="text-sm font-medium">Page name</span>
        <input
          v-model="nameDraft"
          class="mt-3 w-full rounded-xl border border-zinc-300 px-3 py-2 text-base font-normal"
          maxlength="80"
          autocomplete="off"
        >
      </label>
      <div
        v-if="sectionDescriptionOpen"
        class="rounded-2xl border border-zinc-200 bg-white p-5"
      >
        <div class="flex items-center gap-2">
          <span class="text-sm font-medium">Section description</span>
          <button
            class="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-md text-red-700 hover:bg-red-50"
            type="button"
            aria-label="Remove section description"
            title="Remove section description"
            @click="removeSectionDescription"
          >
            <svg
              class="h-4 w-4"
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path
                d="M6 2.5h4l.5 1H13v1.5H3V3.5h2.5l.5-1ZM4.5 6h1.2l.4 7h3.8l.4-7h1.2l-.5 8.2a1 1 0 0 1-1 .8H6a1 1 0 0 1-1-.8L4.5 6Z"
                fill="currentColor"
              />
            </svg>
          </button>
        </div>
        <RichTextEditor
          v-model="draft.intro"
          class="mt-3"
          placeholder="Describe this section."
          :rows="4"
        />
      </div>
      <button
        v-else
        class="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm"
        type="button"
        @click="addSectionDescription"
      >
        Add section description
      </button>
      <div
        v-if="draft.sections.length === 0"
        class="rounded-2xl border border-dashed border-zinc-300 bg-white px-5 py-8 text-center"
      >
        <p class="text-sm font-medium">
          No subcategories yet
        </p>
        <p class="mt-1 text-sm text-zinc-500">
          Add a subcategory to fill this page.
        </p>
        <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid"
            type="button"
            @click="addSection('files')"
          >
            Add subcategory with files
          </button>
          <button
            class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm"
            type="button"
            @click="addSection('text')"
          >
            Add explanation
          </button>
          <button
            v-if="folderKind === 'color'"
            class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm"
            type="button"
            @click="addSection('combinations')"
          >
            Add color combinations
          </button>
        </div>
      </div>
      <div>
        <template
          v-for="item in arrangedSections"
          :key="item.id"
        >
          <div
            v-if="!isSubtitle(item) && item.id !== arrangedSections[0]?.id"
            class="group/insert relative z-10 flex h-9 items-center justify-center"
          >
            <div class="pointer-events-none absolute inset-x-4 top-1/2 h-px -translate-y-1/2 bg-zinc-300 opacity-0 transition-opacity group-hover/insert:opacity-100 group-focus-within/insert:opacity-100" />
            <button
              class="relative grid h-7 w-7 place-items-center rounded-full border border-zinc-300 bg-white text-zinc-700 opacity-0 shadow-sm transition-opacity hover:border-zinc-400 hover:bg-zinc-50 group-hover/insert:opacity-100 group-focus-within/insert:opacity-100"
              type="button"
              aria-label="Add subcategory here"
              title="Add subcategory here"
              @click="insertEmptySection(item.id)"
            >
              <svg
                class="h-4 w-4"
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <path
                  d="M7.25 3.5h1.5V7.25H12.5v1.5H8.75V12.5h-1.5V8.75H3.5v-1.5h3.75V3.5Z"
                  fill="currentColor"
                />
              </svg>
            </button>
          </div>
          <article
            :id="'section-' + item.id"
            class="scroll-mt-56 bg-white p-5"
            :class="[
              isSubtitle(item) ? 'ml-8 rounded-xl border border-pea/50' : 'rounded-2xl border border-zinc-200',
              sectionDropId === item.id ? 'ring-2 ring-mint' : '',
              draggedSectionId === item.id ? 'opacity-50' : '',
            ]"
            @dragover="allowSectionDrop(item.id, $event)"
            @drop="dropSection(item.id, $event)"
          >
        <div class="flex items-start gap-2">
          <button
            class="mt-0.5 cursor-grab rounded-md p-1 text-zinc-400 active:cursor-grabbing"
            type="button"
            draggable="true"
            aria-label="Drag to reorder subcategory"
            title="Drag to reorder"
            @dragstart="startSectionDrag(item.id, $event)"
            @dragend="endSectionDrag"
          >
            <svg
              class="h-4 w-4"
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path
                d="M5 3.5h1.5V5H5V3.5Zm4.5 0H11V5H9.5V3.5ZM5 7.25h1.5v1.5H5v-1.5Zm4.5 0H11v1.5H9.5v-1.5ZM5 11h1.5v1.5H5V11Zm4.5 0H11v1.5H9.5V11Z"
                fill="currentColor"
              />
            </svg>
          </button>
          <div class="min-w-0 flex-1">
            <p class="text-xs font-medium uppercase tracking-wide text-zinc-400">
              {{ isSubtitle(item) ? "Subtitle" : "Subcategory" }}
            </p>
            <p class="mt-1 text-sm text-zinc-500">
              {{ isSubtitle(item) ? "This name sits inside the subcategory above." : "Drag this handle to reorder the subcategory. Drag a block handle to reorder its contents. Use Columns on a description, pictures, or assets block to place it beside another block." }}
            </p>
            <button
              v-if="sectionNoteMark(item)"
              class="mt-2 text-xs font-semibold text-squid underline-offset-2 hover:underline"
              type="button"
              @click="openNotes(item.id)"
            >
              {{ sectionNoteMark(item)?.label }}
            </button>
          </div>
          <button
            v-if="!isSubtitle(item)"
            class="rounded-full border border-zinc-300 px-3 py-1 text-xs font-medium"
            type="button"
            @click="addSubtitle(item.id)"
          >
            Add subtitle
          </button>
          <button
            v-else
            class="rounded-full border border-zinc-300 px-3 py-1 text-xs font-medium"
            type="button"
            @click="makeSubcategory(item.id)"
          >
            Make subcategory
          </button>
          <button
            class="grid h-8 w-8 shrink-0 place-items-center rounded-md text-zinc-600 hover:bg-zinc-100"
            type="button"
            aria-label="Duplicate subcategory"
            title="Duplicate subcategory"
            @click="duplicateSection(item.id)"
          >
            <svg
              class="h-4 w-4"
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
            class="grid h-8 w-8 shrink-0 place-items-center rounded-md text-red-700 hover:bg-red-50"
            type="button"
            aria-label="Remove subcategory"
            title="Remove subcategory"
            @click="removeSection(item.id)"
          >
            <svg
              class="h-4 w-4"
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path
                d="M6 2.5h4l.5 1H13v1.5H3V3.5h2.5l.5-1ZM4.5 6h1.2l.4 7h3.8l.4-7h1.2l-.5 8.2a1 1 0 0 1-1 .8H6a1 1 0 0 1-1-.8L4.5 6Z"
                fill="currentColor"
              />
            </svg>
          </button>
        </div>
        <div class="grid grid-cols-1 items-start gap-x-4 md:grid-cols-6">
        <template
          v-for="block in item.blocks"
          :key="block.id"
        >
          <div
            class="mt-4 rounded-xl border p-3 outline-none"
            :class="[blockFrameClass(item, block), blockColumnClass(block)]"
            :tabindex="block.type === 'pictures' || block.type === 'assets' ? 0 : undefined"
            :data-block-id="block.id"
            :data-picture-paste="block.type === 'pictures' ? item.id : undefined"
            :data-picture-block="block.type === 'pictures' ? block.id : undefined"
            :data-asset-paste="block.type === 'assets' ? item.id : undefined"
            :data-asset-block="block.type === 'assets' ? block.id : undefined"
            @mouseenter="enterDropZone(block, item.id)"
            @mouseleave="leaveDropZone(block, item.id)"
            @dragenter.capture="dragOverBlock(item, block, $event)"
            @dragover.capture="dragOverBlock(item, block, $event)"
            @dragover="dragOverBlock(item, block, $event)"
            @dragleave="leaveFileDrop(item, block, $event)"
            @drop="dropOnBlock(item, block, $event)"
          >
            <div class="flex items-center gap-2">
              <button
                class="cursor-grab rounded-md p-1 text-zinc-400 active:cursor-grabbing"
                type="button"
                draggable="true"
                aria-label="Drag to reorder"
                title="Drag to reorder"
                @dragstart="startBlockDrag(item.id, block.id, $event)"
                @dragend="endBlockDrag"
              >
                <svg
                  class="h-4 w-4"
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M5 3.5h1.5V5H5V3.5Zm4.5 0H11V5H9.5V3.5ZM5 7.25h1.5v1.5H5v-1.5Zm4.5 0H11v1.5H9.5v-1.5ZM5 11h1.5v1.5H5V11Zm4.5 0H11v1.5H9.5V11Z"
                    fill="currentColor"
                  />
                </svg>
              </button>
              <span class="text-sm font-medium">{{ blockLabel(block.type) }}</span>
              <button
                v-if="block.type === 'assets'"
                class="rounded-full border border-zinc-300 px-3 py-1 text-xs font-medium"
                type="button"
                @click="addGroup(item, block.id)"
              >
                Add tab
              </button>
              <div
                v-if="canChooseColumns(block) || (block.type === 'assets' && blockFiles(item, block.id).length > 0) || canRemoveBlock(item, block)"
                class="ml-auto flex items-center gap-1"
              >
              <div
                v-if="canChooseColumns(block)"
                class="mr-1 flex items-center rounded-lg border border-zinc-200 p-0.5"
                role="group"
                aria-label="Columns"
              >
                <span class="px-1.5 text-xs font-medium text-zinc-400">Columns</span>
                <button
                  v-for="choice in columnChoices"
                  :key="choice.columns"
                  class="rounded-md px-2 py-1 text-xs font-medium"
                  :class="chosenColumns(block) === choice.columns ? 'bg-pea font-semibold text-squid' : 'text-zinc-600 hover:bg-zinc-100'"
                  type="button"
                  :title="choice.title"
                  :aria-pressed="chosenColumns(block) === choice.columns"
                  @click="setBlockColumns(block, choice.columns)"
                >
                  {{ choice.label }}
                </button>
              </div>
              <button
                v-if="block.type === 'assets' && blockFiles(item, block.id).length > 0"
                class="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                type="button"
                @click="removeAllDownloads(item, block.id)"
              >
                Remove all
              </button>
              <button
                v-if="canRemoveBlock(item, block)"
                class="grid h-7 w-7 place-items-center rounded-md text-red-700 hover:bg-red-50"
                type="button"
                aria-label="Remove"
                title="Remove"
                @click="removeBlock(item, block.id)"
              >
                <svg
                  class="h-4 w-4"
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M6 2.5h4l.5 1H13v1.5H3V3.5h2.5l.5-1ZM4.5 6h1.2l.4 7h3.8l.4-7h1.2l-.5 8.2a1 1 0 0 1-1 .8H6a1 1 0 0 1-1-.8L4.5 6Z"
                    fill="currentColor"
                  />
                </svg>
              </button>
              </div>
            </div>
            <label
              v-if="block.type === 'title'"
              class="mt-3 block text-sm font-medium"
            >
              Name on the page
              <input
                :value="titleValue(item, block)"
                class="mt-2 w-full rounded-xl border border-zinc-300 px-3 py-2 text-base font-normal"
                maxlength="120"
                @input="renameTitle(item, block, $event)"
              >
            </label>
            <div
              v-else-if="block.type === 'text'"
              class="mt-3 block text-sm font-medium"
            >
              Description
              <RichTextEditor
                v-model="block.body"
                class="mt-2"
                placeholder="Write this part of the subcategory."
                :rows="4"
              />
            </div>
            <div
              v-else-if="block.type === 'assets'"
              class="mt-3 rounded-xl"
              :class="dropTargetId === block.id ? 'ring-2 ring-zinc-900 ring-offset-2' : ''"
              @dragover="allowImageDrop(item, block.id, $event)"
              @dragleave="leaveImageDrop(block.id, $event)"
              @drop="onAssetFilesDrop(item, block, $event)"
            >
          <div
            v-if="item.groups.length"
            class="mb-3 flex flex-wrap items-center gap-2"
          >
            <button
              class="rounded-full px-3 py-1 text-sm"
              :class="activeGroupId(item, block.id) === '' ? 'bg-pea font-semibold text-squid' : 'text-squid/80 hover:bg-parsnip'"
              type="button"
              @click="selectGroup(block.id, '')"
            >
              All
            </button>
            <span
              v-for="group in item.groups"
              :key="group.id"
              class="group/tab inline-flex max-w-full items-center rounded-full border py-1 pl-3"
              :class="[
                activeGroupId(item, block.id) === group.id ? 'border-pea bg-pea' : 'border-zinc-300',
                namingGroupId === group.id ? 'pr-2' : 'pr-3 group-hover/tab:pr-1.5 group-focus-within/tab:pr-1.5',
              ]"
            >
              <input
                v-if="namingGroupId === group.id"
                v-model="group.name"
                class="w-24 bg-transparent text-sm outline-none placeholder:text-squid/40"
                maxlength="40"
                placeholder="Name"
                aria-label="Tab name"
                :data-group-name="group.id"
                @keydown.enter.prevent="commitGroup(item, block.id, group)"
                @keydown.esc.prevent="cancelGroup(item, group)"
                @blur="commitGroup(item, block.id, group)"
              >
              <button
                v-else
                class="min-w-0 truncate text-sm"
                type="button"
                @click="selectGroup(block.id, group.id)"
                @dblclick.stop="renameGroup(block.id, group)"
              >
                {{ group.name }}
              </button>
              <button
                v-if="namingGroupId !== group.id"
                class="grid h-5 w-0 shrink-0 place-items-center overflow-hidden rounded-full text-squid/70 opacity-0 hover:bg-white/70 hover:text-red-700 group-hover/tab:ml-1 group-hover/tab:w-5 group-hover/tab:opacity-100 group-focus-within/tab:ml-1 group-focus-within/tab:w-5 group-focus-within/tab:opacity-100"
                type="button"
                :aria-label="'Remove ' + (group.name.trim() || 'tab')"
                @mousedown.prevent
                @click.stop="removeGroup(item, group.id)"
              >
                <svg
                  class="h-3 w-3"
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M4 4l8 8M12 4l-8 8"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </span>
          </div>
          <p
            v-if="item.groups.length"
            class="mb-3 text-xs text-zinc-500"
          >
            {{ activeGroupId(item, block.id) ? "Files added here are marked with this tab." : "Every file is listed here. A file you add is placed in a tab for its type. Select a tab to explain what it is." }}
          </p>
          <label
            v-if="activeNamedGroup(item, block.id)"
            class="mb-3 block"
          >
            <span class="text-sm font-medium text-zinc-700">
              Explain {{ activeNamedGroup(item, block.id)?.name }}
              <span class="font-normal text-zinc-400">(optional)</span>
            </span>
            <textarea
              class="mt-1 w-full resize-y rounded-xl border border-zinc-300 px-3 py-2 text-sm font-normal"
              rows="2"
              :maxlength="TAB_NOTE_MAX"
              :placeholder="'What is ' + (activeNamedGroup(item, block.id)?.name ?? 'this tab') + ' for? People who are not designers will read this.'"
              :value="activeNamedGroup(item, block.id)?.note ?? ''"
              @input="onTabNote(activeNamedGroup(item, block.id)?.name ?? '', $event)"
            />
            <span class="mt-1 block text-xs text-zinc-500">
              The same text is used on every {{ activeNamedGroup(item, block.id)?.name }} tab.
            </span>
          </label>
          <div
            v-if="blockFiles(item, block.id).length"
            class="mb-3 flex flex-wrap items-center gap-2"
          >
            <button
              v-if="editorFiles(item, block.id).length"
              class="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              type="button"
              @click="toggleSelectVisible(item, block.id)"
            >
              {{ allVisibleSelected(item, block.id) ? "Deselect" : "Select all" }}
            </button>
            <template v-if="selectedBlockFiles(item, block.id).length">
              <span class="text-sm text-zinc-600">
                {{ selectedBlockFiles(item, block.id).length }} selected
              </span>
              <label
                v-if="item.groups.length"
                class="inline-flex items-center gap-2 text-sm"
              >
                Tab
                <select
                  class="rounded-lg border border-zinc-300 bg-white px-2 py-2 text-sm"
                  @change="assignSelectedGroup(item, block.id, $event)"
                >
                  <option value="">
                    Move to tab
                  </option>
                  <option value="none">
                    No tab
                  </option>
                  <option
                    v-for="group in item.groups"
                    :key="group.id"
                    :value="group.id"
                  >
                    {{ group.name.trim() || "Untitled" }}
                  </option>
                </select>
              </label>
              <button
                class="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-sm disabled:opacity-40"
                type="button"
                :disabled="!canNudgeSelection(item, block.id, -1)"
                @click="nudgeSelected(item, block.id, -1)"
              >
                <svg class="h-4 w-4" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M8 3.5 3.5 8h3v4.5h3V8h3L8 3.5Z" fill="currentColor" />
                </svg>
                Up
              </button>
              <button
                class="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-sm disabled:opacity-40"
                type="button"
                :disabled="!canNudgeSelection(item, block.id, 1)"
                @click="nudgeSelected(item, block.id, 1)"
              >
                <svg class="h-4 w-4" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M8 12.5 12.5 8h-3V3.5h-3V8h-3L8 12.5Z" fill="currentColor" />
                </svg>
                Down
              </button>
              <button
                class="rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
                type="button"
                @click="removeSelectedDownloads(item, block.id)"
              >
                Remove
              </button>
              <button
                class="rounded-lg px-3 py-2 text-sm text-zinc-600 hover:bg-zinc-100"
                type="button"
                @click="clearBlockSelection(item, block.id)"
              >
                Clear
              </button>
            </template>
          </div>
          <div
            v-if="item.files.length === 0"
            class="rounded-xl border border-dashed border-zinc-300 px-4 py-8 text-center"
          >
            <p class="text-sm font-medium text-zinc-700">
              The preview shows up here
            </p>
            <p class="mt-1 text-sm text-zinc-500">
              Add a file, paste one, or drop it here. A photo from a pictures block works too.
            </p>
          </div>
          <p
            v-else-if="editorFiles(item, block.id).length === 0"
            class="rounded-xl border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-500"
          >
            No files in this tab yet.
          </p>
          <ul
            v-else
            class="space-y-3"
          >
            <li
              v-for="file in editorFiles(item, block.id)"
              :key="file.id"
              class="flex gap-3 rounded-xl border p-3"
              :class="isFileSelected(file.id) ? 'border-mint bg-violet-50' : 'border-zinc-200'"
            >
              <button
                class="mt-1 grid h-4 w-4 shrink-0 place-items-center rounded border"
                :class="isFileSelected(file.id) ? 'border-squid bg-squid text-white' : 'border-zinc-400 bg-white'"
                type="button"
                role="checkbox"
                :aria-checked="isFileSelected(file.id)"
                :aria-label="'Select ' + fileLabel(file)"
                title="Select. Shift-click selects a range."
                @click="onFileSelectClick(item, block.id, file.id, $event)"
              >
                <svg
                  v-if="isFileSelected(file.id)"
                  class="h-3 w-3"
                  viewBox="0 0 12 12"
                  aria-hidden="true"
                >
                  <path
                    d="M2.2 6.2 4.7 8.6 9.8 3.4"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </button>
              <div class="group relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-100">
                <SwatchStrip
                  v-if="fileSwatches(file).length && !isLogo(liveContentType(file), shownFile(file).originalName) && !isMotion(liveContentType(file), shownFile(file).originalName)"
                  :colors="fileSwatches(file)"
                />
                <video
                  v-else-if="isMotion(liveContentType(file), shownFile(file).originalName)"
                  class="pointer-events-none max-h-20 max-w-full object-contain"
                  :src="previewUrl(file)"
                  muted
                  playsinline
                  preload="metadata"
                  tabindex="-1"
                />
                <img
                  v-else-if="isLogo(liveContentType(file), shownFile(file).originalName)"
                  class="max-h-20 max-w-full object-contain"
                  :src="previewUrl(file)"
                  :alt="file.originalName"
                >
                <FileKindMark
                  v-else
                  :kind="fileBadge(file)"
                />
                <div class="pointer-events-none absolute inset-0 bg-black/45 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100" />
                <button
                  class="absolute left-1/2 top-1/2 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-red-700 opacity-0 shadow-md transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                  type="button"
                  :aria-label="'Delete ' + file.originalName"
                  title="Delete"
                  @click="removeDownload(item, file.id)"
                >
                  <svg
                    class="h-4 w-4"
                    viewBox="0 0 16 16"
                    aria-hidden="true"
                  >
                    <path
                      d="M6 2.5h4l.5 1H13v1.5H3V3.5h2.5l.5-1ZM4.5 6h1.2l.4 7h3.8l.4-7h1.2l-.5 8.2a1 1 0 0 1-1 .8H6a1 1 0 0 1-1-.8L4.5 6Z"
                      fill="currentColor"
                    />
                  </svg>
                </button>
              </div>
              <div class="min-w-0 flex-1">
                <input
                  v-if="renamingFileId === file.id"
                  v-model="renamingFileDraft"
                  class="w-full rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm font-medium"
                  maxlength="180"
                  :aria-label="'Rename ' + fileLabel(file)"
                  data-file-rename
                  @click.stop
                  @keydown.enter.prevent="commitFileRename(file)"
                  @keydown.esc.prevent="cancelFileRename"
                  @blur="commitFileRename(file)"
                >
                <p
                  v-else
                  class="cursor-text truncate text-sm font-medium"
                  title="Double-click to rename"
                  @dblclick.stop="startFileRename(file)"
                >
                  {{ fileLabel(file) }}
                </p>
                <p class="text-xs text-zinc-500">
                  {{ fileBadge(file) }}<template v-if="!externalLink(file) && !isCombinationFile(file)"> · {{ formatSize(shownFile(file).sizeBytes) }}</template>
                  <template v-if="groupName(item, file)"> · {{ groupName(item, file) }}</template>
                  <span v-if="file.assetId">· Already in the library</span>
                </p>
                <AssetDate :value="assetFor(file)?.createdAt" />
                <FileNoteStatus
                  :asset-id="file.assetId"
                  :counts="assetNoteCounts"
                  :members="members"
                  :ready="noteCountsReady"
                />
                <div
                  v-if="folderKind === 'color'"
                  class="mt-3 space-y-2"
                >
                  <p class="text-xs text-zinc-500">
                    Each value is copied on its own from the library.
                  </p>
                  <div
                    v-for="(row, colorIndex) in file.colors"
                    :key="row.label + '-' + colorIndex"
                    class="grid grid-cols-[5.5rem_1fr] gap-2"
                  >
                    <input
                      v-model="row.label"
                      class="rounded-lg border border-zinc-300 px-2 py-1.5 text-xs"
                      :aria-label="'Color label ' + (colorIndex + 1)"
                      maxlength="40"
                    >
                    <input
                      v-model="row.value"
                      class="rounded-lg border border-zinc-300 px-2 py-1.5 font-mono text-xs"
                      :aria-label="(row.label || 'Color') + ' value'"
                      maxlength="80"
                    >
                  </div>
                </div>
                <div
                  v-if="folderKind === 'type'"
                  class="mt-3"
                >
                  <p class="text-xs text-zinc-500">
                    Mark the styles included here. Upload a .ttf or .otf to download it from the library.
                  </p>
                  <div class="mt-2 flex flex-wrap gap-1.5">
                    <button
                      v-for="style in FONT_STYLES"
                      :key="style"
                      class="rounded-full border px-2.5 py-1 text-xs"
                      :class="file.styles.some((item) => item.toLowerCase() === style.toLowerCase()) ? 'border-pea bg-pea text-squid' : 'border-zinc-300'"
                      type="button"
                      @click="toggleFileStyle(file, style)"
                    >
                      {{ style }}
                    </button>
                  </div>
                </div>
                <div class="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    class="inline-flex cursor-grab items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-sm active:cursor-grabbing"
                    type="button"
                    draggable="true"
                    :aria-label="isFileSelected(file.id) && selectedBlockFiles(item, block.id).length > 1 ? 'Drag to place the selected assets' : 'Drag to place this asset'"
                    :title="isFileSelected(file.id) && selectedBlockFiles(item, block.id).length > 1 ? 'Drag to place the selected assets anywhere in the subcategory' : 'Drag to place this asset anywhere in the subcategory'"
                    @dragstart.stop="startFileDrag(item.id, file.id, $event)"
                    @dragend="endFileDrag"
                  >
                    <svg
                      class="h-4 w-4"
                      viewBox="0 0 16 16"
                      aria-hidden="true"
                    >
                      <path
                        d="M5 3.5h1.5V5H5V3.5Zm4.5 0H11V5H9.5V3.5ZM5 7.25h1.5v1.5H5v-1.5Zm4.5 0H11v1.5H9.5v-1.5ZM5 11h1.5v1.5H5V11Zm4.5 0H11v1.5H9.5V11Z"
                        fill="currentColor"
                      />
                    </svg>
                    Move
                  </button>
                  <router-link
                    v-if="file.assetId"
                    class="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                    :to="'/admin/assets/' + file.assetId"
                  >
                    Edit asset
                  </router-link>
                  <label
                    v-if="item.groups.length"
                    class="inline-flex items-center gap-2 text-sm"
                  >
                    Tab
                    <select
                      class="rounded-lg border border-zinc-300 bg-white px-2 py-2 text-sm"
                      :value="file.groupId && item.groups.some((group) => group.id === file.groupId) ? file.groupId : ''"
                      @change="onFileGroup(file, $event)"
                    >
                      <option value="">
                        No tab
                      </option>
                      <option
                        v-for="group in item.groups"
                        :key="group.id"
                        :value="group.id"
                      >
                        {{ group.name.trim() || "Untitled" }}
                      </option>
                    </select>
                  </label>
                  <button
                    class="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-sm disabled:opacity-40"
                    type="button"
                    :disabled="editorIndex(item, block.id, file.id) === 0"
                    @click="moveFile(item, block.id, file.id, -1)"
                  >
                    <svg class="h-4 w-4" viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M8 3.5 3.5 8h3v4.5h3V8h3L8 3.5Z" fill="currentColor" />
                    </svg>
                    Up
                  </button>
                  <button
                    class="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-sm disabled:opacity-40"
                    type="button"
                    :disabled="editorIndex(item, block.id, file.id) === editorFiles(item, block.id).length - 1"
                    @click="moveFile(item, block.id, file.id, 1)"
                  >
                    <svg class="h-4 w-4" viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M8 12.5 12.5 8h-3V3.5h-3V8h-3L8 12.5Z" fill="currentColor" />
                    </svg>
                    Down
                  </button>
                </div>
              </div>
            </li>
          </ul>
          <button
            class="mt-4 inline-flex items-center gap-2 rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium disabled:opacity-50"
            type="button"
            :disabled="assetBusyId === item.id"
            @click="openPicker(item.id, block.id)"
          >
            <svg class="h-4 w-4" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M7.25 3.5h1.5V7.25H12.5v1.5H8.75V12.5h-1.5V8.75H3.5v-1.5h3.75V3.5Z" fill="currentColor" />
            </svg>
            {{ assetBusyId === item.id ? "Adding file…" : "Add file" }}
          </button>
          <p class="mt-2 text-xs text-zinc-500">
            Click this block and paste a file, or drop one from your computer. Any file type the library accepts works here. A photo from a pictures block still drops here too.
          </p>
          </div>
          <div
            v-else-if="block.type === 'pictures'"
            class="mt-3"
          >
          <div
            v-if="blockPictures(item, block.id).length"
            class="grid gap-3 sm:grid-cols-3"
            data-picture-grid
            @dragover="allowPictureReorder(item, block.id, $event)"
            @drop="finishPictureReorder(item, block.id, $event)"
          >
            <figure
              v-for="image in blockPictures(item, block.id)"
              :key="image.id"
              class="group cursor-grab overflow-hidden rounded-xl border border-zinc-200 active:cursor-grabbing"
              :class="pictureSlotClass(item.id, image.id)"
              draggable="true"
              role="group"
              :aria-label="'Reorder ' + image.originalName"
              :data-picture-id="image.id"
              :title="'Drag to reorder ' + image.originalName + ', or drop it into an assets block'"
              @dragstart="startImageDrag(item.id, image.id, $event)"
              @dragend="endImageDrag"
            >
              <div class="relative">
              <video
                v-if="isMotion(image.contentType, image.originalName)"
                class="pointer-events-none aspect-video w-full bg-black object-contain"
                :src="imageUrl(image.id)"
                muted
                playsinline
                preload="metadata"
                tabindex="-1"
                draggable="false"
              />
              <img
                v-else
                class="pointer-events-none aspect-video w-full bg-zinc-50 object-contain"
                :src="imageUrl(image.id)"
                :alt="image.originalName"
                draggable="false"
              >
              <div class="pointer-events-none absolute inset-0 bg-black/40 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100" />
              <button
                class="absolute left-1/2 top-1/2 z-10 grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-red-700 opacity-0 shadow-md transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                type="button"
                draggable="false"
                :aria-label="'Delete ' + image.originalName"
                title="Delete"
                @mousedown.stop
                @click.stop="removeImage(item, image.id)"
              >
                <svg
                  class="h-5 w-5"
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M6 2.5h4l.5 1H13v1.5H3V3.5h2.5l.5-1ZM4.5 6h1.2l.4 7h3.8l.4-7h1.2l-.5 8.2a1 1 0 0 1-1 .8H6a1 1 0 0 1-1-.8L4.5 6Z"
                    fill="currentColor"
                  />
                </svg>
              </button>
              </div>
              <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-1 border-t border-zinc-200 px-2 py-1.5">
                <button
                  class="inline-flex items-center gap-1 justify-self-start rounded-md px-1.5 py-1 text-xs disabled:opacity-40"
                  type="button"
                  draggable="false"
                  :disabled="pictureIndex(item, block.id, image.id) === 0"
                  :aria-label="'Move ' + image.originalName + ' earlier'"
                  title="Move earlier"
                  @mousedown.stop
                  @click.stop="movePicture(item, block.id, image.id, -1)"
                >
                  <svg
                    class="h-3.5 w-3.5"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M10 3.5 5.5 8 10 12.5" />
                  </svg>
                  Earlier
                </button>
                <button
                  class="justify-self-center rounded-md px-1.5 py-1 text-xs font-medium text-squid hover:bg-zinc-100"
                  type="button"
                  draggable="false"
                  :aria-label="'Choose display size for ' + image.originalName + '. Current size: ' + pictureSizeLabel(image.displaySize)"
                  title="Display size"
                  @mousedown.stop
                  @click.stop="openPictureSize(item.id, image.id)"
                >
                  {{ pictureSizeLabel(image.displaySize) }}
                </button>
                <button
                  class="inline-flex items-center gap-1 justify-self-end rounded-md px-1.5 py-1 text-xs disabled:opacity-40"
                  type="button"
                  draggable="false"
                  :disabled="pictureIndex(item, block.id, image.id) === blockPictures(item, block.id).length - 1"
                  :aria-label="'Move ' + image.originalName + ' later'"
                  title="Move later"
                  @mousedown.stop
                  @click.stop="movePicture(item, block.id, image.id, 1)"
                >
                  Later
                  <svg
                    class="h-3.5 w-3.5"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M6 3.5 10.5 8 6 12.5" />
                  </svg>
                </button>
              </div>
              <div class="flex items-center justify-center gap-2 border-t border-zinc-200 px-2 py-1.5">
                <button
                  class="rounded-md px-1.5 py-1 text-xs font-medium disabled:opacity-40"
                  type="button"
                  draggable="false"
                  :disabled="copyingImageId === image.id"
                  :aria-label="copiedImageId === image.id ? 'Copied ' + image.originalName : 'Copy ' + image.originalName"
                  :title="copiedImageId === image.id ? 'Copied. Paste it into a pictures block.' : 'Copy to paste into this block, another section, or another page'"
                  @mousedown.stop
                  @click.stop="copySectionImage(image)"
                >
                  {{ copiedImageId === image.id ? "Copied" : "Copy" }}
                </button>
                <button
                  class="rounded-md px-1.5 py-1 text-xs font-medium disabled:opacity-40"
                  type="button"
                  draggable="false"
                  :disabled="copyingImageId === image.id || !!pictureBusyId || !canAddSectionImage(item.images.length)"
                  :aria-label="'Duplicate ' + image.originalName"
                  title="Duplicate in this block"
                  @mousedown.stop
                  @click.stop="duplicateSectionImage(item, block.id, image)"
                >
                  Duplicate
                </button>
              </div>
            </figure>
            <label
              class="flex cursor-pointer flex-col overflow-hidden rounded-xl border border-dashed border-zinc-300 bg-zinc-50 text-zinc-500 transition-colors hover:border-zinc-400 hover:bg-white hover:text-zinc-800"
              :class="pictureBusyId === item.id ? 'pointer-events-none opacity-50' : ''"
              title="Add image"
              draggable="false"
            >
              <span class="grid aspect-video w-full place-items-center">
                <svg
                  class="h-8 w-8"
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M7.25 3.5h1.5V7.25H12.5v1.5H8.75V12.5h-1.5V8.75H3.5v-1.5h3.75V3.5Z"
                    fill="currentColor"
                  />
                </svg>
              </span>
              <span class="flex items-center justify-center border-t border-zinc-200 px-2 py-1.5">
                <span class="py-1 text-xs">{{ pictureBusyId === item.id ? "Adding…" : "Add image or video" }}</span>
              </span>
              <input
                class="sr-only"
                type="file"
                :accept="PICTURE_ACCEPT"
                multiple
                :disabled="pictureBusyId === item.id"
                @change="addImage(item, block.id, $event)"
              >
            </label>
          </div>
          <div class="mt-3 flex flex-wrap gap-2">
            <label
              class="inline-block cursor-pointer rounded-lg border border-zinc-300 px-4 py-2 text-sm"
              :class="pictureBusyId === item.id ? 'pointer-events-none opacity-50' : ''"
            >
              {{ pictureBusyId === item.id ? "Adding…" : "Add image or video" }}
              <input
                class="sr-only"
                type="file"
                :accept="PICTURE_ACCEPT"
                multiple
                :disabled="pictureBusyId === item.id"
                @change="addImage(item, block.id, $event)"
              >
            </label>
            <button
              class="rounded-lg border border-zinc-300 px-4 py-2 text-sm disabled:opacity-40"
              type="button"
              :disabled="!copiedPictureName || !!pictureBusyId || !canAddSectionImage(item.images.length)"
              :title="copiedPictureName ? 'Paste ' + copiedPictureName : 'Copy a picture first'"
              @click="pasteCopiedPicture(item, block.id)"
            >
              Paste image
            </button>
          </div>
          <p class="mt-2 text-xs text-zinc-500">
            Drag a picture onto another to change the order, or use the arrows. When a picture or video is added, choose Small, Medium, or Large and confirm it. Use the size label to change it later. Copy one and paste it into this block, another pictures block, or a pictures block on another page. Duplicate adds a copy in this block. You can still drop one into an assets block, or paste a PNG, JPG, GIF, WEBP, MP4, or MOV file from your computer.
          </p>
          </div>
          <div
            v-else-if="block.type === 'combinations'"
            class="mt-3"
          >
          <div class="space-y-4">
            <article
              v-for="combo in item.combinations"
              :key="combo.id"
              class="rounded-xl border border-zinc-200 p-3"
            >
              <div class="flex flex-wrap items-start justify-between gap-2">
                <label class="block min-w-40 flex-1 text-sm font-medium">
                  Combination name
                  <input
                    v-model="combo.label"
                    class="mt-2 w-full rounded-lg border border-zinc-300 px-3 py-2 text-base font-normal"
                    maxlength="120"
                  >
                </label>
                <button
                  class="grid h-8 w-8 shrink-0 place-items-center rounded-md text-red-700 hover:bg-red-50"
                  type="button"
                  aria-label="Remove"
                  title="Remove"
                  @click="removeCombination(item, combo.id)"
                >
                  <svg
                    class="h-4 w-4"
                    viewBox="0 0 16 16"
                    aria-hidden="true"
                  >
                    <path
                      d="M6 2.5h4l.5 1H13v1.5H3V3.5h2.5l.5-1ZM4.5 6h1.2l.4 7h3.8l.4-7h1.2l-.5 8.2a1 1 0 0 1-1 .8H6a1 1 0 0 1-1-.8L4.5 6Z"
                      fill="currentColor"
                    />
                  </svg>
                </button>
              </div>
              <div class="mt-3 block text-sm font-medium">
                Note
                <RichTextEditor
                  v-model="combo.note"
                  class="mt-2"
                  :rows="2"
                />
              </div>
              <p class="mt-3 text-xs text-zinc-500">
                Tick up to 4 colours. The first tick is the background.
              </p>
              <div
                v-if="colorChoices.length"
                class="mt-2 grid gap-2 sm:grid-cols-2"
              >
                <label
                  v-for="asset in colorChoices"
                  :key="combo.id + asset.id"
                  class="flex items-center gap-2 rounded-lg border px-2 py-1.5 text-sm"
                  :class="[
                    combinationIncludes(combo, asset) ? 'border-zinc-900' : 'border-zinc-200',
                    !combinationIncludes(combo, asset) && resolvedColors(combo).length >= 4 ? 'opacity-50' : '',
                  ]"
                >
                  <input
                    class="h-4 w-4"
                    type="checkbox"
                    :checked="combinationIncludes(combo, asset)"
                    :disabled="!combinationIncludes(combo, asset) && resolvedColors(combo).length >= 4"
                    @click.prevent="toggleCombinationColor(combo, asset)"
                  >
                  <span
                    class="h-5 w-5 shrink-0 rounded border border-zinc-200"
                    :style="{ backgroundColor: hexOf(asset) }"
                  />
                  <span class="min-w-0 flex-1 truncate">{{ colorName(asset) }}</span>
                  <span
                    v-if="combinationOrder(combo, asset) === 1"
                    class="text-[10px] font-medium uppercase tracking-wide text-zinc-400"
                  >Background</span>
                  <span
                    v-else-if="combinationOrder(combo, asset) > 1"
                    class="text-[10px] font-medium uppercase tracking-wide text-zinc-400"
                  >{{ combinationOrder(combo, asset) }}</span>
                </label>
              </div>
              <p
                v-else
                class="mt-2 text-sm text-zinc-500"
              >
                No colours are loaded yet. Add them in this folder first.
              </p>
              <ColorCombinationCard
                class="mt-3"
                :label="combo.label"
                :note="combo.note"
                :colors="resolvedColors(combo)"
              />
            </article>
          </div>
          <div
            v-if="existingCombinations(item).length"
            class="mt-4"
          >
            <p class="text-xs font-medium uppercase tracking-wide text-zinc-400">
              Already on this page
            </p>
            <div class="mt-2 flex flex-wrap gap-2">
              <button
                v-for="combo in existingCombinations(item)"
                :key="combo.id"
                class="rounded-full border border-zinc-300 px-3 py-1.5 text-sm"
                type="button"
                @click="copyCombination(item, combo)"
              >
                Add {{ combo.label || "combination" }}<template v-if="combo.source"> · {{ combo.source }}</template>
              </button>
            </div>
          </div>
          <button
            class="mt-4 rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
            type="button"
            @click="addCombination(item)"
          >
            Add combination
          </button>
          </div>
          </div>
        </template>
        </div>
        <div class="mt-4 flex flex-wrap gap-2">
          <button
            class="rounded-lg border border-zinc-300 px-3 py-2 text-sm disabled:opacity-40"
            type="button"
            :disabled="item.blocks.length >= 16 || item.blocks.filter((block) => block.type === 'title').length >= 8"
            @click="addTitleBlock(item)"
          >
            Add Title
          </button>
          <button
            class="rounded-lg border border-zinc-300 px-3 py-2 text-sm disabled:opacity-40"
            type="button"
            :disabled="item.blocks.filter((block) => block.type === 'text').length >= 8"
            @click="addTextBlock(item)"
          >
            Add description
          </button>
          <button
            class="rounded-lg border border-zinc-300 px-3 py-2 text-sm disabled:opacity-40"
            type="button"
            :disabled="item.blocks.length >= 16 || item.blocks.filter((block) => block.type === 'assets').length >= 8"
            @click="addAssetBlock(item)"
          >
            Add asset
          </button>
          <button
            class="rounded-lg border border-zinc-300 px-3 py-2 text-sm disabled:opacity-40"
            type="button"
            :disabled="item.blocks.length >= 16 || item.blocks.filter((block) => block.type === 'pictures').length >= 8"
            @click="addPicturesBlock(item)"
          >
            Add pictures
          </button>
          <button
            v-if="!item.blocks.some((block) => block.type === 'combinations')"
            class="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            type="button"
            @click="addSingletonBlock(item, 'combinations')"
          >
            Add color combinations
          </button>
        </div>
          </article>
        </template>
        <button
          v-if="draft.sections.length > 0"
          class="relative mt-2 flex h-12 w-full items-center"
          type="button"
          aria-label="Add subcategory here"
          @click="insertEmptySection(draft.sections.length)"
        >
          <span class="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-zinc-300" />
          <span class="relative rounded-full bg-zinc-800 px-3 py-1 text-xs font-medium text-white">
            Add subcategory here
          </span>
          <span class="absolute left-1/2 grid h-8 w-8 -translate-x-1/2 place-items-center rounded-full border border-zinc-300 bg-white text-zinc-800 shadow-sm">
            <svg
              class="h-4 w-4"
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path
                d="M7.25 3.5h1.5V7.25H12.5v1.5H8.75V12.5h-1.5V8.75H3.5v-1.5h3.75V3.5Z"
                fill="currentColor"
              />
            </svg>
          </span>
        </button>
      </div>
      <div class="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200 bg-white/95 px-5 py-3 backdrop-blur md:left-[var(--admin-sidebar-width,16rem)]">
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="draft.sections.length > 0"
          class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm"
          type="button"
          @click="addSection('files')"
        >
          Add subcategory with files
        </button>
        <button
          v-if="draft.sections.length > 0"
          class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm"
          type="button"
          @click="addSection('text')"
        >
          Add explanation
        </button>
        <button
          v-if="folderKind === 'color' && draft.sections.length > 0"
          class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm"
          type="button"
          @click="addSection('combinations')"
        >
          Add color combinations
        </button>
        <div class="ml-auto flex items-center gap-2">
          <button
            class="rounded-full border px-4 py-2 text-sm font-medium disabled:opacity-60"
            :class="savedInPlace ? 'border-pea bg-pea/40 text-squid' : 'border-zinc-300 bg-white'"
            type="button"
            :disabled="saving"
            title="Save and keep editing"
            @click="saveAndStay"
          >
            {{ savedInPlace ? "Saved" : "Save" }}
          </button>
          <button
            class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-60"
            type="button"
            :disabled="saving"
            @click="savePage"
          >
            Save page
          </button>
        </div>
      </div>
    </div>
    </div>

    <div
      v-else
      class="mt-4 space-y-4"
    >
      <RichText
        v-if="draft.intro"
        class="rounded-2xl border border-zinc-200 bg-white p-5 text-sm leading-6 text-zinc-600 shadow-sm"
        :text="draft.intro"
      />
      <div
        v-if="draft.sections.length === 0"
        class="rounded-2xl border border-dashed border-zinc-300 bg-white px-5 py-8 text-center"
      >
        <p class="text-sm font-medium">
          This page has no subcategories yet.
        </p>
        <p class="mt-1 text-sm text-zinc-500">
          Open the editor to add one and fill the content.
        </p>
        <button
          class="mt-4 rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid"
          type="button"
          @click="openEditor"
        >
          Add subcategory
        </button>
      </div>
      <article
        v-for="item in arrangedSections"
        :id="'section-' + item.id"
        :key="item.id"
        class="scroll-mt-56 bg-white shadow-sm"
        :class="isSubtitle(item) ? 'ml-8 rounded-xl border border-pea/50 p-4' : 'rounded-2xl border border-zinc-200 p-5'"
      >
        <div class="grid grid-cols-1 items-start gap-x-4 md:grid-cols-6">
        <button
          v-if="sectionNoteMark(item)"
          class="col-span-full mb-1 text-left text-xs font-semibold text-squid underline-offset-2 hover:underline"
          type="button"
          @click="openNotes(item.id)"
        >
          {{ sectionNoteMark(item)?.label }}
        </button>
        <template
          v-for="block in item.blocks"
          :key="block.id"
        >
          <h3
            v-if="block.type === 'title' && shownTitle(item, block)"
            class="border-l-4 border-pea pl-3 font-semibold first:mt-0"
            :class="[isSubtitle(item) ? 'mt-6 text-base' : 'mt-8 text-lg', blockColumnClass(block)]"
          >
            {{ shownTitle(item, block) }}
          </h3>
          <RichText
            v-else-if="block.type === 'text' && visibleText(item, block.body)"
            class="mt-3 max-w-3xl text-sm leading-6 text-zinc-600"
            :class="blockColumnClass(block)"
            :text="visibleText(item, block.body)"
          />
          <div
            v-else-if="block.type === 'assets' && blockFiles(item, block.id).length"
            class="mt-2"
            :class="blockColumnClass(block)"
          >
          <FileGroupTabs
            :groups="viewTabs(item)"
            :model-value="viewGroupTab[block.id] ?? ''"
            @update:model-value="pickViewTab(block.id, $event)"
          />
          <p
            v-if="viewFiles(item, block.id).length === 0"
            class="rounded-xl border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-500"
          >
            No files in this tab.
          </p>
          <div
            v-else
            class="grid gap-3"
            :class="viewFiles(item, block.id).some((file) => soloHex(file)) ? 'sm:grid-cols-2 lg:grid-cols-3' : 'sm:grid-cols-2'"
          >
          <div
            v-for="file in viewFiles(item, block.id)"
            :key="file.id"
            class="rounded-xl border border-zinc-200 p-3"
            :class="soloHex(file) ? '' : viewFiles(item, block.id).some((entry) => soloHex(entry)) ? 'lg:col-span-2' : ''"
          >
            <button
              class="w-full text-left"
              type="button"
              @click="openPageItem(file)"
            >
              <span
                class="relative flex items-center justify-center overflow-hidden rounded-lg"
                :class="soloHex(file) ? 'h-14' : 'h-28 bg-zinc-100'"
                :style="soloHex(file) ? { backgroundColor: soloHex(file) } : undefined"
              >
                <template v-if="!soloHex(file)">
                  <SwatchStrip
                    v-if="fileSwatches(file).length && !isLogo(liveContentType(file), shownFile(file).originalName) && !isMotion(liveContentType(file), shownFile(file).originalName)"
                    :colors="fileSwatches(file)"
                  />
                  <video
                    v-else-if="isMotion(liveContentType(file), shownFile(file).originalName)"
                    class="pointer-events-none max-h-24 max-w-full object-contain"
                    :src="previewUrl(file)"
                    muted
                    playsinline
                    preload="metadata"
                    tabindex="-1"
                  />
                  <img
                    v-else-if="isLogo(liveContentType(file), shownFile(file).originalName)"
                    class="max-h-24 max-w-full object-contain"
                    :src="previewUrl(file)"
                    :alt="file.originalName"
                  >
                  <FileKindMark
                    v-else
                    :kind="fileBadge(file)"
                  />
                </template>
              </span>
              <span class="mt-2 block truncate text-sm">{{ fileLabel(file) }}</span>
              <span
                v-if="!(viewGroupTab[block.id]) && groupName(item, file)"
                class="text-xs text-zinc-500"
              >{{ groupName(item, file) }}</span>
              <AssetDate :value="assetFor(file)?.createdAt" />
            </button>
            <FileNoteStatus
              :asset-id="file.assetId"
              :counts="assetNoteCounts"
              :members="members"
              :ready="noteCountsReady"
            />
            <SimplifiedToggle
              v-if="file.assetId && simplifiedReady"
              class="mt-2"
              :checked="fileInSimplified(file)"
              :label="simplifiedLabel"
              :versions="simplifiedVersions"
              :version-id="simplifiedVersionId"
              @change="toggleFileSimplified(file, $event)"
              @pick="emit('simplifiedPick', $event)"
            />
            <ul
              v-if="colorsOf(file).length"
              :class="soloHex(file) ? 'mt-2 space-y-0.5' : 'mt-2 space-y-1'"
            >
              <li
                v-for="color in colorsOf(file)"
                :key="color.label + color.value"
                class="flex items-center gap-2"
              >
                <span class="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-400">{{ color.label }}</span>
                <span class="min-w-0 flex-1 font-mono text-xs" :class="soloHex(file) ? 'break-words' : 'truncate'">{{ color.value }}</span>
                <button
                  class="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                  type="button"
                  :aria-label="copiedKey === file.id + ':' + color.label + ':' + color.value ? 'Copied' : 'Copy ' + color.label + ' ' + color.value"
                  :title="copiedKey === file.id + ':' + color.label + ':' + color.value ? 'Copied' : 'Copy ' + color.label"
                  @click="copyColor(file.id, color)"
                >
                  <svg
                    v-if="copiedKey === file.id + ':' + color.label + ':' + color.value"
                    class="h-3.5 w-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  <svg
                    v-else
                    class="h-3.5 w-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <rect
                      x="9"
                      y="9"
                      width="11"
                      height="11"
                      rx="2"
                    />
                    <path d="M5 15V5a2 2 0 0 1 2-2h10" />
                  </svg>
                </button>
              </li>
            </ul>
            <ul
              v-if="stylesOf(file).length"
              class="mt-2 space-y-1"
            >
              <li
                v-for="style in stylesOf(file)"
                :key="style"
                class="flex items-center justify-between gap-2 text-sm"
              >
                <span>{{ style }}</span>
                <button
                  v-if="file.assetId && fontDownloads(file).find((font) => font.style === style)"
                  class="btn-download"
                  type="button"
                  @click="downloadLinkedFont(file, style)"
                >
                  {{ fontDownloadLabel(file, style) }}
                </button>
              </li>
            </ul>
            <ul
              v-if="savedDownloads(file).length"
              class="mt-2 space-y-1"
            >
              <li
                v-for="item in savedDownloads(file)"
                :key="item.id"
                class="flex items-center justify-between gap-2 text-sm"
              >
                <span>{{ item.name }}</span>
                <button
                  class="btn-download"
                  type="button"
                  @click="downloadLinkedFile(file, item.id)"
                >
                  {{ item.file ? downloadExtensionLabel(item.file.originalName) : "Download" }}
                </button>
              </li>
            </ul>
            <div
              v-if="embedSnippet(file)"
              class="mt-2"
            >
              <p class="break-all rounded-lg bg-zinc-100 px-3 py-2 font-mono text-xs">
                {{ embedSnippet(file) }}
              </p>
              <button
                class="btn-download mt-2"
                type="button"
                @click="copyEmbed(file)"
              >
                {{ copiedKey === "embed:" + file.id ? "Copied" : "Copy code" }}
              </button>
            </div>
            <button
              v-else-if="canDownloadFile(file)"
              class="btn-download mt-2"
              type="button"
              @click="downloadPageFile(file)"
            >
              {{ downloadLabel(file) }}
            </button>
          </div>
          </div>
        </div>
        <template v-else-if="block.type === 'pictures'">
          <div
            v-if="blockPictures(item, block.id).length"
            class="mt-3 flex flex-wrap items-start gap-3"
            :class="blockColumnClass(block)"
          >
            <PictureTile
              v-for="(image, index) in blockPictures(item, block.id)"
              :key="image.id"
              :src="imageUrl(image.id)"
              :alt="image.originalName"
              :size="image.displaySize"
              :content-type="image.contentType"
              @open="openPictures(blockPictures(item, block.id), index)"
            />
          </div>
        </template>
        <template v-else-if="block.type === 'combinations'">
          <div
            v-if="item.combinations.length"
            class="mt-4 grid gap-3 sm:grid-cols-2"
            :class="blockColumnClass(block)"
          >
            <ColorCombinationCard
              v-for="combo in item.combinations"
              :key="combo.id"
              :label="combo.label"
              :note="combo.note"
              :colors="resolvedColors(combo)"
            />
          </div>
          <p
            v-else
            class="mt-3 text-sm text-zinc-500"
            :class="blockColumnClass(block)"
          >
            No combinations yet.
          </p>
        </template>
        </template>
        </div>
      </article>
    </div>

    <Teleport to="body">
      <div
        v-if="pictureSizeImage"
        class="fixed inset-0 z-[70] flex items-end justify-center bg-squid/40 p-4 sm:items-center"
      >
        <div
          ref="pictureSizeDialog"
          class="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl outline-none"
          role="dialog"
          aria-modal="true"
          aria-labelledby="picture-size-title"
          tabindex="-1"
          @keydown.esc.prevent="dismissPictureSize"
        >
          <div class="border-b border-zinc-200 px-5 py-4">
            <h3
              id="picture-size-title"
              class="text-lg font-semibold"
            >
              Choose a display size
            </h3>
            <p class="mt-1 text-sm text-zinc-500">
              {{ pictureSizeImage.originalName }}
              <template v-if="pictureSizeTotal > 1">
                · {{ pictureSizeStep }} of {{ pictureSizeTotal }}
              </template>
            </p>
            <p class="mt-2 text-sm text-zinc-600">
              Pick the size for this section, then confirm. Other pictures can use a different size.
            </p>
          </div>
          <div
            class="grid gap-3 overflow-y-auto px-5 py-4 sm:grid-cols-3"
            role="radiogroup"
            aria-label="Display size"
          >
            <button
              v-for="option in pictureDisplaySizes"
              :key="option"
              class="flex flex-col rounded-2xl border p-3 text-left"
              :class="pictureSizeChoice === option ? 'border-pea bg-pea/10 ring-2 ring-pea' : 'border-zinc-200 bg-white hover:border-zinc-300'"
              type="button"
              role="radio"
              :aria-checked="pictureSizeChoice === option"
              @click="pictureSizeChoice = option"
            >
              <span class="grid h-36 place-items-center rounded-xl bg-zinc-50">
                <img
                  class="object-contain"
                  :class="option === 'small' ? 'max-h-14 max-w-14' : option === 'medium' ? 'max-h-24 max-w-24' : 'max-h-32 max-w-full'"
                  :src="imageUrl(pictureSizeImage.id)"
                  alt=""
                >
              </span>
              <span class="mt-3 block text-sm font-semibold">{{ pictureSizeLabel(option) }}</span>
              <span class="mt-0.5 block text-xs text-zinc-500">{{ pictureSizeNote(option) }}</span>
            </button>
          </div>
          <div class="flex items-center justify-end gap-2 border-t border-zinc-200 px-5 py-4">
            <p
              v-if="error"
              class="mr-auto text-sm text-red-700"
              role="alert"
            >
              {{ error }}
            </p>
            <button
              class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm disabled:opacity-60"
              type="button"
              :disabled="pictureSizeSaving"
              @click="dismissPictureSize"
            >
              Cancel
            </button>
            <button
              class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-60"
              type="button"
              :disabled="pictureSizeSaving"
              @click="confirmPictureSize"
            >
              {{ pictureSizeSaving ? "Saving…" : "Use this size" }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <ImageLightbox
      v-if="gallery"
      :images="gallery.images.map((image) => ({ src: imageUrl(image.id), alt: image.originalName, contentType: image.contentType }))"
      :start="gallery.index"
      @close="gallery = null"
    />

    <Teleport to="body">
      <div
        v-if="openFile"
        class="fixed inset-0 z-50 flex items-end justify-center bg-squid/40 p-4 sm:items-center"
        @click.self="openFile = null"
      >
        <div
          class="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
          role="dialog"
          aria-modal="true"
          :aria-label="fileLabel(openFile)"
        >
          <button
            v-if="previewIndex >= 0 && previewQueue.length > 1"
            class="absolute left-3 top-1/2 z-10 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white text-squid shadow ring-1 ring-zinc-200"
            type="button"
            aria-label="Previous asset"
            @click="stepPreview(-1)"
          >
            <svg
              class="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="m15 6-6 6 6 6" />
            </svg>
          </button>
          <button
            v-if="previewIndex >= 0 && previewQueue.length > 1"
            class="absolute right-3 top-1/2 z-10 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white text-squid shadow ring-1 ring-zinc-200"
            type="button"
            aria-label="Next asset"
            @click="stepPreview(1)"
          >
            <svg
              class="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="m9 6 6 6-6 6" />
            </svg>
          </button>
          <div class="flex items-start justify-between gap-3 px-5 py-4">
            <div class="min-w-0">
              <h3 class="truncate text-lg font-semibold">
                {{ fileLabel(openFile) }}
              </h3>
              <p class="mt-1 text-sm text-zinc-500">
                <template v-if="isCombinationFile(openFile)">
                  Color combination
                </template>
                <template v-else>
                  {{ extension(openFile.originalName) }} · {{ formatSize(openFile.sizeBytes) }}
                </template>
                <template v-if="previewIndex >= 0 && previewQueue.length > 1">
                  · {{ previewIndex + 1 }} / {{ previewQueue.length }}
                </template>
              </p>
              <AssetDate :value="assetFor(openFile)?.createdAt" />
              <FileNoteStatus
                :asset-id="openFile.assetId"
                :counts="assetNoteCounts"
                :members="members"
                :ready="noteCountsReady"
              />
              <SimplifiedToggle
                v-if="openFile.assetId && !previewing && simplifiedReady"
                class="mt-2 max-w-xs"
                :checked="fileInSimplified(openFile)"
                :label="simplifiedLabel"
                :versions="simplifiedVersions"
                :version-id="simplifiedVersionId"
                @change="toggleFileSimplified(openFile, $event)"
                @pick="emit('simplifiedPick', $event)"
              />
            </div>
            <button
              class="rounded-lg px-3 py-2 text-sm"
              type="button"
              @click="openFile = null"
            >
              Close
            </button>
          </div>
          <div class="min-h-0 flex-1 overflow-auto pb-1">
            <div
              class="relative mx-5 overflow-hidden rounded-xl"
              :class="soloHex(openFile) ? 'h-16' : isPdfFile(openFile.contentType, openFile.originalName) ? 'h-[65vh] bg-zinc-100' : isParentAsset(openFile) ? 'flex h-48 items-center justify-center bg-zinc-100' : 'flex min-h-72 items-center justify-center bg-zinc-100'"
              :style="soloHex(openFile) ? { backgroundColor: soloHex(openFile) } : undefined"
            >
              <template v-if="!soloHex(openFile)">
                <ColorCombinationCard
                  v-if="isCombinationFile(openFile)"
                  class="m-4 w-full max-w-md"
                  :label="openFile.originalName"
                  :note="assetFor(openFile)?.combination?.note ?? ''"
                  :colors="fileCombinationColors(openFile)"
                />
                <video
                  v-else-if="isMotion(liveContentType(openFile), shownFile(openFile).originalName)"
                  class="max-h-[60vh] w-full object-contain"
                  :src="previewUrl(openFile)"
                  :aria-label="openFile.originalName"
                  controls
                  playsinline
                  autoplay
                  muted
                />
                <img
                  v-else-if="isLogo(liveContentType(openFile), shownFile(openFile).originalName)"
                  class="max-w-full object-contain"
                  :class="isParentAsset(openFile) ? 'max-h-44' : 'max-h-[60vh]'"
                  :src="previewUrl(openFile)"
                  :alt="openFile.originalName"
                >
                <PdfPreview
                  v-else-if="isPdfFile(openFile.contentType, openFile.originalName)"
                  :src="previewUrl(openFile)"
                />
                <FileKindMark
                  v-else
                  :kind="extension(openFile.originalName)"
                />
              </template>
            </div>
            <ul
              v-if="isParentAsset(openFile) && paletteMembersOf(openFile).length"
              class="mx-5 mt-4 space-y-2 border-t border-zinc-100 pt-3"
            >
              <li
                v-for="member in paletteMembersOf(openFile)"
                :key="member.id"
                class="flex items-center gap-3"
              >
                <span
                  class="h-8 w-8 shrink-0 rounded-md border border-zinc-200"
                  :style="{ backgroundColor: hexOf(member) || '#e4e4e7' }"
                />
                <span class="min-w-0 flex-1 truncate text-sm">{{ member.name }}</span>
              </li>
            </ul>
            <ul
              v-if="isParentAsset(openFile) && packedFiles(assetFor(openFile)).length"
              class="mx-5 mt-4 space-y-1 border-t border-zinc-100 pt-3"
            >
              <li
                v-for="part in packedFiles(assetFor(openFile))"
                :key="part.kind + part.id"
                class="flex items-center justify-between gap-2 text-sm"
              >
                <span class="min-w-0 truncate">{{ part.label }}</span>
                <button
                  class="btn-download"
                  type="button"
                  @click="downloadOpenPart(part)"
                >
                  {{ downloadExtensionLabel(part.originalName) }}
                </button>
              </li>
            </ul>
          </div>
          <p
            v-if="dialogError"
            class="px-5 pt-3 text-sm text-red-700"
            role="alert"
          >
            {{ dialogError }}
          </p>
          <div
            v-if="openFile && embedSnippet(openFile)"
            class="px-5 pt-4"
          >
            <p class="break-all rounded-lg bg-zinc-100 px-3 py-2 font-mono text-xs">
              {{ embedSnippet(openFile) }}
            </p>
          </div>
          <div class="flex flex-wrap gap-2 px-5 py-4">
            <button
              v-if="openFile.assetId"
              class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium disabled:opacity-60"
              type="button"
              :disabled="duplicatingAsset || deletingAsset"
              @click="duplicateOpenAsset"
            >
              {{ duplicatingAsset ? "Duplicating…" : "Duplicate" }}
            </button>
            <button
              class="rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-700 disabled:opacity-60"
              type="button"
              :disabled="duplicatingAsset || deletingAsset"
              @click="deleteOpenAsset"
            >
              {{ deletingAsset ? "Deleting…" : "Delete" }}
            </button>
            <router-link
              v-if="editAssetPath(openFile)"
              class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
              :to="editAssetPath(openFile)"
            >
              Edit
            </router-link>
            <button
              v-if="openFile && embedSnippet(openFile)"
              class="btn-download"
              type="button"
              @click="copyEmbed(openFile)"
            >
              {{ copiedKey === "embed:" + openFile.id ? "Copied" : "Copy code" }}
            </button>
            <button
              v-else-if="canDownloadFile(openFile)"
              class="btn-download"
              type="button"
              @click="downloadPageFile(openFile)"
            >
              Download
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="pickerSectionId"
        class="fixed inset-0 z-50 flex items-end justify-center bg-squid/40 p-4 sm:items-center"
        @click.self="closePicker"
      >
        <div
          class="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
          role="dialog"
          aria-modal="true"
          aria-label="Add a file"
        >
          <div class="flex items-start justify-between gap-3 border-b border-zinc-200 px-5 py-4">
            <div>
              <h3 class="text-lg font-semibold">
                Add a file
              </h3>
              <p class="mt-1 text-sm text-zinc-500">
                Upload a new file, add a link, or choose an asset that is already in the library.
              </p>
            </div>
            <button
              class="rounded-lg px-3 py-2 text-sm"
              type="button"
              @click="closePicker"
            >
              Close
            </button>
          </div>
          <div class="overflow-auto px-5 py-4">
            <div class="flex flex-wrap items-center gap-2">
              <label class="inline-flex cursor-pointer rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid">
                Upload a new file
                <input
                  class="sr-only"
                  type="file"
                  multiple
                  @change="addDownload"
                >
              </label>
            </div>
            <form
              class="mt-4 flex flex-wrap items-end gap-2"
              @submit.prevent="addLink"
            >
              <label class="min-w-56 flex-1 text-sm">
                <span class="mb-1 block font-medium">Or add a link</span>
                <input
                  v-model="linkDraft"
                  class="w-full rounded-xl border border-zinc-300 px-3 py-2"
                  type="url"
                  placeholder="https://"
                  aria-label="Link"
                  required
                >
              </label>
              <label class="min-w-40 flex-1 text-sm">
                <span class="mb-1 block font-medium">Name</span>
                <input
                  v-model="linkName"
                  class="w-full rounded-xl border border-zinc-300 px-3 py-2"
                  type="text"
                  maxlength="180"
                  placeholder="Optional"
                  aria-label="Link name"
                >
              </label>
              <button
                class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium disabled:opacity-60"
                type="submit"
                :disabled="savingLink"
              >
                {{ savingLink ? "Saving…" : "Save link" }}
              </button>
            </form>
            <p
              v-if="linkError"
              class="mt-2 text-sm text-red-700"
              role="alert"
            >
              {{ linkError }}
            </p>
            <p class="mb-3 mt-6 text-sm font-medium">
              Or choose an asset already here
            </p>
            <input
              v-model="libraryQuery"
              class="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm"
              type="search"
              placeholder="Search assets"
              aria-label="Search assets"
            >
            <LoadingSpinner
              v-if="libraryLoading"
              class="mt-4"
              label="Loading the library"
            />
            <p
              v-else-if="pickerAssets.length === 0"
              class="mt-4 text-sm text-zinc-500"
            >
              No assets match.
            </p>
            <ul
              v-else
              class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3"
            >
              <li
                v-for="asset in pickerAssets"
                :key="asset.id"
              >
                <button
                  class="w-full rounded-xl border border-zinc-200 p-3 text-left hover:border-zinc-400"
                  type="button"
                  @click="chooseAsset(asset)"
                >
                  <span class="relative flex h-24 items-center justify-center overflow-hidden rounded-lg bg-zinc-100">
                    <video
                      v-if="asset.file && isMotion(asset.file.contentType, asset.file.originalName)"
                      class="pointer-events-none max-h-20 max-w-full object-contain"
                      :src="assetPreviewUrl(asset)"
                      muted
                      playsinline
                      preload="metadata"
                      tabindex="-1"
                    />
                    <img
                      v-else-if="asset.file && isLogo(asset.file.contentType, asset.file.originalName)"
                      class="max-h-20 max-w-full object-contain"
                      :src="assetPreviewUrl(asset)"
                      :alt="asset.name"
                    >
                    <SwatchStrip
                      v-else-if="assetSwatches(asset).length"
                      :colors="assetSwatches(asset)"
                    />
                    <FileKindMark
                      v-else
                      :kind="asset.combination ? 'MIX' : asset.link && !asset.file ? 'LINK' : extension(asset.file?.originalName || asset.name)"
                    />
                  </span>
                  <span class="mt-2 block truncate text-sm font-medium">{{ asset.name }}</span>
                  <AssetDate :value="asset.createdAt" />
                </button>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </Teleport>
    <PageNotes
      v-if="notesOpen && !previewing"
      :folder-id="folderId"
      :folder-name="folderName"
      :sections="noteSections"
      :section-id="notesFocusId || noteSectionId"
      :page-note-label="pageNoteMark?.label ?? ''"
      :highlight-id="noteHighlightId"
      @close="closeNotes"
    />
  </section>
</template>
