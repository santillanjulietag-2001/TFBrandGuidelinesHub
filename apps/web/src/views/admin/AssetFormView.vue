<script setup lang="ts">
import { embedCode, embedLinkName, embedStylesheetHref } from "@tfhub/shared";
import { storeToRefs } from "pinia";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api, uploadFile } from "../../api";
import AssetDate from "../../components/AssetDate.vue";
import FavoriteButton from "../../components/FavoriteButton.vue";
import LoadingSpinner from "../../components/LoadingSpinner.vue";
import FileKindMark from "../../components/FileKindMark.vue";
import PdfPreview from "../../components/PdfPreview.vue";
import NoteThread from "../../components/NoteThread.vue";
import PeoplePicker from "../../components/PeoplePicker.vue";
import RichTextEditor from "../../components/RichTextEditor.vue";
import { isPdfFile, openDownload } from "../../download";
import { isPreviewImage, isPreviewVideo } from "../../file-url";
import { type WorkspaceMember } from "../../members";
import { useCategoriesStore, type LibraryCategory } from "../../stores/categories";
import { useSessionStore } from "../../stores/session";

type SubBrand = { id: string; name: string };
type ColorRow = { label: string; value: string };
type FontFile = { originalName: string; contentType: string; sizeBytes: number };
type FontRow = { id: string; style: string; file: FontFile | null; pending: File | null };
type DownloadRow = { id: string; name: string; href: string; file: FontFile | null; pending: File | null };
type Asset = {
  id: string;
  name: string;
  creator: string;
  description: string;
  createdAt: string;
  usageInstructions: string;
  categoryId: string | null;
  subBrandId: string | null;
  status: "draft" | "published" | "archived";
  includeInSimplified: boolean;
  featured: boolean;
  tags: string[];
  colors: ColorRow[];
  fonts: { id: string; style: string; file: FontFile | null }[];
  downloads?: { id: string; name: string; href?: string | null; file: FontFile | null }[];
  pack?: boolean;
  file: FontFile | null;
  palette?: { role: "group"; memberIds: string[] } | { role: "member"; groupId: string } | null;
  link?: string | null;
  filter?: string;
};

const COLOR_LABELS = ["HEX", "RGB", "CMYK", "Pantone", "RAL"];
const FONT_STYLES = ["Thin", "Extra Light", "Light", "Regular", "Italic", "Medium", "Semibold", "Semibold Italic", "Bold", "Bold Italic", "Extra Bold", "Black"];

const route = useRoute();
const router = useRouter();
const session = useSessionStore();
const library = useCategoriesStore();
const { categories } = storeToRefs(library);
const subBrands = ref<SubBrand[]>([]);
const error = ref("");
const saving = ref(false);
const confirmClose = ref(false);
const openedAsDraft = ref(false);
const baseline = ref("");
const name = ref("");
const creator = ref("");
const members = ref<WorkspaceMember[]>([]);
const createdAt = ref("");
const description = ref("");
const tabName = ref("");
const usageInstructions = ref("");
const categoryId = ref("");
const subBrandId = ref("");
const published = ref(false);
const archived = ref(false);
const featured = ref(false);
const includeInSimplified = ref(false);
const tags = ref("");
const colors = ref<ColorRow[]>([]);
const fonts = ref<FontRow[]>([]);
const customStyle = ref("");
const savedFontIds = ref(new Set<string>());
const fontInput = ref<HTMLInputElement | null>(null);
const fontTargetId = ref("");
const pack = ref(false);
const downloads = ref<DownloadRow[]>([]);
const savedDownloadIds = ref(new Set<string>());
const downloadInput = ref<HTMLInputElement | null>(null);
const downloadTargetId = ref("");
const droppingDownloads = ref(false);
const downloadLinkDraft = ref("");
const downloadLinkError = ref("");
const copiedEmbedId = ref("");
const subBrandName = ref("");
const addingSubBrand = ref(false);
type LibraryAsset = {
  id: string;
  name: string;
  createdAt?: string;
  tags: string[];
  palette?: { role: "group"; memberIds: string[] } | { role: "member"; groupId: string } | null;
  file: { originalName: string; contentType: string; sizeBytes: number } | null;
};
type LibraryPick = { id: string; name: string; originalName: string; contentType: string; sizeBytes: number };

const currentFile = ref<Asset["file"]>(null);
const paletteLink = ref<Asset["palette"]>(null);
const selectedFile = ref<File | null>(null);
const libraryPick = ref<LibraryPick | null>(null);
const uploading = ref(false);
const loaded = ref(false);
const droppingFile = ref(false);
const pickerOpen = ref(false);
const link = ref("");
const linkDraft = ref("");
const linkError = ref("");
const assetLinkDraft = ref("");
const assetLinkError = ref("");
const libraryAssets = ref<LibraryAsset[]>([]);
const libraryQuery = ref("");
const libraryLoading = ref(false);

const status = computed({
  get(): "draft" | "published" | "archived" {
    if (archived.value) {
      return "archived";
    }
    if (published.value) {
      return "published";
    }
    return "draft";
  },
  set(value: "draft" | "published" | "archived") {
    published.value = value === "published";
    archived.value = value === "archived";
  },
});

const pickerAssets = computed(() => {
  const query = libraryQuery.value.trim().toLowerCase();
  return libraryAssets.value.filter((asset) => {
    if (!asset.file || asset.id === assetId) {
      return false;
    }
    if (!query) {
      return true;
    }
    return asset.name.toLowerCase().includes(query) || asset.file.originalName.toLowerCase().includes(query);
  }).sort((left, right) => {
    const leftHidden = left.tags.includes("download") ? 1 : 0;
    const rightHidden = right.tags.includes("download") ? 1 : 0;
    if (leftHidden !== rightHidden) {
      return leftHidden - rightHidden;
    }
    return left.name.localeCompare(right.name);
  });
});

const assetId = typeof route.params.id === "string" ? route.params.id : "";

const uploadedCount = computed(() => {
  const value = route.query.uploaded;
  const count = typeof value === "string" ? Number(value) : 0;
  return Number.isInteger(count) && count > 0 ? count : 0;
});

const uploadedMessage = computed(() => {
  if (uploadedCount.value > 1) {
    return "Uploaded " + uploadedCount.value + " files. The others are in the library. This is the last one.";
  }
  return "Uploaded. This file is in the library.";
});

function dismissUploaded(): void {
  const next: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(route.query)) {
    if (key === "uploaded" || value == null) {
      continue;
    }
    if (typeof value === "string") {
      next[key] = value;
    } else if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
      next[key] = value;
    }
  }
  void router.replace({ query: next });
}

const orderedCategories = computed(() => {
  const roots = categories.value
    .filter((category) => category.parentId === null)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const ordered: LibraryCategory[] = [];
  for (const root of roots) {
    ordered.push(root);
    ordered.push(
      ...categories.value
        .filter((category) => category.parentId === root.id)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    );
  }
  return ordered;
});

function categoryKind(id: string): "color" | "type" | "" {
  const seen = new Set<string>();
  let current = categories.value.find((category) => category.id === id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    const folder = current.name.trim().toLowerCase();
    if (folder === "color" || folder === "colors" || folder === "colour" || folder === "colours") {
      return "color";
    }
    if (folder === "typography" || folder === "type" || folder === "typo" || folder.startsWith("typograph")) {
      return "type";
    }
    const parentId = current.parentId;
    current = parentId ? categories.value.find((category) => category.id === parentId) : undefined;
  }
  return "";
}

