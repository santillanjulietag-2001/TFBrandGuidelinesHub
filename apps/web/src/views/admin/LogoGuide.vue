<script setup lang="ts">
import { BRAND_GUIDELINE_PAGES, layoutBlocks, normalizeAssetLink, type GuidelineBlock } from "@tfhub/shared";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { api, uploadFile } from "../../api";
import AssetDate from "../../components/AssetDate.vue";
import ColorCombinationCard from "../../components/ColorCombinationCard.vue";
import FileKindMark from "../../components/FileKindMark.vue";
import ImageLightbox from "../../components/ImageLightbox.vue";
import LogoDownloadList from "../../components/LogoDownloadList.vue";
import PdfPreview from "../../components/PdfPreview.vue";
import RichText from "../../components/RichText.vue";
import RichTextEditor from "../../components/RichTextEditor.vue";
import { beginDownload, isPdfFile, logoBundleFor, openDownload, type DownloadFile, type LogoBundle } from "../../download";
import { omitRichBlocks } from "../../rich-text";
import { useCategoriesStore } from "../../stores/categories";

type PageImage = { id: string; storageKey: string; originalName: string; contentType: string };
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
};
type LibraryAsset = {
  id: string;
  name: string;
  createdAt?: string;
  tags: string[];
  colors?: ColorValue[];
  fonts?: FontStyle[];
  palette?: { role: "group"; memberIds: string[] } | { role: "member"; groupId: string } | null;
  file: { originalName: string; contentType: string; sizeBytes: number } | null;
  link?: string | null;
};

const COLOR_LABELS = ["HEX", "RGB", "CMYK", "Pantone"];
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
  blocks: PageBlock[];
};
type PageDocument = { intro: string; sections: PageSection[] };

const props = defineProps<{ folderId: string; folderName: string }>();
const emit = defineEmits<{ preview: [value: boolean]; created: []; editing: [value: boolean] }>();
const route = useRoute();
const folders = useCategoriesStore();

const error = ref("");
const editing = ref(false);
const previewing = ref(false);
const saving = ref(false);
const renaming = ref(false);
const nameDraft = ref("");
let savingName = false;
const draft = ref<PageDocument>(blankPage());
const saved = ref<PageDocument | null>(null);
const pickerSectionId = ref("");
const library = ref<LibraryAsset[]>([]);
const libraryQuery = ref("");
const libraryLoading = ref(false);
const linkDraft = ref("https://");
const linkName = ref("");
const linkError = ref("");
const savingLink = ref(false);
const outsideCombinations = ref<Array<ColorCombination & { source: string }>>([]);
const openFile = ref<PageFile | null>(null);
const gallery = ref<{ images: PageImage[]; index: number } | null>(null);
const copiedKey = ref("");
const draggedImage = ref<{ sectionId: string; imageId: string } | null>(null);
const dropTargetId = ref("");
const draggedBlock = ref<{ sectionId: string; blockId: string } | null>(null);
const blockDropId = ref("");
const draggedSectionId = ref("");
const sectionDropId = ref("");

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
    if ((!asset.file && !asset.link) || chosen.has(asset.id) || asset.palette?.role === "member") {
      return false;
    }
    if (!query) {
      return true;
    }
    return asset.name.toLowerCase().includes(query) || (asset.file?.originalName ?? "").toLowerCase().includes(query) || (asset.link ?? "").toLowerCase().includes(query);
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
  editing.value = false;
  previewing.value = false;
  renaming.value = false;
  nameDraft.value = "";
  pickerSectionId.value = "";
  void loadPage();
});

watch(() => folders.pageRevision, () => {
  editing.value = false;
  previewing.value = false;
  void loadPage();
});

watch(
  () => (folders.outlines[props.folderId] ?? []).map((section) => section.id).join("\n"),
  (order) => {
    const ids = order ? order.split("\n") : [];
    const current = draft.value.sections.map((section) => section.id);
    if (ids.length !== current.length || ids.join("\n") === current.join("\n")) {
      return;
    }
    if (!ids.every((id) => current.includes(id))) {
      return;
    }
    const byId = new Map(draft.value.sections.map((section) => [section.id, section]));
    const next = ids.flatMap((id) => {
      const section = byId.get(id);
      return section ? [section] : [];
    });
    if (next.length === current.length) {
      draft.value.sections = next;
    }
  },
);

watch(() => props.folderName, () => {
  if (!saved.value && !editing.value) {
    draft.value = normalize(copyPage(startingPage()));
  }
});