const specKind = computed(() => categoryKind(categoryId.value));
const showColors = computed(() => specKind.value === "color" || colors.value.some((row) => row.value.trim()));
const showFonts = computed(() => specKind.value === "type" || fonts.value.length > 0);
const motherShape = computed(() => pack.value || downloads.value.length > 0 || fonts.value.some((font) => font.file || font.pending));

function colorPlaceholder(label: string): string {
  const name = label.trim().toLowerCase();
  if (name === "hex") {
    return "#00665E";
  }
  if (name === "rgb") {
    return "0, 102, 94";
  }
  if (name === "cmyk") {
    return "100, 0, 50, 40";
  }
  if (name === "pantone") {
    return "3292 C";
  }
  if (name === "ral") {
    return "RAL 6026";
  }
  return "";
}

type ScreenColor = { hex: string; source: "HEX" | "RGB" | "CMYK" };

function labeledColor(label: string): string {
  return colors.value.find((row) => row.label.trim().toLowerCase() === label)?.value ?? "";
}

function hexFromChannels(red: number, green: number, blue: number): string {
  return "#" + [red, green, blue]
    .map((part) => Math.max(0, Math.min(255, Math.round(part))).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

function screenFromHex(raw: string): string | null {
  const match = raw.trim().match(/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (!match) {
    return null;
  }
  const body = match[1].length === 3 ? match[1].split("").map((char) => char + char).join("") : match[1];
  return "#" + body.toUpperCase();
}

function colorNumbers(raw: string): number[] {
  return [...raw.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
}

function screenFromRgb(raw: string): string | null {
  const parts = colorNumbers(raw);
  if (parts.length < 3) {
    return null;
  }
  const [red, green, blue] = parts;
  if ([red, green, blue].some((part) => part < 0 || part > 255)) {
    return null;
  }
  return hexFromChannels(red, green, blue);
}

function screenFromCmyk(raw: string): string | null {
  const parts = colorNumbers(raw);
  if (parts.length < 4) {
    return null;
  }
  const [cyan, magenta, yellow, black] = parts;
  if ([cyan, magenta, yellow, black].some((part) => part < 0 || part > 100)) {
    return null;
  }
  const key = 1 - black / 100;
  return hexFromChannels(
    255 * (1 - cyan / 100) * key,
    255 * (1 - magenta / 100) * key,
    255 * (1 - yellow / 100) * key,
  );
}

const colorPreview = computed((): ScreenColor | null => {
  const hex = screenFromHex(labeledColor("hex"));
  if (hex) {
    return { hex, source: "HEX" };
  }
  const rgb = screenFromRgb(labeledColor("rgb"));
  if (rgb) {
    return { hex: rgb, source: "RGB" };
  }
  const cmyk = screenFromCmyk(labeledColor("cmyk"));
  if (cmyk) {
    return { hex: cmyk, source: "CMYK" };
  }
  return null;
});

function previewInk(hex: string): string {
  const red = Number.parseInt(hex.slice(1, 3), 16);
  const green = Number.parseInt(hex.slice(3, 5), 16);
  const blue = Number.parseInt(hex.slice(5, 7), 16);
  const luminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
  return luminance > 0.62 ? "#1c1917" : "#fafaf9";
}

function onPickColor(event: Event): void {
  const input = event.target as HTMLInputElement;
  const hex = input.value.toUpperCase();
  const row = colors.value.find((item) => item.label.trim().toLowerCase() === "hex");
  if (row) {
    row.value = hex;
    return;
  }
  colors.value.unshift({ label: "HEX", value: hex });
}

function ensureColorRows(): void {
  const extras = colors.value.filter((row) => !COLOR_LABELS.some((label) => label.toLowerCase() === row.label.toLowerCase()));
  const standard = COLOR_LABELS.map((label) => colors.value.find((row) => row.label.toLowerCase() === label.toLowerCase()) ?? { label, value: "" });
  colors.value = [...standard, ...extras];
}

function styleSelected(style: string): boolean {
  return fonts.value.some((font) => font.style.toLowerCase() === style.toLowerCase());
}

function toggleStyle(style: string): void {
  const existing = fonts.value.find((font) => font.style.toLowerCase() === style.toLowerCase());
  if (existing) {
    fonts.value = fonts.value.filter((font) => font.id !== existing.id);
    return;
  }
  fonts.value = [...fonts.value, { id: crypto.randomUUID(), style, file: null, pending: null }];
}

function addCustomStyle(): void {
  const style = customStyle.value.trim();
  customStyle.value = "";
  if (!style || styleSelected(style)) {
    return;
  }
  fonts.value = [...fonts.value, { id: crypto.randomUUID(), style, file: null, pending: null }];
}

function removeFont(id: string): void {
  fonts.value = fonts.value.filter((font) => font.id !== id);
}

function pickFontFile(id: string): void {
  fontTargetId.value = id;
  fontInput.value?.click();
}

function applySavedFonts(saved: Asset, pending: Map<string, File>): void {
  fonts.value = saved.fonts.map((font) => ({ ...font, pending: pending.get(font.id) ?? null }));
  savedFontIds.value = new Set(saved.fonts.map((font) => font.id));
}

async function onFontFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  const fontId = fontTargetId.value;
  input.value = "";
  const row = fonts.value.find((font) => font.id === fontId);
  if (!file || !row) {
    return;
  }
  const fontName = file.name.toLowerCase();
  if (!fontName.endsWith(".ttf") && !fontName.endsWith(".otf")) {
    error.value = "Choose a .ttf or .otf file.";
    return;
  }
  error.value = "";
  if (assetId && savedFontIds.value.has(fontId)) {
    uploading.value = true;
    try {
      const saved = await uploadFile<Asset>("/api/admin/assets/" + assetId + "/fonts/" + fontId + "/file", file);
      const pending = new Map(fonts.value.flatMap((font) => (font.pending && font.id !== fontId ? [[font.id, font.pending] as const] : [])));
      applySavedFonts(saved, pending);
    } catch (caught) {
      error.value = caught instanceof Error ? caught.message : "The font file could not be uploaded.";
    } finally {
      uploading.value = false;
    }
    return;
  }
  row.pending = file;
}

async function uploadPendingFonts(id: string): Promise<void> {
  const queued = fonts.value.filter((font) => font.pending);
  for (const font of queued) {
    const file = font.pending;
    if (!file) {
      continue;
    }
    const saved = await uploadFile<Asset>("/api/admin/assets/" + id + "/fonts/" + font.id + "/file", file);
    const pending = new Map(fonts.value.flatMap((item) => (item.pending && item.id !== font.id ? [[item.id, item.pending] as const] : [])));
    applySavedFonts(saved, pending);
  }
}

function downloadRow(item: { id: string; name: string; href?: string | null; file: FontFile | null }, pending: File | null): DownloadRow {
  return { id: item.id, name: item.name, href: item.href ?? "", file: item.file, pending };
}

function applySavedDownloads(saved: Asset, pending: Map<string, File>): void {
  downloads.value = (saved.downloads ?? []).map((item) => downloadRow(item, pending.get(item.id) ?? null));
  savedDownloadIds.value = new Set((saved.downloads ?? []).map((item) => item.id));
  pack.value = Boolean(saved.pack);
}

function downloadLabelFromFile(fileName: string): string {
  const base = fileName.split(/[/\\]/).pop() ?? fileName;
  const dot = base.lastIndexOf(".");
  const stem = (dot > 0 ? base.slice(0, dot) : base).trim();
  return (stem || "File").slice(0, 80);
}

function chooseSingle(): void {
  if (downloads.value.length > 0) {
    error.value = "Remove the downloadable files before making this a single file.";
    return;
  }
  error.value = "";
  pack.value = false;
}

function queueDownloads(files: File[]): void {
  const accepted = files.filter((file) => file.size > 0);
  if (accepted.length === 0) {
    error.value = files.length ? "The file is empty." : "";
    return;
  }
  error.value = "";
  pack.value = true;
  downloads.value = [
    ...downloads.value,
    ...accepted.map((file) => ({
      id: crypto.randomUUID(),
      name: downloadLabelFromFile(file.name),
      href: "",
      file: null,
      pending: file,
    })),
  ];
}

function pickNewDownloads(): void {
  downloadTargetId.value = "";
  downloadInput.value?.click();
}

function pickDownloadFile(id: string): void {
  downloadTargetId.value = id;
  downloadInput.value?.click();
}

function removeDownload(id: string): void {
  downloads.value = downloads.value.filter((item) => item.id !== id);
}

async function assignDownloadFile(downloadId: string, file: File): Promise<void> {
  const row = downloads.value.find((item) => item.id === downloadId);
  if (!row || file.size === 0) {
    error.value = file.size === 0 ? "The file is empty." : "";
    return;
  }
  error.value = "";
  row.href = "";
  if (assetId && savedDownloadIds.value.has(downloadId)) {
    uploading.value = true;
    try {
      const saved = await uploadFile<Asset>("/api/admin/assets/" + assetId + "/downloads/" + downloadId + "/file", file);
      const pending = new Map(downloads.value.flatMap((item) => (item.pending && item.id !== downloadId ? [[item.id, item.pending] as const] : [])));
      applySavedDownloads(saved, pending);
    } catch (caught) {
      error.value = caught instanceof Error ? caught.message : "The file could not be uploaded.";
    } finally {
      uploading.value = false;
    }
    return;
  }
  row.pending = file;
  if (!row.name.trim()) {
    row.name = downloadLabelFromFile(file.name);
  }
}

async function onDownloadInput(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  const target = downloadTargetId.value;
  input.value = "";
  if (target) {
    const file = files[0];
    if (file) {
      await assignDownloadFile(target, file);
    }
    return;
  }
  queueDownloads(files);
}

function addDownloadLink(): void {
  const href = embedStylesheetHref(downloadLinkDraft.value);
  if (!href) {
    downloadLinkError.value = "Paste an https link or the embed code.";
    return;
  }
  downloadLinkError.value = "";
  pack.value = true;
  downloads.value = [
    ...downloads.value,
    { id: crypto.randomUUID(), name: embedLinkName(href), href, file: null, pending: null },
  ];
  downloadLinkDraft.value = "";
}

async function copyEmbed(id: string, href: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(embedCode(href));
    copiedEmbedId.value = id;
  } catch {
    downloadLinkError.value = "The embed code could not be copied.";
  }
}

function onDownloadDragEnter(event: DragEvent): void {
  if (event.dataTransfer?.types.includes("Files")) {
    droppingDownloads.value = true;
  }
}

function onDownloadDrop(event: DragEvent): void {
  droppingDownloads.value = false;
  queueDownloads(Array.from(event.dataTransfer?.files ?? []));
}

async function uploadPendingDownloads(id: string): Promise<void> {
  const queued = downloads.value.filter((item) => item.pending);
  for (const item of queued) {
    const file = item.pending;
    if (!file) {
      continue;
    }
    const saved = await uploadFile<Asset>("/api/admin/assets/" + id + "/downloads/" + item.id + "/file", file);
    const pending = new Map(downloads.value.flatMap((row) => (row.pending && row.id !== item.id ? [[row.id, row.pending] as const] : [])));
    applySavedDownloads(saved, pending);
  }
}

function payload(asDraft = false) {
  const trimmedName = name.value.trim();
  return {
    name: trimmedName || (asDraft ? "Untitled" : trimmedName),
    creator: creator.value.trim(),
    description: description.value,
    usageInstructions: usageInstructions.value,
    categoryId: categoryId.value || null,
    subBrandId: subBrandId.value || null,
    status: asDraft ? "draft" as const : archived.value ? "archived" as const : published.value ? "published" as const : "draft" as const,
    includeInSimplified: includeInSimplified.value,
    featured: featured.value,
    tags: tags.value.split(",").map((tag) => tag.trim()).filter(Boolean),
    colors: colors.value
      .map((row) => ({ label: row.label.trim(), value: row.value.trim() }))
      .filter((row) => row.label && row.value),
    fonts: fonts.value.map((font) => ({ id: font.id, style: font.style })),
    pack: pack.value,
    downloads: downloads.value.map((item) => ({
      id: item.id,
      name: item.name.trim() || "File",
      href: item.file || item.pending ? "" : item.href,
    })),
    link: link.value,
  };
}

function formSnapshot(): string {
  return JSON.stringify({
    name: name.value,
    creator: creator.value,
    description: description.value,
    usageInstructions: usageInstructions.value,
    categoryId: categoryId.value,
    subBrandId: subBrandId.value,
    published: published.value,
    archived: archived.value,
    featured: featured.value,
    includeInSimplified: includeInSimplified.value,
    tags: tags.value,
    colors: colors.value.map((row) => [row.label, row.value]),
    fonts: fonts.value.map((font) => [font.style, font.pending?.name ?? "", font.file?.originalName ?? ""]),
    pack: pack.value,
    downloads: downloads.value.map((item) => [item.name, item.href, item.pending?.name ?? "", item.file?.originalName ?? ""]),
    selectedFile: selectedFile.value
      ? [selectedFile.value.name, selectedFile.value.size, selectedFile.value.lastModified]
      : null,
    libraryPick: libraryPick.value?.id ?? "",
    link: link.value,
    customStyle: customStyle.value,
    subBrandName: subBrandName.value,
  });
}

function captureBaseline(): void {
  baseline.value = formSnapshot();
}

const dirty = computed(() => formSnapshot() !== baseline.value);

function leave(): void {
  const back = router.options.history.state.back;
  if (typeof back === "string" && back.startsWith("/admin") && !back.startsWith("/admin/login")) {
    void router.push(back);
    return;
  }
  void router.push(openedAsDraft.value ? { name: "drafts" } : { name: "library" });
}

function requestClose(): void {
  if (saving.value) {
    return;
  }
  if (!dirty.value) {
    leave();
    return;
  }
  confirmClose.value = true;
}

function discardAndLeave(): void {
  confirmClose.value = false;
  leave();
}

watch(specKind, (kind) => {
  if (kind === "color") {
    ensureColorRows();
  }
});

async function openPicker(): Promise<void> {
  pickerOpen.value = true;
  libraryQuery.value = "";
  linkDraft.value = link.value;
  linkError.value = "";
  libraryLoading.value = true;
  error.value = "";
  try {
    libraryAssets.value = await api<LibraryAsset[]>("/api/admin/assets");
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The library could not be loaded.";
  } finally {
    libraryLoading.value = false;
  }
}

function closePicker(): void {
  pickerOpen.value = false;
  libraryQuery.value = "";
  linkDraft.value = link.value;
  linkError.value = "";
}

function rememberLink(href: string): void {
  link.value = href;
  if (!name.value.trim()) {
    name.value = embedLinkName(href);
  }
}

function useLink(): void {
  const href = embedStylesheetHref(linkDraft.value);
  if (!href) {
    linkError.value = "Paste an https link or the embed code.";
    return;
  }
  rememberLink(href);
  closePicker();
}

function useAssetLink(): void {
  const href = embedStylesheetHref(assetLinkDraft.value);
  if (!href) {
    assetLinkError.value = "Paste an https link or the embed code.";
    return;
  }
  assetLinkError.value = "";
  rememberLink(href);
  assetLinkDraft.value = "";
}

const previewUrl = ref("");
const previewVideo = ref(false);
const fileStamp = ref(0);

function isImageType(contentType: string, name = ""): boolean {
  return isPreviewImage(contentType, name);
}

function isVideoType(contentType: string, name = ""): boolean {
  return isPreviewVideo(contentType, name);
}

function isImageFile(file: Asset["file"]): boolean {
  return Boolean(file && isImageType(file.contentType, file.originalName));
}

const currentFileSrc = computed(() => {
  const file = currentFile.value;
  if (!assetId || !file) {
    return "";
  }
  return "/api/admin/assets/" + assetId + "/file?inline=1&v=" + encodeURIComponent(file.originalName + ":" + file.sizeBytes + ":" + fileStamp.value);
});

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  if (dot > 0 && dot < fileName.length - 1) {
    return fileName.slice(dot + 1).toUpperCase();
  }
  return "FILE";
}

const previewName = computed(() => selectedFile.value?.name ?? currentFile.value?.originalName ?? "");

const previewKind = computed(() => (previewName.value ? extensionOf(previewName.value) : "FILE"));

watch(selectedFile, (file) => {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value);
    previewUrl.value = "";
  }
  previewVideo.value = false;
  if (file && (isImageType(file.type, file.name) || isVideoType(file.type, file.name))) {
    previewVideo.value = isVideoType(file.type, file.name);
    previewUrl.value = URL.createObjectURL(file);
  }
});

onBeforeUnmount(() => {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value);
  }
});

async function sendFile(id: string, file: File): Promise<void> {
  uploading.value = true;
  try {
    const saved = await uploadFile<Asset>("/api/admin/assets/" + id + "/file", file);
    currentFile.value = saved.file;
    fileStamp.value += 1;
    selectedFile.value = null;
    libraryPick.value = null;
  } finally {
    uploading.value = false;
  }
}

async function copyFromLibrary(id: string, sourceId: string): Promise<void> {
  uploading.value = true;
  try {
    const saved = await api<Asset>("/api/admin/assets/" + id + "/file/from", {
      method: "POST",
      body: JSON.stringify({ sourceId }),
    });
    currentFile.value = saved.file;
    fileStamp.value += 1;
    libraryPick.value = null;
    selectedFile.value = null;
  } finally {
    uploading.value = false;
  }
}

async function onFileSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  input.value = "";
  if (!file) {
    return;
  }
  await acceptFile(file);
}

function dragHasFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  return Boolean(types && Array.from(types).includes("Files"));
}

function onFileDragEnter(event: DragEvent): void {
  if (uploading.value || !dragHasFiles(event)) {
    return;
  }
  droppingFile.value = true;
}

function onFileDragOver(event: DragEvent): void {
  if (!event.dataTransfer) {
    return;
  }
  if (uploading.value || !dragHasFiles(event)) {
    event.dataTransfer.dropEffect = "none";
    return;
  }
  event.dataTransfer.dropEffect = "copy";
  droppingFile.value = true;
}