onMounted(() => {
  void loadPage();
  void loadLibrary();
});

onBeforeUnmount(() => {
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
  const next: PageSection = { id, title, kind, body, images: [], files: [], combinations: [], blocks: [] };
  next.blocks = layoutBlocks(next);
  return next;
}

function blankPage(): PageDocument {
  return { intro: "", sections: [] };
}

function startingPage(): PageDocument {
  const branded = BRAND_GUIDELINE_PAGES[props.folderName];
  return branded ? copyPage(branded as unknown as PageDocument) : blankPage();
}

function normalize(page: PageDocument): PageDocument {
  return {
    intro: page.intro ?? "",
    sections: (page.sections ?? []).map((item) => {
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
        })),
        blocks: [],
      };
      next.blocks = layoutBlocks({ ...next, blocks: item.blocks });
      return next;
    }),
  };
}

async function loadPage(): Promise<void> {
  try {
    const page = await api<{ document: PageDocument | null }>("/api/admin/categories/" + props.folderId + "/page");
    saved.value = page.document ? normalize(page.document) : null;
    draft.value = normalize(copyPage(saved.value ?? startingPage()));
    await revealSection();
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The page could not be loaded.";
  }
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

function openEditor(): void {
  previewing.value = false;
  renaming.value = false;
  if (!savingName) {
    nameDraft.value = props.folderName;
  }
  editing.value = true;
  draft.value = normalize(copyPage(saved.value ?? startingPage()));
  if (folderKind.value === "color") {
    for (const section of draft.value.sections) {
      for (const file of section.files) {
        ensureFileColors(file);
      }
    }
  }
  void loadOutsideCombinations();
}

function addSection(kind: PageSection["kind"]): void {
  const title = kind === "files" ? "New files" : kind === "combinations" ? "Color combinations" : "New explanation";
  draft.value.sections.push(section(crypto.randomUUID(), title, kind));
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
  item.combinations = item.combinations.filter((combo) => combo.id !== id);
}

function removeSection(id: string): void {
  draft.value.sections = draft.value.sections.filter((item) => item.id !== id);
  publishOutline();
}

function publishOutline(): void {
  folders.setOutline(
    props.folderId,
    draft.value.sections.map((section) => ({
      id: section.id,
      title: section.title.trim() || "Untitled",
    })),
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
  if (draggedBlock.value || draggedImage.value || !draggedSectionId.value || draggedSectionId.value === sectionId) {
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "move";
  }
  sectionDropId.value = sectionId;
}

function dropSection(sectionId: string, event: DragEvent): void {
  event.preventDefault();
  const fromId = draggedSectionId.value;
  draggedSectionId.value = "";
  sectionDropId.value = "";
  if (!fromId || fromId === sectionId) {
    return;
  }
  const items = draft.value.sections;
  const from = items.findIndex((item) => item.id === fromId);
  const to = items.findIndex((item) => item.id === sectionId);
  if (from < 0 || to < 0) {
    return;
  }
  const [moved] = items.splice(from, 1);
  if (moved) {
    items.splice(to, 0, moved);
  }
  publishOutline();
}

function addTextBlock(item: PageSection): void {
  if (item.blocks.filter((block) => block.type === "text").length >= 8) {
    return;
  }
  item.blocks.push({ id: crypto.randomUUID(), type: "text", body: "" });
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

function removeBlock(item: PageSection, blockId: string): void {
  const block = item.blocks.find((entry) => entry.id === blockId);
  if (!block || block.type === "title") {
    return;
  }
  if (block.type === "assets" && item.files.length > 0) {
    return;
  }
  if (block.type === "pictures" && item.images.length > 0) {
    return;
  }
  if (block.type === "combinations" && item.combinations.length > 0) {
    return;
  }
  item.blocks = item.blocks.filter((entry) => entry.id !== blockId);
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

function startBlockDrag(sectionId: string, blockId: string, event: DragEvent): void {
  draggedBlock.value = { sectionId, blockId };
  event.dataTransfer?.setData("text/plain", blockId);
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
  }
}

function endBlockDrag(): void {
  draggedBlock.value = null;
  blockDropId.value = "";
}

function allowBlockDrop(section: PageSection, blockId: string, event: DragEvent): void {
  const drag = draggedBlock.value;
  if (draggedImage.value || !drag || drag.sectionId !== section.id || drag.blockId === blockId) {
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "move";
  }
  blockDropId.value = section.id + ":" + blockId;
}

function dropBlock(section: PageSection, blockId: string, event: DragEvent): void {
  event.preventDefault();
  const drag = draggedBlock.value;
  draggedBlock.value = null;
  blockDropId.value = "";
  if (!drag || drag.sectionId !== section.id || drag.blockId === blockId) {
    return;
  }
  const from = section.blocks.findIndex((block) => block.id === drag.blockId);
  const to = section.blocks.findIndex((block) => block.id === blockId);
  if (from < 0 || to < 0) {
    return;
  }
  const [moved] = section.blocks.splice(from, 1);
  if (moved) {
    section.blocks.splice(to, 0, moved);
  }
}

function moveFile(item: PageSection, index: number, direction: -1 | 1): void {
  const next = index + direction;
  if (next < 0 || next >= item.files.length) {
    return;
  }
  const [current] = item.files.splice(index, 1);
  if (current) {
    item.files.splice(next, 0, current);
  }
}

async function addImage(item: PageSection, event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) {
    return;
  }
  error.value = "";
  try {
    const image = await uploadFile<PageImage>("/api/admin/categories/" + props.folderId + "/page/images", file);
    item.images.push(image);
    await persist(false);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The image could not be added.";
  }
}

async function openPicker(sectionId: string): Promise<void> {
  pickerSectionId.value = sectionId;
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
  libraryQuery.value = "";
  linkDraft.value = "https://";
  linkName.value = "";
  linkError.value = "";
}

function externalLink(file: PageFile): string {
  const asset = assetFor(file);
  return asset?.link && !asset.file ? asset.link : "";
}

function openPageItem(file: PageFile): void {
  const link = externalLink(file);
  if (link) {
    window.open(link, "_blank", "noopener,noreferrer");
    return;
  }
  openFile.value = file;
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
      const body = blocks
        .filter((block) => block.type === "text")
        .map((block) => block.body.trim())
        .filter(Boolean)
        .join("\n\n")
        .slice(0, 32000);
      return {
        ...section,
        body,
        blocks,
        files: section.files.map((file) => ({
          ...file,
          colors: file.colors
            .map((row) => ({ label: row.label.trim(), value: row.value.trim() }))
            .filter((row) => row.label && row.value),
          styles: [...new Set(file.styles.map((style) => style.trim()).filter(Boolean))],
        })),
      };
    }),
  };
}