function onFileDragLeave(event: DragEvent): void {
  const next = event.relatedTarget;
  const current = event.currentTarget;
  if (next instanceof Node && current instanceof Node && current.contains(next)) {
    return;
  }
  droppingFile.value = false;
}

async function onFileDrop(event: DragEvent): Promise<void> {
  droppingFile.value = false;
  const file = event.dataTransfer?.files?.[0] ?? null;
  if (!file || uploading.value) {
    return;
  }
  await acceptFile(file);
}

async function acceptFile(file: File): Promise<void> {
  libraryPick.value = null;
  selectedFile.value = file;
  closePicker();
  if (!assetId) {
    return;
  }
  error.value = "";
  try {
    await sendFile(assetId, file);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The file could not be uploaded.";
  }
}

async function chooseLibraryAsset(asset: LibraryAsset): Promise<void> {
  if (!asset.file) {
    return;
  }
  selectedFile.value = null;
  libraryPick.value = {
    id: asset.id,
    name: asset.name,
    originalName: asset.file.originalName,
    contentType: asset.file.contentType,
    sizeBytes: asset.file.sizeBytes,
  };
  closePicker();
  if (!assetId) {
    return;
  }
  error.value = "";
  try {
    await copyFromLibrary(assetId, asset.id);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The file could not be copied.";
  }
}

async function downloadCurrent(): Promise<void> {
  if (!assetId || !currentFile.value) {
    return;
  }
  const rows = await api<LibraryAsset[]>("/api/admin/assets");
  const others = rows.flatMap((asset) => (asset.file
    ? [{ name: asset.file.originalName, href: "/api/admin/assets/" + asset.id + "/file", sizeBytes: asset.file.sizeBytes }]
    : []));
  openDownload(currentFile.value.originalName, "/api/admin/assets/" + assetId + "/file", others);
}

async function persist(asDraft: boolean): Promise<boolean> {
  if (saving.value) {
    return false;
  }
  error.value = "";
  const body = payload(asDraft);
  if (!body.name) {
    error.value = "Give the asset a name.";
    return false;
  }
  saving.value = true;
  try {
    if (assetId) {
      const saved = await api<Asset>("/api/admin/assets/" + assetId, { method: "PATCH", body: JSON.stringify(body) });
      savedFontIds.value = new Set(saved.fonts.map((font) => font.id));
      savedDownloadIds.value = new Set((saved.downloads ?? []).map((item) => item.id));
      if (selectedFile.value) {
        await sendFile(assetId, selectedFile.value);
      }
      await uploadPendingFonts(assetId);
      await uploadPendingDownloads(assetId);
    } else {
      const created = await api<Asset>("/api/admin/assets", { method: "POST", body: JSON.stringify(body) });
      savedFontIds.value = new Set(created.fonts.map((font) => font.id));
      savedDownloadIds.value = new Set((created.downloads ?? []).map((item) => item.id));
      if (selectedFile.value) {
        await sendFile(created.id, selectedFile.value);
      } else if (libraryPick.value) {
        await copyFromLibrary(created.id, libraryPick.value.id);
      }
      await uploadPendingFonts(created.id);
      await uploadPendingDownloads(created.id);
    }
    confirmClose.value = false;
    await router.push(assetListLocation(body.status, body.categoryId));
    return true;
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "Could not save the asset.";
    return false;
  } finally {
    saving.value = false;
  }
}

function assetListLocation(status: string, folderId: string | null): { name: string; query: { saved: string } } | { path: string; query: { folder: string; saved: string } } {
  if (status === "draft") {
    return { name: "drafts", query: { saved: "draft" } };
  }
  if (folderId) {
    return { path: "/admin", query: { folder: folderId, saved: "asset" } };
  }
  return { name: "library", query: { saved: "asset" } };
}

function saveAsset(): void {
  void persist(false);
}

function saveDraft(): void {
  void persist(true);
}

async function addSubBrand(): Promise<void> {
  const nextName = subBrandName.value.trim();
  if (!nextName) {
    return;
  }
  error.value = "";
  try {
    const created = await api<SubBrand>("/api/admin/sub-brands", {
      method: "POST",
      body: JSON.stringify({ name: nextName }),
    });
    subBrands.value = await api<SubBrand[]>("/api/admin/sub-brands");
    subBrandId.value = created.id;
    subBrandName.value = "";
    addingSubBrand.value = false;
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "Could not add the sub-brand.";
  }
}

onMounted(async () => {
  try {
  await library.load();
  const [brandMembers, brandSubBrands] = await Promise.all([
    api<WorkspaceMember[]>("/api/admin/members").catch(() => [] as WorkspaceMember[]),
    api<SubBrand[]>("/api/admin/sub-brands"),
  ]);
  members.value = brandMembers;
  subBrands.value = brandSubBrands;
  if (!assetId && !creator.value && session.user) {
    creator.value = session.user.id;
  }
  if (!assetId) {
    const folder = typeof route.query.folder === "string" ? route.query.folder : "";
    if (folder && categories.value.some((category) => category.id === folder)) {
      categoryId.value = folder;
    }
    pack.value = route.query.kind === "pack";
    captureBaseline();
    return;
  }
  const asset = await api<Asset>("/api/admin/assets/" + assetId);
  name.value = asset.name;
  creator.value = asset.creator ?? "";
  createdAt.value = asset.createdAt ?? "";
  description.value = asset.description;
  tabName.value = asset.filter?.trim() ?? "";
  usageInstructions.value = asset.usageInstructions;
  categoryId.value = asset.categoryId ?? "";
  subBrandId.value = asset.subBrandId ?? "";
  published.value = asset.status === "published";
  archived.value = asset.status === "archived";
  featured.value = asset.featured;
  includeInSimplified.value = asset.includeInSimplified;
  tags.value = asset.tags.join(", ");
  colors.value = asset.colors ?? [];
  fonts.value = (asset.fonts ?? []).map((font) => ({ ...font, pending: null }));
  savedFontIds.value = new Set(fonts.value.map((font) => font.id));
  pack.value = Boolean(asset.pack);
  downloads.value = (asset.downloads ?? []).map((item) => downloadRow(item, null));
  savedDownloadIds.value = new Set(downloads.value.map((item) => item.id));
  currentFile.value = asset.file;
  link.value = asset.link ?? "";
  paletteLink.value = asset.palette ?? null;
  openedAsDraft.value = asset.status === "draft";
  if (categoryKind(categoryId.value) === "color") {
    ensureColorRows();
  }
  captureBaseline();
  } finally {
    loaded.value = true;
  }
});

async function toggleFavorite(): Promise<void> {
  featured.value = !featured.value;
  if (!assetId) {
    return;
  }
  try {
    await api("/api/admin/assets/" + assetId + "/featured", {
      method: "PATCH",
      body: JSON.stringify({ featured: featured.value }),
    });
  } catch (caught) {
    featured.value = !featured.value;
    error.value = caught instanceof Error ? caught.message : "The favorite could not be saved.";
  }
}

captureBaseline();
</script>