function assetFor(file: PageFile): LibraryAsset | undefined {
  return file.assetId ? library.value.find((asset) => asset.id === file.assetId) : undefined;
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
  const linked = assetFor(file)?.colors?.filter((row) => row.value.trim()) ?? [];
  if (linked.length > 0) {
    return linked;
  }
  return file.colors.filter((row) => row.value.trim());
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
  if (!/\b(HEX|RGB|CMYK|Pantone)\b/i.test(trimmed)) {
    return false;
  }
  const name = trimmed.split(/[—–]/)[0]?.trim().toLowerCase() ?? "";
  if (name && names.has(name)) {
    return true;
  }
  return trimmed.split(/[—–]/).slice(1).some((part) => {
    const value = normalizeColor(part.replace(/^(HEX|RGB|CMYK|Pantone)\s+/i, ""));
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

function ensureFileColors(file: PageFile): void {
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

function fileBadge(file: PageFile): string {
  return externalLink(file) ? "LINK" : extension(file.originalName);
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

function fontDownloadLabel(file: PageFile, style: string): string {
  const font = fontDownloads(file).find((item) => item.style === style);
  const extension = font?.file?.originalName.split(".").pop()?.toLowerCase() ?? "";
  return extension === "otf" || extension === "ttf" ? "Download ." + extension : "Download";
}

async function addDownload(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  const item = draft.value.sections.find((section) => section.id === pickerSectionId.value);
  if (!file || !item) {
    return;
  }
  error.value = "";
  try {
    const savedFile = await uploadFile<PageFile>("/api/admin/categories/" + props.folderId + "/page/files", file);
    const next = { ...savedFile, colors: savedFile.colors ?? [], styles: savedFile.styles ?? [] };
    if (folderKind.value === "color") {
      ensureFileColors(next);
    }
    item.files.push(next);
    closePicker();
    await persist(false);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The file could not be added.";
  }
}

async function chooseAsset(asset: LibraryAsset): Promise<void> {
  const item = draft.value.sections.find((section) => section.id === pickerSectionId.value);
  if (!item || (!asset.file && !asset.link) || item.files.some((file) => file.assetId === asset.id)) {
    return;
  }
  error.value = "";
  const next: PageFile = {
    id: crypto.randomUUID(),
    assetId: asset.id,
    originalName: asset.file?.originalName || asset.name,
    contentType: asset.file?.contentType || "text/uri-list",
    sizeBytes: asset.file?.sizeBytes ?? 0,
    colors: asset.colors ?? [],
    styles: (asset.fonts ?? []).map((font) => font.style),
  };
  if (folderKind.value === "color") {
    ensureFileColors(next);
  }
  item.files.push(next);
  closePicker();
  await persist(false);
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
  item.images = item.images.filter((image) => image.id !== imageId);
}

function startImageDrag(sectionId: string, imageId: string, event: DragEvent): void {
  draggedImage.value = { sectionId, imageId };
  event.dataTransfer?.setData("text/plain", imageId);
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "copy";
  }
}

function endImageDrag(): void {
  draggedImage.value = null;
  dropTargetId.value = "";
}

function allowImageDrop(section: PageSection, event: DragEvent): void {
  if (draggedBlock.value || !draggedImage.value || !section.blocks.some((block) => block.type === "assets")) {
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "copy";
  }
  dropTargetId.value = section.id;
}

function leaveImageDrop(section: PageSection, event: DragEvent): void {
  const next = event.relatedTarget;
  if (next instanceof Node && event.currentTarget instanceof Node && event.currentTarget.contains(next)) {
    return;
  }
  if (dropTargetId.value === section.id) {
    dropTargetId.value = "";
  }
}

async function dropImageOnFiles(target: PageSection, event: DragEvent): Promise<void> {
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
  target.files.push({
    id: crypto.randomUUID(),
    storageKey: image.storageKey,
    originalName: image.originalName,
    contentType: image.contentType,
    sizeBytes,
    colors: [],
    styles: [],
  });
  await persist(false);
}

function removeDownload(item: PageSection, fileId: string): void {
  item.files = item.files.filter((file) => file.id !== fileId);
}

async function savePage(): Promise<void> {
  if (saving.value) {
    return;
  }
  error.value = "";
  const next = nameDraft.value.trim();
  if (!next) {
    error.value = "The page needs a name.";
    return;
  }
  await persist(false);
  if (error.value) {
    return;
  }
  const renamed = await commitName(next);
  if (renamed) {
    editing.value = false;
  }
}

async function persist(closeEditor: boolean): Promise<void> {
  saving.value = true;
  error.value = "";
  try {
    const savedPage = await api<{ document: PageDocument }>("/api/admin/categories/" + props.folderId + "/page", {
      method: "PUT",
      body: JSON.stringify(cleanPage(draft.value)),
    });
    saved.value = normalize(savedPage.document);
    draft.value = copyPage(saved.value);
    void folders.loadOutlines();
    if (closeEditor) {
      editing.value = false;
    }
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The page could not be saved.";
  } finally {
    saving.value = false;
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

function previewUrl(file: PageFile): string {
  if (file.assetId) {
    return "/api/admin/assets/" + file.assetId + "/file?inline=1";
  }
  return fileUrl(file.id) + "?inline=1";
}

function assetPreviewUrl(assetId: string): string {
  return "/api/admin/assets/" + assetId + "/file?inline=1";
}

function siblingDownloads(): DownloadFile[] {
  return [
    ...draft.value.sections.flatMap((section) => section.files.map((item) => ({
      name: item.originalName,
      href: item.assetId ? "/api/admin/assets/" + item.assetId + "/file" : fileUrl(item.id),
      sizeBytes: item.sizeBytes,
    }))),
    ...library.value.flatMap((asset) => (asset.file
      ? [{
          name: asset.file.originalName,
          href: "/api/admin/assets/" + asset.id + "/file",
          sizeBytes: asset.file.sizeBytes,
        }]
      : [])),
  ];
}

function packFor(file: PageFile): LogoBundle | null {
  const href = file.assetId ? "/api/admin/assets/" + file.assetId + "/file" : fileUrl(file.id);
  return logoBundleFor(file.originalName, href, siblingDownloads());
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
  const href = file.assetId ? "/api/admin/assets/" + file.assetId + "/file" : fileUrl(file.id);
  openDownload(file.originalName, href, siblingDownloads());
}

function isLogo(contentType: string): boolean {
  return contentType === "image/png"
    || contentType === "image/jpeg"
    || contentType === "image/gif"
    || contentType === "image/webp"
    || contentType === "image/svg+xml";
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
        v-for="item in draft.sections"
        :id="'section-' + item.id"
        :key="item.id"
        class="scroll-mt-56 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <template
          v-for="block in item.blocks"
          :key="block.id"
        >
          <h4
            v-if="block.type === 'title' && item.title"
            class="border-l-4 border-pea pl-3 text-xl font-semibold"
          >
            {{ item.title }}
          </h4>
          <RichText
            v-else-if="block.type === 'text' && visibleText(item, block.body)"
            class="mt-3 max-w-3xl leading-7 text-zinc-700"
            :text="visibleText(item, block.body)"
          />
          <div
            v-else-if="block.type === 'assets' && item.files.length"
            class="mt-3 grid gap-3 sm:grid-cols-2"
          >
          <div
            v-for="file in item.files"
            :key="file.id"
            class="rounded-xl border border-zinc-200 p-3"
            :class="packFor(file) ? 'sm:col-span-2' : ''"
          >
            <button
              class="w-full text-left"
              type="button"
              @click="openPageItem(file)"
            >
              <span class="relative flex h-36 items-center justify-center overflow-hidden rounded-lg bg-zinc-100">
                <img
                  v-if="isLogo(file.contentType)"
                  class="max-h-32 max-w-full object-contain"
                  :src="previewUrl(file)"
                  :alt="file.originalName"
                >
                <FileKindMark
                  v-else
                  :kind="fileBadge(file)"
                />
              </span>
              <span class="mt-3 block truncate text-sm font-medium">{{ file.originalName }}</span>
              <span class="text-xs text-zinc-500">{{ fileBadge(file) }}<template v-if="!externalLink(file)"> · {{ formatSize(file.sizeBytes) }}</template></span>
              <AssetDate :value="assetFor(file)?.createdAt" />
            </button>
            <ul
              v-if="colorsOf(file).length"
              class="mt-3 space-y-1"
            >
              <li
                v-for="color in colorsOf(file)"
                :key="color.label + color.value"
                class="flex items-center gap-2"
              >
                <span class="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-400">{{ color.label }}</span>
                <span class="min-w-0 flex-1 truncate font-mono text-xs">{{ color.value }}</span>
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
                  class="text-xs font-medium"
                  type="button"
                  @click="downloadLinkedFont(file, style)"
                >
                  {{ fontDownloadLabel(file, style) }}
                </button>
              </li>
            </ul>
            <LogoDownloadList
              v-if="packFor(file)"
              class="mt-4"
              :bundle="packFor(file)"
            />
            <button
              v-else
              class="mt-3 rounded-full bg-pea px-3 py-2 text-sm font-bold tracking-tight text-squid"
              type="button"
              @click="downloadPageFile(file)"
            >
              {{ downloadLabel(file) }}
            </button>
          </div>
        </div>
        <template v-else-if="block.type === 'pictures'">
          <div
            v-if="item.images.length"
            class="mt-4 grid gap-3 sm:grid-cols-2"
          >
            <button
              v-for="(image, index) in item.images"
              :key="image.id"
              class="relative cursor-zoom-in overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 text-left"
              type="button"
              :aria-label="'View ' + image.originalName + ' larger'"
              @click="openPictures(item.images, index)"
            >
              <img
                class="w-full"
                :src="imageUrl(image.id)"
                :alt="image.originalName"
              >
              <span
                class="pointer-events-none absolute bottom-2 right-2 grid h-8 w-8 place-items-center rounded-full bg-white/95 text-squid shadow-sm"
                aria-hidden="true"
              >
                <svg
                  class="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                  aria-hidden="true"
                >
                  <circle
                    cx="11"
                    cy="11"
                    r="6"
                  />
                  <path d="m20 20-3.5-3.5" />
                  <path d="M11 8.5v5M8.5 11h5" />
                </svg>
              </span>
            </button>
          </div>
        </template>
        <template v-else-if="block.type === 'combinations'">
          <div
            v-if="item.combinations.length"
            class="mt-4 grid gap-3 sm:grid-cols-2"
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
          >
            No combinations yet.
          </p>
        </template>
        </template>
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
      <div class="block rounded-2xl border border-zinc-200 bg-white p-5">
        <span class="text-sm font-medium">Section description</span>
        <RichTextEditor
          v-model="draft.intro"
          class="mt-3"
          placeholder="Describe this section."
          :rows="4"
        />
      </div>
      <article
        v-for="item in draft.sections"
        :id="'section-' + item.id"
        :key="item.id"
        class="scroll-mt-56 rounded-2xl border border-zinc-200 bg-white p-5"
        :class="[sectionDropId === item.id ? 'ring-2 ring-mint' : '', draggedSectionId === item.id ? 'opacity-50' : '']"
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
              Subcategory
            </p>
            <p class="mt-1 text-sm text-zinc-500">
              Drag this handle to reorder the subcategory. Drag a block handle to reorder its contents.
            </p>
          </div>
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
        <template
          v-for="block in item.blocks"
          :key="block.id"
        >
          <div
            class="mt-4 rounded-xl border border-zinc-200 p-3"
            :class="blockDropId === item.id + ':' + block.id ? 'ring-2 ring-zinc-900 ring-offset-2' : ''"
            @dragover="allowBlockDrop(item, block.id, $event)"
            @drop="dropBlock(item, block.id, $event)"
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
                v-if="block.type === 'text' || (block.type === 'assets' && item.files.length === 0) || (block.type === 'pictures' && item.images.length === 0) || (block.type === 'combinations' && item.combinations.length === 0)"
                class="ml-auto grid h-7 w-7 place-items-center rounded-md text-red-700 hover:bg-red-50"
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
            <label
              v-if="block.type === 'title'"
              class="mt-3 block text-sm font-medium"
            >
              Name on the page
              <input
                v-model="item.title"
                class="mt-2 w-full rounded-xl border border-zinc-300 px-3 py-2 text-base font-normal"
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
              :class="dropTargetId === item.id ? 'ring-2 ring-zinc-900 ring-offset-2' : ''"
              @dragover="allowImageDrop(item, $event)"
              @dragleave="leaveImageDrop(item, $event)"
              @drop.stop="dropImageOnFiles(item, $event)"
            >
          <div
            v-if="item.files.length === 0"
            class="rounded-xl border border-dashed border-zinc-300 px-4 py-8 text-center"
          >
            <p class="text-sm font-medium text-zinc-700">
              The preview shows up here
            </p>
            <p class="mt-1 text-sm text-zinc-500">
              Add a file, or drag a photo here from a pictures block.
            </p>
          </div>
          <ul
            v-else
            class="space-y-3"
          >
            <li
              v-for="(file, fileIndex) in item.files"
              :key="file.id"
              class="flex gap-3 rounded-xl border border-zinc-200 p-3"
            >
              <div class="relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-100">
                <img
                  v-if="isLogo(file.contentType)"
                  class="max-h-20 max-w-full object-contain"
                  :src="previewUrl(file)"
                  :alt="file.originalName"
                >
                <FileKindMark
                  v-else
                  :kind="fileBadge(file)"
                />
              </div>
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium">
                  {{ file.originalName }}
                </p>
                <p class="text-xs text-zinc-500">
                  {{ fileBadge(file) }}<template v-if="!externalLink(file)"> · {{ formatSize(file.sizeBytes) }}</template>
                  <span v-if="file.assetId">· Already in the library</span>
                </p>
                <AssetDate :value="assetFor(file)?.createdAt" />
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
                <div class="mt-3 flex flex-wrap gap-2">
                  <button
                    class="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-sm disabled:opacity-40"
                    type="button"
                    :disabled="fileIndex === 0"
                    @click="moveFile(item, fileIndex, -1)"
                  >
                    <svg class="h-4 w-4" viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M8 3.5 3.5 8h3v4.5h3V8h3L8 3.5Z" fill="currentColor" />
                    </svg>
                    Up
                  </button>
                  <button
                    class="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-sm disabled:opacity-40"
                    type="button"
                    :disabled="fileIndex === item.files.length - 1"
                    @click="moveFile(item, fileIndex, 1)"
                  >
                    <svg class="h-4 w-4" viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M8 12.5 12.5 8h-3V3.5h-3V8h-3L8 12.5Z" fill="currentColor" />
                    </svg>
                    Down
                  </button>
                  <button
                    class="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-red-700"
                    type="button"
                    @click="removeDownload(item, file.id)"
                  >
                    <svg class="h-4 w-4" viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M6 2.5h4l.5 1H13v1.5H3V3.5h2.5l.5-1ZM4.5 6h1.2l.4 7h3.8l.4-7h1.2l-.5 8.2a1 1 0 0 1-1 .8H6a1 1 0 0 1-1-.8L4.5 6Z" fill="currentColor" />
                    </svg>
                    Remove
                  </button>
                </div>
              </div>
            </li>
          </ul>
          <button
            class="mt-4 inline-flex items-center gap-2 rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
            type="button"
            @click="openPicker(item.id)"
          >
            <svg class="h-4 w-4" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M7.25 3.5h1.5V7.25H12.5v1.5H8.75V12.5h-1.5V8.75H3.5v-1.5h3.75V3.5Z" fill="currentColor" />
            </svg>
            Add file
          </button>
          <p class="mt-2 text-xs text-zinc-500">
            Drag a photo from a pictures block to add it here.
          </p>
          </div>
          <div
            v-else-if="block.type === 'pictures'"
            class="mt-3"
          >
          <div
            v-if="item.images.length"
            class="grid gap-3 sm:grid-cols-3"
          >
            <figure
              v-for="image in item.images"
              :key="image.id"
              class="cursor-grab overflow-hidden rounded-xl border border-zinc-200 active:cursor-grabbing"
              draggable="true"
              :title="'Drag ' + image.originalName + ' into an assets block'"
              @dragstart="startImageDrag(item.id, image.id, $event)"
              @dragend="endImageDrag"
            >
              <img
                class="pointer-events-none aspect-video w-full bg-zinc-50 object-contain"
                :src="imageUrl(image.id)"
                :alt="image.originalName"
                draggable="false"
              >
              <button
                class="w-full px-3 py-2 text-left text-sm text-red-700"
                type="button"
                @click="removeImage(item, image.id)"
              >
                Remove image
              </button>
            </figure>
          </div>
          <label class="mt-3 inline-block cursor-pointer rounded-lg border border-zinc-300 px-4 py-2 text-sm">
            Add image
            <input
              class="sr-only"
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              @change="addImage(item, $event)"
            >
          </label>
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
        <div class="mt-4 flex flex-wrap gap-2">
          <button
            class="rounded-lg border border-zinc-300 px-3 py-2 text-sm disabled:opacity-40"
            type="button"
            :disabled="item.blocks.filter((block) => block.type === 'text').length >= 8"
            @click="addTextBlock(item)"
          >
            Add description
          </button>
          <button
            v-if="!item.blocks.some((block) => block.type === 'assets')"
            class="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            type="button"
            @click="addSingletonBlock(item, 'assets')"
          >
            Add assets
          </button>
          <button
            v-if="!item.blocks.some((block) => block.type === 'pictures')"
            class="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            type="button"
            @click="addSingletonBlock(item, 'pictures')"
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
      <div class="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200 bg-white/95 px-5 py-3 backdrop-blur md:left-64">
      <div class="flex flex-wrap items-center gap-2">
        <button
          class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm"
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
        <button
          class="ml-auto rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-60"
          type="button"
          :disabled="saving"
          @click="savePage"
        >
          Save page
        </button>
      </div>
    </div>
    </div>

    <div
      v-else
      class="mt-4 space-y-4"
    >
      <RichText
        v-if="draft.intro"
        class="max-w-3xl rounded-2xl border border-zinc-200 bg-white p-5 text-sm leading-6 text-zinc-600"
        :text="draft.intro"
      />
      <p
        v-else-if="draft.sections.length === 0"
        class="text-sm text-zinc-500"
      >
        This page has no description yet. Use Edit page to write it.
      </p>
      <article
        v-for="item in draft.sections"
        :id="'section-' + item.id"
        :key="item.id"
        class="scroll-mt-56 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm"
      >
        <template
          v-for="block in item.blocks"
          :key="block.id"
        >
          <h3
            v-if="block.type === 'title' && item.title"
            class="border-l-4 border-pea pl-3 text-lg font-semibold"
          >
            {{ item.title }}
          </h3>
          <RichText
            v-else-if="block.type === 'text' && visibleText(item, block.body)"
            class="mt-3 max-w-3xl text-sm leading-6 text-zinc-600"
            :text="visibleText(item, block.body)"
          />
          <div
            v-else-if="block.type === 'assets' && item.files.length"
            class="mt-2 grid gap-3 sm:grid-cols-2"
          >
          <div
            v-for="file in item.files"
            :key="file.id"
            class="rounded-xl border border-zinc-200 p-3"
            :class="packFor(file) ? 'sm:col-span-2' : ''"
          >
            <button
              class="w-full text-left"
              type="button"
              @click="openPageItem(file)"
            >
              <span class="relative flex h-28 items-center justify-center overflow-hidden rounded-lg bg-zinc-100">
                <img
                  v-if="isLogo(file.contentType)"
                  class="max-h-24 max-w-full object-contain"
                  :src="previewUrl(file)"
                  :alt="file.originalName"
                >
                <FileKindMark
                  v-else
                  :kind="fileBadge(file)"
                />
              </span>
              <span class="mt-2 block truncate text-sm">{{ file.originalName }}</span>
              <AssetDate :value="assetFor(file)?.createdAt" />
            </button>
            <ul
              v-if="colorsOf(file).length"
              class="mt-2 space-y-1"
            >
              <li
                v-for="color in colorsOf(file)"
                :key="color.label + color.value"
                class="flex items-center gap-2"
              >
                <span class="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-400">{{ color.label }}</span>
                <span class="min-w-0 flex-1 truncate font-mono text-xs">{{ color.value }}</span>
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
                  class="text-xs font-medium"
                  type="button"
                  @click="downloadLinkedFont(file, style)"
                >
                  {{ fontDownloadLabel(file, style) }}
                </button>
              </li>
            </ul>
            <LogoDownloadList
              v-if="packFor(file)"
              class="mt-4"
              :bundle="packFor(file)"
            />
            <button
              v-else
              class="mt-2 text-sm font-medium"
              type="button"
              @click="downloadPageFile(file)"
            >
              {{ downloadLabel(file) }}
            </button>
          </div>
        </div>
        <template v-else-if="block.type === 'pictures'">
          <div
            v-if="item.images.length"
            class="mt-3 grid gap-3 sm:grid-cols-2"
          >
            <button
              v-for="(image, index) in item.images"
              :key="image.id"
              class="relative cursor-zoom-in overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 text-left"
              type="button"
              :aria-label="'View ' + image.originalName + ' larger'"
              @click="openPictures(item.images, index)"
            >
              <img
                class="w-full"
                :src="imageUrl(image.id)"
                :alt="image.originalName"
              >
              <span
                class="pointer-events-none absolute bottom-2 right-2 grid h-8 w-8 place-items-center rounded-full bg-white/95 text-squid shadow-sm"
                aria-hidden="true"
              >
                <svg
                  class="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                  aria-hidden="true"
                >
                  <circle
                    cx="11"
                    cy="11"
                    r="6"
                  />
                  <path d="m20 20-3.5-3.5" />
                  <path d="M11 8.5v5M8.5 11h5" />
                </svg>
              </span>
            </button>
          </div>
        </template>
        <template v-else-if="block.type === 'combinations'">
          <div
            v-if="item.combinations.length"
            class="mt-4 grid gap-3 sm:grid-cols-2"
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
          >
            No combinations yet.
          </p>
        </template>
        </template>
      </article>
    </div>

    <ImageLightbox
      v-if="gallery"
      :images="gallery.images.map((image) => ({ src: imageUrl(image.id), alt: image.originalName }))"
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
          class="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
          role="dialog"
          aria-modal="true"
          :aria-label="openFile.originalName"
        >
          <div class="flex items-start justify-between gap-3 px-5 py-4">
            <div class="min-w-0">
              <h3 class="truncate text-lg font-semibold">
                {{ openFile.originalName }}
              </h3>
              <p class="mt-1 text-sm text-zinc-500">
                {{ extension(openFile.originalName) }} · {{ formatSize(openFile.sizeBytes) }}
              </p>
              <AssetDate :value="assetFor(openFile)?.createdAt" />
            </div>
            <button
              class="rounded-lg px-3 py-2 text-sm"
              type="button"
              @click="openFile = null"
            >
              Close
            </button>
          </div>
          <div
            class="relative mx-5 min-h-72 flex-1 overflow-hidden rounded-xl bg-zinc-100"
            :class="isPdfFile(openFile.contentType, openFile.originalName) ? 'h-[65vh]' : 'flex items-center justify-center'"
          >
            <img
              v-if="isLogo(openFile.contentType)"
              class="max-h-[60vh] max-w-full object-contain"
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
          </div>
          <div class="px-5 py-4">
            <button
              class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid"
              type="button"
              @click="openFile && downloadPageFile(openFile)"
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
            <p
              v-if="libraryLoading"
              class="mt-4 text-sm text-zinc-500"
            >
              Loading the library…
            </p>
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
                    <img
                      v-if="asset.file && isLogo(asset.file.contentType)"
                      class="max-h-20 max-w-full object-contain"
                      :src="assetPreviewUrl(asset.id)"
                      :alt="asset.name"
                    >
                    <FileKindMark
                      v-else
                      :kind="asset.link && !asset.file ? 'LINK' : extension(asset.file?.originalName || asset.name)"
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
  </section>
</template>