<template>
  <LoadingSpinner
    v-if="!loaded"
    class="min-h-[50vh] justify-center"
    label="Opening this asset"
  />
  <section v-show="loaded">
    <div class="flex items-start justify-between gap-4 px-5 pt-6 sm:px-8">
      <div class="max-w-2xl">
        <div class="flex items-center gap-3">
          <h1 class="text-3xl font-medium tracking-tight">
            {{ assetId ? "Edit asset" : "New asset" }}
          </h1>
          <FavoriteButton
            :active="featured"
            @toggle="toggleFavorite"
          />
        </div>
    <p class="mt-3 text-stone-600">
      {{ pack ? "A pack has a cover and the files people download." : "Give the asset a name, choose where it belongs, and attach its file." }}
    </p>
    <p
      v-if="uploadedCount"
      class="mt-4 flex items-start justify-between gap-3 rounded-xl bg-pea/50 px-4 py-3 text-sm text-squid"
      role="status"
    >
      <span>{{ uploadedMessage }}</span>
      <button
        class="shrink-0 font-medium"
        type="button"
        @click="dismissUploaded"
      >
        Dismiss
      </button>
    </p>
    <AssetDate
      class="mt-2"
      :value="createdAt"
    />
    <p
      v-if="paletteLink?.role === 'member'"
      class="mt-3 text-sm text-stone-600"
    >
      This color belongs to a palette.
      <router-link
        class="font-medium text-stone-900"
        :to="'/admin/palettes/' + paletteLink.groupId"
      >
        Back to the palette
      </router-link>
    </p>
    <p
      v-else-if="paletteLink?.role === 'group'"
      class="mt-3 text-sm text-stone-600"
    >
      <router-link
        class="font-medium text-stone-900"
        :to="'/admin/palettes/' + assetId"
      >
        Edit each color in this palette
      </router-link>
    </p>
      </div>
      <button
        class="grid h-10 w-10 shrink-0 place-items-center rounded-full text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900"
        type="button"
        aria-label="Close"
        @click="requestClose"
      >
        <svg
          class="h-5 w-5"
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M5 5l10 10M15 5 5 15"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          />
        </svg>
      </button>
    </div>
    <div class="max-w-2xl px-5 pb-8 sm:px-8">
    <div
      v-if="!paletteLink"
      class="mt-8"
    >
      <p class="text-sm font-medium">
        Kind
      </p>
      <div class="mt-2 flex flex-wrap gap-2">
        <button
          class="rounded-full px-4 py-2 text-sm"
          :class="pack ? 'border border-stone-300' : 'bg-pea font-bold tracking-tight text-squid'"
          type="button"
          @click="chooseSingle"
        >
          Single file
        </button>
        <button
          class="rounded-full px-4 py-2 text-sm"
          :class="pack ? 'bg-pea font-bold tracking-tight text-squid' : 'border border-stone-300'"
          type="button"
          @click="pack = true"
        >
          Pack
        </button>
      </div>
      <p class="mt-2 text-sm text-stone-500">
        {{ pack ? "People see the cover. Downloading the pack gives them a zip of the files below, and each file can also be downloaded on its own." : downloads.length ? "Remove the downloadable files before this can be a single file again." : "People download this one file." }}
      </p>
    </div>
    <div
      class="mt-8 rounded-2xl border bg-white p-5"
      :class="droppingFile ? 'border-dashed border-pea bg-pea/15' : 'border-zinc-200'"
      @dragenter.prevent="onFileDragEnter"
      @dragover.prevent="onFileDragOver"
      @dragleave="onFileDragLeave"
      @drop.prevent="onFileDrop"
    >
      <h2 class="text-lg font-semibold">
        {{ motherShape ? "Cover" : "File" }}
      </h2>
      <p
        v-if="motherShape"
        class="mt-1 text-sm text-zinc-500"
      >
        This is the image on the card. Changing it does not change the files people download.
      </p>
      <p
        v-if="currentFile"
        class="mt-2 text-sm text-zinc-600"
      >
        Saved file: {{ currentFile.originalName }}
      </p>
      <p
        v-else
        class="mt-2 text-sm text-zinc-600"
      >
        No file saved on this asset yet.
      </p>
      <div
        v-if="previewUrl || libraryPick || (assetId && currentFile)"
        class="relative mt-4 overflow-hidden rounded-xl bg-zinc-100"
        :class="(currentFile && isPdfFile(currentFile.contentType, currentFile.originalName)) || previewVideo || (currentFile && isVideoType(currentFile.contentType, currentFile.originalName)) || (libraryPick && isVideoType(libraryPick.contentType, libraryPick.originalName)) ? 'h-96' : 'flex h-40 items-center justify-center'"
      >
        <video
          v-if="previewUrl && previewVideo"
          class="h-full w-full object-contain"
          :src="previewUrl"
          :aria-label="previewName"
          controls
          playsinline
          muted
        />
        <img
          v-else-if="previewUrl"
          class="max-h-36 max-w-full object-contain"
          :src="previewUrl"
          :alt="previewName"
        >
        <PdfPreview
          v-else-if="assetId && currentFile && isPdfFile(currentFile.contentType, currentFile.originalName)"
          :src="currentFileSrc"
        />
        <video
          v-else-if="libraryPick && isVideoType(libraryPick.contentType, libraryPick.originalName)"
          class="h-full w-full object-contain"
          :src="'/api/admin/assets/' + libraryPick.id + '/file?inline=1'"
          :aria-label="libraryPick.name"
          controls
          playsinline
          muted
        />
        <img
          v-else-if="libraryPick && isImageType(libraryPick.contentType, libraryPick.originalName)"
          class="max-h-36 max-w-full object-contain"
          :src="'/api/admin/assets/' + libraryPick.id + '/file?inline=1'"
          :alt="libraryPick.name"
        >
        <video
          v-else-if="assetId && currentFile && isVideoType(currentFile.contentType, currentFile.originalName)"
          class="h-full w-full object-contain"
          :src="currentFileSrc"
          :aria-label="currentFile.originalName"
          controls
          playsinline
          muted
        />
        <img
          v-else-if="assetId && currentFile && isImageFile(currentFile)"
          class="max-h-36 max-w-full object-contain"
          :src="currentFileSrc"
          :alt="currentFile.originalName"
        >
        <FileKindMark
          v-else
          :kind="previewKind"
        />
      </div>
      <div class="mt-4 flex flex-wrap gap-3">
        <button
          v-if="assetId && currentFile && !motherShape"
          class="btn-download"
          type="button"
          @click="downloadCurrent"
        >
          Download this file
        </button>
        <button
          class="inline-flex items-center gap-2 rounded-full bg-pea px-4 py-2.5 text-sm font-bold tracking-tight text-squid disabled:opacity-60"
          :disabled="uploading"
          type="button"
          @click="openPicker"
        >
          <svg class="h-4 w-4" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M7.25 3.5h1.5V7.25H12.5v1.5H8.75V12.5h-1.5V8.75H3.5v-1.5h3.75V3.5Z" fill="currentColor" />
          </svg>
          {{ motherShape ? (currentFile || selectedFile || libraryPick ? "Change cover" : "Add a cover") : (currentFile || selectedFile || libraryPick ? "Replace this file" : "Add a file") }}
        </button>
      </div>
      <p
        v-if="link"
        class="mt-3 flex flex-wrap items-center gap-2 text-sm"
      >
        <a
          class="min-w-0 truncate text-mint underline"
          :href="link"
          target="_blank"
          rel="noopener noreferrer"
        >{{ link }}</a>
        <button
          class="rounded-md px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100"
          type="button"
          @click="link = ''"
        >
          Remove link
        </button>
      </p>
      <form
        v-if="!pack"
        class="mt-4 flex flex-wrap items-end gap-2"
        @submit.prevent="useAssetLink"
      >
        <label class="min-w-0 flex-1 text-sm">
          <span class="mb-1 block font-medium">Or add a link</span>
          <textarea
            v-model="assetLinkDraft"
            class="h-20 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
            placeholder='<link rel="stylesheet" href="https://use.typekit.net/xxxx.css">'
            aria-label="Asset embed link"
          />
        </label>
        <button
          class="rounded-full border border-zinc-300 px-4 py-2 text-sm"
          type="submit"
        >
          Add link
        </button>
      </form>
      <p
        v-if="!pack && assetLinkError"
        class="mt-2 text-sm text-red-700"
        role="alert"
      >
        {{ assetLinkError }}
      </p>
      <p class="mt-3 text-sm text-zinc-500">
        {{ droppingFile ? (motherShape ? "Release to use this image as the cover." : "Release to add this file.") : motherShape ? "Drop an image here to change the cover. You can also upload one, add a link, or choose a file already in the library." : "Drop a file here to add it, or paste a web font embed below. Add a file also lets you upload or choose a file already in the library." }}
      </p>
      <p
        v-if="selectedFile && !assetId"
        class="mt-2 text-sm text-zinc-700"
      >
        Ready to save: {{ selectedFile.name }}
      </p>
      <p
        v-else-if="libraryPick && !assetId"
        class="mt-2 text-sm text-zinc-700"
      >
        Ready to save: {{ libraryPick.name }}
      </p>
      <p
        v-if="uploading"
        class="mt-2 text-sm text-zinc-500"
      >
        Saving the file…
      </p>
    </div>
    <Teleport to="body">
      <div
        v-if="pickerOpen"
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
                Upload a new file, add a link, or choose a logo that is already in the library.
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
            <label class="inline-flex cursor-pointer rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid">
              Upload a new file
              <input
                id="asset-file"
                class="sr-only"
                type="file"
                :disabled="uploading"
                @change="onFileSelected"
              >
            </label>
            <form
              class="mt-4 flex flex-wrap items-end gap-2"
              @submit.prevent="useLink"
            >
              <label class="min-w-56 flex-1 text-sm">
                <span class="mb-1 block font-medium">Or add a link</span>
                <textarea
                  v-model="linkDraft"
                  class="h-20 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
                  placeholder='<link rel="stylesheet" href="https://use.typekit.net/xxxx.css">'
                  aria-label="Link"
                />
              </label>
              <button
                class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
                type="submit"
              >
                Use this link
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
                  @click="chooseLibraryAsset(asset)"
                >
                  <span class="relative flex h-24 items-center justify-center overflow-hidden rounded-lg bg-zinc-100">
                    <img
                      v-if="asset.file && isImageType(asset.file.contentType, asset.file.originalName)"
                      class="max-h-20 max-w-full object-contain"
                      :src="'/api/admin/assets/' + asset.id + '/file?inline=1'"
                      :alt="asset.name"
                    >
                    <FileKindMark
                      v-else
                      :kind="extensionOf(asset.file?.originalName || asset.name)"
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
    <fieldset
      v-if="pack || downloads.length"
      class="mt-4 rounded-2xl border bg-white p-5"
      :class="droppingDownloads ? 'border-dashed border-pea bg-pea/15' : 'border-stone-200'"
      @dragenter.prevent="onDownloadDragEnter"
      @dragover.prevent="onDownloadDragEnter"
      @dragleave.prevent="droppingDownloads = false"
      @drop.prevent="onDownloadDrop"
    >
      <legend class="px-1 text-sm font-medium">
        Downloadable files
      </legend>
      <p class="mt-1 text-sm text-stone-500">
        {{ droppingDownloads ? "Release to add these files." : "Add the files that belong to this pack, or paste a web font embed. Save the asset to keep new ones. Removing a file takes it out of the zip." }}
      </p>
      <ul
        v-if="downloads.length"
        class="mt-4 space-y-2"
      >
        <li
          v-for="item in downloads"
          :key="item.id"
          class="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 px-3 py-2"
        >
          <input
            v-model="item.name"
            class="w-40 rounded-lg border border-stone-300 px-2 py-1 text-sm"
            maxlength="80"
            aria-label="Download name"
          >
          <span class="min-w-0 flex-1 truncate text-sm text-stone-500">
            {{ item.pending?.name || item.file?.originalName || item.href || "No file yet" }}
          </span>
          <a
            v-if="assetId && item.file"
            class="btn-download"
            :href="'/api/admin/assets/' + assetId + '/downloads/' + item.id + '/file'"
          >
            Download
          </a>
          <a
            v-if="item.href && !item.file && !item.pending"
            class="text-sm font-medium"
            :href="item.href"
            target="_blank"
            rel="noopener noreferrer"
          >
            Open
          </a>
          <button
            v-if="item.href && !item.file && !item.pending"
            class="text-sm font-medium"
            type="button"
            @click="copyEmbed(item.id, item.href)"
          >
            {{ copiedEmbedId === item.id ? "Copied" : "Copy code" }}
          </button>
          <button
            v-if="!item.href || item.file || item.pending"
            class="text-sm font-medium"
            type="button"
            @click="pickDownloadFile(item.id)"
          >
            {{ item.file || item.pending ? "Replace" : "Upload" }}
          </button>
          <button
            class="text-sm text-stone-500"
            type="button"
            @click="removeDownload(item.id)"
          >
            Remove
          </button>
        </li>
      </ul>
      <button
        class="mt-4 rounded-full border border-stone-300 px-4 py-2 text-sm"
        type="button"
        @click="pickNewDownloads"
      >
        Add files
      </button>
      <form
        class="mt-4 flex flex-wrap items-end gap-2"
        @submit.prevent="addDownloadLink"
      >
        <label class="min-w-0 flex-1 text-sm">
          <span class="mb-1 block font-medium">Or add a link</span>
          <textarea
            v-model="downloadLinkDraft"
            class="h-20 w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-xs"
            placeholder='<link rel="stylesheet" href="https://use.typekit.net/xxxx.css">'
            aria-label="Embed link"
          />
        </label>
        <button
          class="rounded-full border border-stone-300 px-4 py-2 text-sm"
          type="submit"
        >
          Add link
        </button>
      </form>
      <p
        v-if="downloadLinkError"
        class="mt-2 text-sm text-red-700"
        role="alert"
      >
        {{ downloadLinkError }}
      </p>
      <input
        ref="downloadInput"
        class="sr-only"
        type="file"
        multiple
        aria-label="Add downloadable files"
        @change="onDownloadInput"
      >
    </fieldset>
    <form
      class="mt-8 space-y-4"
      @submit.prevent="saveAsset"
    >
      <label
        class="block text-sm font-medium"
        for="asset-name"
      >
        Name
        <input
          id="asset-name"
          v-model="name"
          class="mt-2 w-full rounded-xl border border-stone-300 px-3 py-2 font-normal"
          required
        >
      </label>
      <p
        v-if="tabName"
        class="text-sm font-medium"
      >
        Tab
        <span class="mt-2 block rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 font-normal">{{ tabName }}</span>
      </p>
      <div class="block text-sm font-medium">
        Creator
        <PeoplePicker
          v-model="creator"
          :members="members"
          :current-user-id="session.user?.id ?? ''"
        />
      </div>
      <div class="block text-sm font-medium">
        Description
        <RichTextEditor
          v-model="description"
          class="mt-2"
          :rows="3"
        />
      </div>
      <div class="block text-sm font-medium">
        Usage instructions
        <RichTextEditor
          v-model="usageInstructions"
          class="mt-2"
          :rows="3"
        />
      </div>
      <label
        class="block text-sm font-medium"
        for="asset-category"
      >
        Category
        <select
          id="asset-category"
          v-model="categoryId"
          class="mt-2 w-full rounded-xl border border-stone-300 px-3 py-2 font-normal"
        >
          <option value="">
            Unclassified
          </option>
          <option
            v-for="category in orderedCategories"
            :key="category.id"
            :value="category.id"
          >
            {{ category.parentId ? "– " + category.name : category.name }}
          </option>
        </select>
      </label>
      <fieldset
        v-if="showColors"
        class="rounded-2xl border border-stone-200 p-4"
      >
        <legend class="px-1 text-sm font-medium">
          Color values
        </legend>
        <p class="mt-1 text-sm text-stone-500">
          Each code is copied on its own from the library, ready to paste into design software.
        </p>
        <div
          class="mt-3 flex h-24 items-end justify-between gap-3 rounded-xl border border-stone-300 px-4 py-3"
          :class="colorPreview ? '' : 'bg-stone-50 text-stone-500'"
          :style="colorPreview ? { backgroundColor: colorPreview.hex, color: previewInk(colorPreview.hex) } : undefined"
          role="img"
          :aria-label="colorPreview ? 'Color preview ' + colorPreview.hex : 'No color preview yet'"
        >
          <p class="min-w-0 text-sm">
            <span class="font-mono">{{ colorPreview ? colorPreview.hex : "No preview yet" }}</span>
            <span
              v-if="colorPreview && colorPreview.source !== 'HEX'"
              class="mt-1 block font-sans text-xs opacity-80"
            >
              {{ colorPreview.source === "CMYK" ? "Approximate screen color from CMYK" : "Shown from the RGB value" }}
            </span>
          </p>
          <label class="shrink-0 rounded-lg bg-white/90 p-1 text-stone-900">
            <span class="sr-only">Pick a color and write it into HEX</span>
            <input
              class="block h-8 w-10 cursor-pointer border-0 bg-transparent"
              type="color"
              :value="(colorPreview?.hex ?? '#000000').toLowerCase()"
              @input="onPickColor"
            >
          </label>
        </div>
        <div
          v-for="(row, index) in colors"
          :key="row.label + '-' + index"
          class="mt-3 grid grid-cols-[7rem_1fr_auto] items-center gap-2"
        >
          <input
            v-model="row.label"
            class="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            :aria-label="'Color label ' + (index + 1)"
            maxlength="40"
          >
          <input
            v-model="row.value"
            class="rounded-xl border border-stone-300 px-3 py-2 font-mono text-sm"
            :aria-label="(row.label || 'Color') + ' value'"
            :placeholder="colorPlaceholder(row.label)"
            maxlength="80"
          >
          <button
            class="rounded-lg px-2 py-2 text-sm text-stone-500"
            type="button"
            :aria-label="'Remove ' + (row.label || 'color value')"
            @click="colors.splice(index, 1)"
          >
            Remove
          </button>
        </div>
        <button
          class="mt-3 rounded-full border border-stone-300 px-4 py-2 text-sm"
          type="button"
          @click="colors.push({ label: '', value: '' })"
        >
          Add another value
        </button>
      </fieldset>
      <fieldset
        v-if="showFonts"
        class="rounded-2xl border border-stone-200 p-4"
      >
        <legend class="px-1 text-sm font-medium">
          Type styles
        </legend>
        <p class="mt-1 text-sm text-stone-500">
          These styles are files people download. The cover above is only the picture on the card. Downloading the asset gives them a zip of every font file, and each style can also be downloaded on its own.
        </p>
        <div class="mt-3 flex flex-wrap gap-2">
          <button
            v-for="style in FONT_STYLES"
            :key="style"
            class="rounded-full border px-3 py-1.5 text-sm"
            :class="styleSelected(style) ? 'border-pea bg-pea text-squid' : 'border-stone-300'"
            type="button"
            @click="toggleStyle(style)"
          >
            {{ style }}
          </button>
        </div>
        <div class="mt-3 flex gap-2">
          <input
            v-model="customStyle"
            class="min-w-0 flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm"
            placeholder="Another style"
            aria-label="Another style"
            maxlength="40"
            @keydown.enter.prevent="addCustomStyle"
          >
          <button
            class="rounded-full border border-stone-300 px-4 py-2 text-sm"
            type="button"
            @click="addCustomStyle"
          >
            Add
          </button>
        </div>
        <ul
          v-if="fonts.length"
          class="mt-4 space-y-2"
        >
          <li
            v-for="font in fonts"
            :key="font.id"
            class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 px-3 py-2"
          >
            <span class="text-sm font-medium">{{ font.style }}</span>
            <span class="min-w-0 flex-1 truncate text-sm text-stone-500">
              {{ font.pending?.name || font.file?.originalName || "No font file yet" }}
            </span>
            <a
              v-if="assetId && font.file"
              class="btn-download"
              :href="'/api/admin/assets/' + assetId + '/fonts/' + font.id + '/file'"
            >
              Download
            </a>
            <button
              class="text-sm font-medium"
              type="button"
              @click="pickFontFile(font.id)"
            >
              {{ font.file || font.pending ? "Replace font" : "Upload font" }}
            </button>
            <button
              class="text-sm text-stone-500"
              type="button"
              @click="removeFont(font.id)"
            >
              Remove
            </button>
          </li>
        </ul>
        <input
          ref="fontInput"
          class="sr-only"
          type="file"
          accept=".ttf,.otf,font/ttf,font/otf"
          aria-label="Upload a font file"
          @change="onFontFile"
        >
      </fieldset>
      <label
        class="block text-sm font-medium"
        for="asset-sub-brand"
      >
        Sub-brand
        <select
          id="asset-sub-brand"
          v-model="subBrandId"
          class="mt-2 w-full rounded-xl border border-stone-300 px-3 py-2 font-normal"
        >
          <option value="">
            None
          </option>
          <option
            v-for="subBrand in subBrands"
            :key="subBrand.id"
            :value="subBrand.id"
          >
            {{ subBrand.name }}
          </option>
        </select>
      </label>
      <div class="flex gap-2">
        <button
          v-if="!addingSubBrand"
          class="rounded-full border border-stone-300 px-4 py-2 text-sm"
          type="button"
          @click="addingSubBrand = true"
        >
          Add
        </button>
        <template v-else>
          <input
            v-model="subBrandName"
            aria-label="New sub-brand name"
            class="flex-1 rounded-xl border border-stone-300 px-3 py-2"
            placeholder="Sub-brand name"
            @keydown.enter.prevent="addSubBrand"
          >
          <button
            class="rounded-full border border-stone-300 px-4 py-2 text-sm"
            type="button"
            @click="addSubBrand"
          >
            Add
          </button>
        </template>
      </div>
      <label
        class="block text-sm font-medium"
        for="asset-status"
      >
        Status
        <select
          id="asset-status"
          v-model="status"
          class="mt-2 w-full rounded-xl border border-stone-300 px-3 py-2 font-normal"
        >
          <option value="draft">
            Draft
          </option>
          <option value="published">
            Published
          </option>
          <option value="archived">
            Archived
          </option>
        </select>
      </label>
      <label
        class="flex items-center gap-3 text-sm font-medium"
        for="asset-simplified"
      >
        <input
          id="asset-simplified"
          v-model="includeInSimplified"
          type="checkbox"
        >
        Include in Simplified Version
      </label>
      <label
        class="block text-sm font-medium"
        for="asset-tags"
      >
        Tags
        <input
          id="asset-tags"
          v-model="tags"
          class="mt-2 w-full rounded-xl border border-stone-300 px-3 py-2 font-normal"
          placeholder="sample, logo"
        >
      </label>
      <p
        v-if="error"
        class="text-sm text-red-700"
        role="alert"
      >
        {{ error }}
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <button
          class="rounded-full bg-pea px-5 py-2.5 text-sm font-bold tracking-tight text-squid disabled:opacity-60"
          type="submit"
          :disabled="saving"
        >
          Save asset
        </button>
        <button
          class="rounded-full border border-stone-300 bg-white px-5 py-2.5 text-sm font-medium text-stone-900 disabled:opacity-60"
          type="button"
          :disabled="saving"
          @click="saveDraft"
        >
          Save draft
        </button>
        <button
          class="rounded-full px-5 py-2.5 text-sm font-medium text-stone-600 hover:text-stone-900"
          type="button"
          @click="requestClose"
        >
          Cancel
        </button>
      </div>
    </form>
    <NoteThread
      v-if="assetId"
      class="mt-10 border-t border-zinc-200 pt-6"
      target-type="asset"
      :target-id="assetId"
      :category-id="categoryId"
      :highlight-id="typeof route.query.note === 'string' ? route.query.note : ''"
    />
    </div>
    <Teleport to="body">
      <div
        v-if="confirmClose"
        class="fixed inset-0 z-[60] flex items-end justify-center bg-squid/40 p-4 sm:items-center"
        @click.self="confirmClose = false"
      >
        <div
          class="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="close-asset-title"
        >
          <h2
            id="close-asset-title"
            class="text-lg font-semibold"
          >
            Unsaved changes
          </h2>
          <p class="mt-2 text-sm text-zinc-600">
            Discard these changes, or save them as a draft?
          </p>
          <p
            v-if="error"
            class="mt-3 text-sm text-red-700"
            role="alert"
          >
            {{ error }}
          </p>
          <div class="mt-5 flex flex-wrap justify-end gap-2">
            <button
              class="rounded-full px-4 py-2 text-sm font-medium text-stone-600 hover:text-stone-900"
              type="button"
              @click="confirmClose = false"
            >
              Keep editing
            </button>
            <button
              class="rounded-full border border-stone-300 px-4 py-2 text-sm font-medium"
              type="button"
              @click="discardAndLeave"
            >
              Discard
            </button>
            <button
              class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-60"
              type="button"
              :disabled="saving"
              @click="saveDraft"
            >
              Save as draft
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </section>
</template>
