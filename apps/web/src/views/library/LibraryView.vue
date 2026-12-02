<script setup lang="ts">
import { embedCode, filesForBlock, imagesForBlock, layoutBlocks, sectionParentId, sectionRows } from "@tfhub/shared";
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api";
import { blockColumnClass } from "../../block-columns";
import { canOpenBrandHub } from "../../hub-access";
import ColorBreakdown, { type BreakdownColor } from "../../components/ColorBreakdown.vue";
import ColorCombinationCard from "../../components/ColorCombinationCard.vue";
import FileLayoutToggle from "../../components/FileLayoutToggle.vue";
import ImageLightbox from "../../components/ImageLightbox.vue";
import PictureTile from "../../components/PictureTile.vue";
import PreviewImage from "../../components/PreviewImage.vue";
import PdfPreview from "../../components/PdfPreview.vue";
import LoadingSpinner from "../../components/LoadingSpinner.vue";
import RichText from "../../components/RichText.vue";
import { beginDownload, fileExtension, isPdfFile, openDownload, type DownloadFile } from "../../download";
import { archivePath, downloadExtensionLabel, packedFilePath, packedFiles, packedLinks, zipFileName, type PackedFile } from "../../pack";
import { filesForTab, tabsForFiles, type FileGroup } from "../../file-groups";
import { inlineFileSrc, isPreviewImage, isPreviewVideo } from "../../file-url";
import { presentAssetTypes } from "../../file-kind-tone";
import { useFileLayout } from "../../file-layout";
import type { PublicAsset, PublicCatalog } from "./LibraryLayout.vue";
import AssetDate from "../../components/AssetDate.vue";
import FileGroupTabs from "../../components/FileGroupTabs.vue";
import FileKindMark from "../../components/FileKindMark.vue";
import SwatchStrip from "../../components/SwatchStrip.vue";
import PublicAssetCard from "./PublicAssetCard.vue";

type PageFile = {
  id: string;
  assetId?: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  colors: { label: string; value: string }[];
  styles: string[];
  groupId?: string;
  blockId?: string;
};
type PageImage = { id: string; originalName: string; contentType: string; blockId?: string; displaySize?: string };
type Combination = { id: string; label: string; note: string; colorIds: string[] };
type PageSection = {
  id: string;
  title: string;
  kind: "files" | "text" | "combinations";
  body: string;
  images: PageImage[];
  files: PageFile[];
  combinations: Combination[];
  groups?: FileGroup[];
  parentId?: string;
};
type PageDocument = { intro: string; sections: PageSection[] };
type ColorSpec = { label: string; value: string };
type Preview = {
  title: string;
  contentType: string;
  src: string;
  name: string;
  href: string;
  colors?: { name: string; hex: string; specs?: ColorSpec[] }[];
  specs?: ColorSpec[];
  breakdown?: BreakdownColor[];
  swatch?: string;
  createdAt?: string;
  parts?: { label: string; href: string; name: string; external?: boolean }[];
  zip?: boolean;
  embed?: string;
};

const catalog = inject<PublicCatalog>("publicCatalog");
const hubOpen = inject<Ref<boolean>>("hubOpen", ref(false));
const route = useRoute();
const router = useRouter();
const layout = useFileLayout();
const page = ref<PageDocument | null>(null);
const pageError = ref("");
const pageLoading = ref(false);
const preview = ref<Preview | null>(null);
type PreviewNav = { kind: "page"; id: string } | { kind: "asset"; id: string };
const previewNav = ref<PreviewNav | null>(null);
const gallery = ref<{ images: PageImage[]; index: number } | null>(null);
const copiedKey = ref("");
const fileTab = ref<Record<string, string>>({});
const pageChrome = ref<HTMLElement | null>(null);
const chromeSentinel = ref<HTMLElement | null>(null);
const chromeTop = ref(0);
const chromeHeight = ref(0);
const chromePinned = ref(false);
const scrollOffset = computed(() => (chromeTop.value + chromeHeight.value + 12) + "px");
let chromeObserver: ResizeObserver | null = null;

const folderId = computed(() => (typeof route.params.folderId === "string" ? route.params.folderId : ""));
const simplifiedView = computed(() => route.name === "share-simplified");
const shareInfo = computed(() => (route.name === "share-simplified" ? catalog?.share ?? null : null));
const shareToken = computed(() => (typeof route.params.token === "string" ? route.params.token : ""));
const shareUntil = computed(() => formatShareDay(shareInfo.value?.expiresOn ?? ""));

async function openExtended(): Promise<void> {
  const open = hubOpen.value || await canOpenBrandHub();
  await router.push(open ? "/library" : "/share/" + shareToken.value + "/request");
}

const libraryHome = computed(() => route.name === "public-library");
const allAssetsView = computed(() => route.name === "public-assets");
const sectionId = computed(() => (typeof route.query.section === "string" ? route.query.section : ""));
const categories = computed(() => catalog?.categories ?? []);
const assets = computed(() => catalog?.assets ?? []);
const search = ref("");
const assetType = ref("all");
const tagFilter = ref("all");
const categoryFilter = ref("all");
const sort = ref("folder");
const closedGroups = ref<string[]>([]);

const folder = computed(() => categories.value.find((category) => category.id === folderId.value) ?? null);

const listed = computed(() =>
  assets.value.filter((asset) => !asset.tags.includes("download")),
);

const covers = computed(() =>
  categories.value
    .filter((category) => category.parentId === null)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name))
    .map((category) => coverFor(category)),
);

const orderedFolders = computed(() => {
  const ordered: PublicCatalog["categories"] = [];
  const visit = (parentId: string | null): void => {
    const children = categories.value
      .filter((category) => category.parentId === parentId)
      .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
    for (const child of children) {
      ordered.push(child);
      visit(child.id);
    }
  };
  visit(null);
  return ordered;
});

const folderSections = computed(() =>
  catalog?.outlines.find((outline) => outline.categoryId === folderId.value)?.sections ?? [],
);

const topFolderSections = computed(() =>
  folderSections.value.filter((section) => sectionParentId(folderSections.value, section.id) === ""),
);

const arrangedPageSections = computed(() => sectionRows(page.value?.sections ?? []).map((row) => row.section));

function isPageSubtitle(section: { id: string }): boolean {
  return sectionParentId(page.value?.sections ?? [], section.id) !== "";
}

const scopeAssets = computed(() => {
  if (simplifiedView.value) {
    return listed.value.filter((asset) => asset.includeInSimplified);
  }
  if (folderId.value) {
    return listed.value.filter((asset) => insideFolder(asset.categoryId, folderId.value));
  }
  if (categoryFilter.value !== "all") {
    return listed.value.filter((asset) => insideFolder(asset.categoryId, categoryFilter.value));
  }
  return listed.value;
});

const categoryChoices = computed(() =>
  orderedFolders.value.filter((category) => listed.value.some((asset) => insideFolder(asset.categoryId, category.id))),
);

const types = computed(() => presentAssetTypes(scopeAssets.value.map((asset) => assetKind(asset))));

const tags = computed(() => {
  const found = new Set<string>();
  for (const asset of scopeAssets.value) {
    for (const item of asset.tags) {
      if (item !== "download") {
        found.add(item);
      }
    }
  }
  return [...found].sort();
});

const hasActiveFilters = computed(() =>
  search.value.trim() !== "" || assetType.value !== "all" || tagFilter.value !== "all" || categoryFilter.value !== "all",
);

const shownAssets = computed(() => {
  const needle = search.value.trim().toLowerCase();
  return scopeAssets.value.filter((asset) => {
    if (assetType.value !== "all" && assetKind(asset) !== assetType.value) {
      return false;
    }
    if (tagFilter.value !== "all" && !asset.tags.includes(tagFilter.value)) {
      return false;
    }
    if (!needle) {
      return true;
    }
    const haystack = [
      asset.name,
      asset.description,
      asset.file?.originalName ?? "",
      asset.link ?? "",
      asset.combination?.label ?? "",
      categoryName(asset.categoryId),
      ...asset.tags,
    ].join(" ").toLowerCase();
    return haystack.includes(needle);
  }).sort((left, right) => compareAssets(left, right));
});

const assetGroups = computed(() => groupAssets(shownAssets.value));

watch([folderId, simplifiedView, allAssetsView, () => catalog?.ready], () => {
  closePreview();
  gallery.value = null;
  search.value = "";
  assetType.value = "all";
  tagFilter.value = "all";
  categoryFilter.value = "all";
  closedGroups.value = [];
  void loadPage();
}, { immediate: true });

const foundAssetId = computed(() => (route.hash.startsWith("#asset-") ? route.hash.slice("#asset-".length) : ""));

watch([page, sectionId], async ([loaded, section]) => {
  if (!loaded || !section) {
    return;
  }
  await nextTick();
  measureChrome();
  await nextTick();
  window.document.getElementById("section-" + section)?.scrollIntoView({ behavior: "smooth", block: "start" });
});

watch([foundAssetId, shownAssets, page], async ([id]) => {
  if (!id) {
    return;
  }
  await nextTick();
  const scroll = (): void => {
    window.document.getElementById("asset-" + id)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  scroll();
  window.setTimeout(scroll, 400);
});

onMounted(() => {
  window.addEventListener("keydown", onPreviewKey);
  window.addEventListener("scroll", updatePin, { passive: true });
  void nextTick(bindChrome);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onPreviewKey);
  window.removeEventListener("scroll", updatePin);
  chromeObserver?.disconnect();
});

watch([folderId, simplifiedView, allAssetsView, () => folderSections.value.length], () => {
  void nextTick(bindChrome);
});

watch(types, (kinds) => {
  if (assetType.value !== "all" && !kinds.includes(assetType.value)) {
    assetType.value = "all";
  }
});

watch(tags, (items) => {
  if (tagFilter.value !== "all" && !items.includes(tagFilter.value)) {
    tagFilter.value = "all";
  }
});

let pageTicket = 0;

async function loadPage(): Promise<void> {
  const ticket = ++pageTicket;
  page.value = null;
  pageError.value = "";
  if (!folderId.value || !folder.value) {
    pageLoading.value = false;
    return;
  }
  const categoryId = folderId.value;
  pageLoading.value = true;
  try {
    const loaded = await api<{ document: PageDocument | null }>("/api/library/categories/" + categoryId + "/page");
    if (ticket !== pageTicket) {
      return;
    }
    page.value = loaded.document;
  } catch (caught) {
    if (ticket !== pageTicket) {
      return;
    }
    pageError.value = caught instanceof Error ? caught.message : "This page could not be opened.";
  } finally {
    if (ticket === pageTicket) {
      pageLoading.value = false;
    }
  }
}

function closePreview(): void {
  preview.value = null;
  previewNav.value = null;
}

function onPreviewKey(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    if (gallery.value) {
      gallery.value = null;
      return;
    }
    closePreview();
    return;
  }
  if (gallery.value || !preview.value) {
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

function insideFolder(categoryId: string | null, folder: string): boolean {
  let current = categoryId;
  while (current) {
    if (current === folder) {
      return true;
    }
    current = categories.value.find((category) => category.id === current)?.parentId ?? null;
  }
  return false;
}

function fileKind(name: string): string {
  const raw = name.includes(".") ? (name.split(".").pop() ?? "FILE").toUpperCase() : "FILE";
  return raw === "JPEG" ? "JPG" : raw.slice(0, 8);
}

function isImage(contentType: string, name = ""): boolean {
  return isPreviewImage(contentType, name);
}

function isVideo(contentType: string, name = ""): boolean {
  return isPreviewVideo(contentType, name);
}

function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return bytes + " B";
  }
  if (bytes < 1024 * 1024) {
    return (bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0) + " KB";
  }
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function assetHref(asset: PublicAsset): string {
  return "/api/library/assets/" + asset.id + "/file";
}

function pageFileHref(file: PageFile): string {
  if (file.assetId) {
    return "/api/library/assets/" + file.assetId + "/file";
  }
  return "/api/library/categories/" + folderId.value + "/page/files/" + file.id;
}

function pageFileType(file: PageFile): string {
  return pageAsset(file)?.file?.contentType || file.contentType;
}

function pagePreviewSrc(file: PageFile): string {
  return inlineFileSrc(pageFileHref(file), pageAsset(file)?.file ?? file);
}

function pageShownFile(file: PageFile): { originalName: string; sizeBytes: number } {
  return pageAsset(file)?.file ?? file;
}

function downloads(): DownloadFile[] {
  const fromAssets = assets.value.flatMap((asset) => (asset.file
    ? [{ name: asset.file.originalName, href: assetHref(asset), sizeBytes: asset.file.sizeBytes }]
    : []));
  const fromPage = (page.value?.sections ?? []).flatMap((section) => section.files.flatMap((file) => (
    pageCombination(file) || file.contentType === "combination"
      ? []
      : [{
          name: file.originalName,
          href: pageFileHref(file),
          sizeBytes: file.sizeBytes,
        }]
  )));
  return [...fromAssets, ...fromPage];
}

function openExternal(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer");
}

function swatchesOf(asset: PublicAsset): string[] {
  return asset.combination ? resolvedColors(asset.combination).map((color) => color.hex) : [];
}

function primaryEmbed(asset: PublicAsset | null | undefined): string {
  if (!asset) {
    return "";
  }
  if (asset.link) {
    return asset.link;
  }
  const links = packedLinks(asset);
  return links.length > 0 && packedFiles(asset).length === 0 ? links[0]?.href ?? "" : "";
}

function embedSnippetFor(asset: PublicAsset | null | undefined): string {
  const href = primaryEmbed(asset);
  return href ? embedCode(href) : "";
}

function openAsset(asset: PublicAsset): void {
  const nav: PreviewNav = { kind: "asset", id: asset.id };
  const snippet = embedSnippetFor(asset);
  if (asset.palette?.role === "group") {
    const breakdown = paletteBreakdown(asset);
    if (breakdown.length > 0 || !asset.file) {
      previewNav.value = nav;
      preview.value = palettePreview(asset, breakdown);
      return;
    }
  }
  if (snippet && !asset.file && packedFiles(asset).length === 0) {
    previewNav.value = nav;
    preview.value = {
      title: asset.name,
      contentType: "text/css",
      src: "",
      name: asset.name,
      href: "",
      embed: snippet,
      specs: colorSpecs(asset.colors),
      createdAt: asset.createdAt,
    };
    return;
  }
  if (asset.combination) {
    previewNav.value = nav;
    preview.value = combinationPreview(asset.name, asset.combination, asset.createdAt);
    return;
  }
  if (asset.palette?.role === "member" && !asset.file) {
    previewNav.value = nav;
    preview.value = {
      title: asset.name,
      contentType: "color",
      src: "",
      name: asset.name,
      href: "",
      specs: colorSpecs(asset.colors),
      swatch: swatch(asset),
      createdAt: asset.createdAt,
    };
    return;
  }
  const parts = partList(asset).filter((part) => !snippet || part.href !== primaryEmbed(asset));
  const files = packedFiles(asset);
  if (!asset.file && files.length === 0 && parts.length === 0 && !snippet) {
    return;
  }
  previewNav.value = nav;
  preview.value = {
    title: asset.name,
    contentType: asset.file?.contentType ?? (files.length ? "application/zip" : "text/css"),
    src: asset.file ? inlineFileSrc(assetHref(asset), asset.file) : "",
    name: files.length && !snippet ? zipFileName(asset.name) : asset.file?.originalName ?? asset.name,
    href: snippet ? "" : files.length ? archivePath("library", asset.id) : asset.file ? assetHref(asset) : "",
    specs: colorSpecs(asset.colors),
    createdAt: asset.createdAt,
    parts,
    zip: !snippet && files.length > 0,
    embed: snippet,
  };
}

function pageAssetDate(file: PageFile): string {
  if (!file.assetId) {
    return "";
  }
  return assets.value.find((item) => item.id === file.assetId)?.createdAt ?? "";
}

function pageAsset(file: PageFile): PublicAsset | undefined {
  return file.assetId ? assets.value.find((item) => item.id === file.assetId) : undefined;
}

function pageFileLabel(file: PageFile): string {
  const name = pageAsset(file)?.name.trim() ?? "";
  return name || file.originalName;
}

function pageCombination(file: PageFile) {
  return pageAsset(file)?.combination ?? null;
}

function pageSwatches(file: PageFile): string[] {
  const combination = pageCombination(file);
  return combination ? resolvedColors(combination).map((color) => color.hex) : [];
}

function pageLink(file: PageFile): string {
  const asset = pageAsset(file);
  return asset?.link && !asset.file ? asset.link : "";
}

function linkHost(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function openPageFile(file: PageFile): void {
  const nav: PreviewNav = { kind: "page", id: file.id };
  const asset = pageAsset(file);
  const snippet = embedSnippetFor(asset);
  if (asset?.palette?.role === "group") {
    const breakdown = paletteBreakdown(asset);
    if (breakdown.length > 0 || !asset.file) {
      previewNav.value = nav;
      preview.value = palettePreview(asset, breakdown);
      return;
    }
  }
  const combination = pageCombination(file);
  if (combination || file.contentType === "combination") {
    previewNav.value = nav;
    preview.value = combinationPreview(asset?.name || file.originalName, combination, pageAssetDate(file));
    return;
  }
  const files = asset ? packedFiles(asset) : [];
  const parts = (asset ? partList(asset) : []).filter((part) => !snippet || part.href !== primaryEmbed(asset));
  previewNav.value = nav;
  preview.value = {
    title: asset?.name || file.originalName,
    contentType: pageFileType(file),
    src: pagePreviewSrc(file),
    name: files.length && !snippet ? zipFileName(asset?.name || file.originalName) : file.originalName,
    href: snippet ? "" : files.length && asset ? archivePath("library", asset.id) : pageFileHref(file),
    specs: fileSpecs(file),
    createdAt: pageAssetDate(file),
    parts,
    zip: !snippet && files.length > 0,
    embed: snippet,
  };
}

function opensPreview(asset: PublicAsset): boolean {
  if (asset.palette?.role === "group") {
    const breakdown = paletteBreakdown(asset);
    if (breakdown.length > 0 || !asset.file) {
      return true;
    }
  }
  if (primaryEmbed(asset)) {
    return true;
  }
  if (asset.link && !asset.file) {
    return false;
  }
  if (asset.combination || (asset.palette?.role === "member" && !asset.file)) {
    return true;
  }
  return Boolean(asset.file) || partList(asset).length > 0;
}

const pagePreviewFiles = computed(() => {
  const files: PageFile[] = [];
  for (const section of page.value?.sections ?? []) {
    for (const block of layoutBlocks(section)) {
      if (block.type !== "assets") {
        continue;
      }
      for (const file of shownFiles(section, block.id)) {
        if (embedSnippetFor(pageAsset(file)) || !pageLink(file)) {
          files.push(file);
        }
      }
    }
  }
  return files;
});

const assetPreviewList = computed(() => shownAssets.value.filter((asset) => opensPreview(asset)));

const previewQueue = computed(() => (
  previewNav.value?.kind === "page" ? pagePreviewFiles.value : assetPreviewList.value
));

const previewIndex = computed(() => {
  const id = previewNav.value?.id;
  if (!id) {
    return -1;
  }
  return previewQueue.value.findIndex((item) => item.id === id);
});

const canStepPreview = computed(() => previewIndex.value >= 0 && previewQueue.value.length > 1);

function stepPreview(delta: number): void {
  const nav = previewNav.value;
  if (!nav || !canStepPreview.value) {
    return;
  }
  if (nav.kind === "page") {
    const files = pagePreviewFiles.value;
    const next = files[(previewIndex.value + delta + files.length) % files.length];
    if (next) {
      openPageFile(next);
    }
    return;
  }
  const rows = assetPreviewList.value;
  const next = rows[(previewIndex.value + delta + rows.length) % rows.length];
  if (next) {
    openAsset(next);
  }
}

function colorSpecs(rows: ColorSpec[] | undefined): ColorSpec[] {
  const order = ["hex", "rgb", "cmyk", "pantone", "ral"];
  return (rows ?? [])
    .filter((row) => row.label.trim() && row.value.trim())
    .slice()
    .sort((left, right) => {
      const leftIndex = order.indexOf(left.label.trim().toLowerCase());
      const rightIndex = order.indexOf(right.label.trim().toLowerCase());
      return (leftIndex === -1 ? order.length : leftIndex) - (rightIndex === -1 ? order.length : rightIndex);
    });
}

function fileSpecs(file: PageFile): ColorSpec[] {
  const linked = file.assetId ? assets.value.find((item) => item.id === file.assetId) : undefined;
  const fromAsset = linked?.colors ?? [];
  const present = new Set(fromAsset.filter((row) => row.label.trim() && row.value.trim()).map((row) => row.label.trim().toLowerCase()));
  const extra = (file.colors ?? []).filter((row) => row.label.trim() && row.value.trim() && !present.has(row.label.trim().toLowerCase()));
  const rows = fromAsset.length > 0 ? [...fromAsset, ...extra] : file.colors;
  return colorSpecs(rows);
}

function specHex(specs: ColorSpec[] | undefined): string {
  const hex = specs?.find((row) => row.label.trim().toLowerCase() === "hex")?.value.trim() ?? "";
  const match = hex.match(/^#?([0-9a-fA-F]{6})$/);
  return match ? "#" + match[1] : "";
}

function soloColorHex(file: PageFile): string {
  if (pageLink(file) || pageCombination(file) || file.contentType === "combination") {
    return "";
  }
  const asset = pageAsset(file);
  if (asset?.palette?.role === "group") {
    return "";
  }
  return specHex(fileSpecs(file));
}

function downloadCurrent(): void {
  if (!preview.value) {
    return;
  }
  if (preview.value.zip) {
    beginDownload([{ extension: "ZIP", href: preview.value.href, name: preview.value.name }]);
    return;
  }
  openDownload(preview.value.name, preview.value.href, downloads());
}

function partList(asset: PublicAsset): { label: string; href: string; name: string; external?: boolean }[] {
  const parts: { label: string; href: string; name: string; external?: boolean }[] = [
    ...packedFiles(asset).map((file) => ({
      label: file.label,
      href: packedFilePath("library", asset.id, file),
      name: file.originalName,
    })),
    ...packedLinks(asset).map((item) => ({
      label: item.label,
      href: item.href,
      name: item.label,
      external: true,
    })),
  ];
  if (asset.link && !parts.some((part) => part.href === asset.link)) {
    parts.push({ label: "Web font", href: asset.link, name: "Web font", external: true });
  }
  return parts;
}

function downloadPacked(assetId: string, file: PackedFile): void {
  beginDownload([{
    extension: fileExtension(file.originalName),
    href: packedFilePath("library", assetId, file),
    name: file.originalName,
  }]);
}

function downloadPublicAsset(asset: PublicAsset): void {
  const embedHref = primaryEmbed(asset);
  if (embedHref) {
    copyEmbed(embedHref);
    return;
  }
  const links = packedLinks(asset);
  if (asset.link && !asset.file && packedFiles(asset).length === 0 && links.length === 0) {
    openExternal(asset.link);
    return;
  }
  if (!asset.file && packedFiles(asset).length === 0 && links.length > 0) {
    openExternal(links[0]?.href ?? "");
    return;
  }
  if (packedFiles(asset).length) {
    beginDownload([{
      extension: "ZIP",
      href: archivePath("library", asset.id),
      name: zipFileName(asset.name),
    }]);
    return;
  }
  if (asset.file) {
    downloadNamed(asset.file.originalName, assetHref(asset));
  }
}

function downloadPublicFile(file: PageFile): void {
  const embedHref = primaryEmbed(pageAsset(file));
  if (embedHref) {
    copyEmbed(embedHref);
    return;
  }
  const link = pageLink(file);
  if (link) {
    openExternal(link);
    return;
  }
  const asset = pageAsset(file);
  const links = asset ? packedLinks(asset) : [];
  if (asset && packedFiles(asset).length) {
    beginDownload([{
      extension: "ZIP",
      href: archivePath("library", asset.id),
      name: zipFileName(asset.name),
    }]);
    return;
  }
  if (asset && !asset.file && links.length > 0) {
    openExternal(links[0]?.href ?? "");
    return;
  }
  downloadNamed(file.originalName, pageFileHref(file));
}

function downloadPagePart(file: PageFile, item: PackedFile): void {
  const asset = pageAsset(file);
  if (!asset) {
    return;
  }
  downloadPacked(asset.id, item);
}

function downloadNamed(name: string, href: string): void {
  openDownload(name, href, downloads());
}

function membersOf(asset: PublicAsset): PublicAsset[] {
  if (asset.palette?.role !== "group") {
    return [];
  }
  return asset.palette.memberIds.flatMap((id) => {
    const member = assets.value.find((item) => item.id === id);
    return member ? [member] : [];
  });
}

function swatch(asset: PublicAsset): string {
  const value = asset.colors.find((row) => row.label.trim().toLowerCase() === "hex")?.value.trim() ?? "";
  const match = value.match(/^#?([0-9a-fA-F]{6})$/);
  return match ? "#" + match[1] : "#e4e4e7";
}

function coverFor(category: { id: string; name: string; cover?: string; coverAssetId?: string }): { id: string; name: string; image: string; contain: boolean; swatches: string[] } {
  const id = category.id;
  const name = category.name;
  if (category.cover === "palette" && category.coverAssetId) {
    const palette = assets.value.find((asset) => asset.id === category.coverAssetId && asset.palette?.role === "group");
    const swatches = palette ? membersOf(palette).map((member) => swatch(member)) : [];
    if (swatches.length) {
      return { id, name, image: "", contain: false, swatches };
    }
  }
  if (category.cover && category.cover !== "palette") {
    return {
      id,
      name,
      image: "/api/library/categories/" + id + "/cover",
      contain: category.cover === "svg",
      swatches: [],
    };
  }
  const rows = listed.value.filter((asset) => insideFolder(asset.categoryId, id));
  const pictures = rows.filter((asset) => isImage(asset.file?.contentType ?? "", asset.file?.originalName ?? ""));
  const example = pictures.find((asset) => /example|photo|illustration|pattern|texture|icon/i.test(asset.name));
  const featured = pictures.find((asset) => asset.featured);
  const picture = featured ?? example ?? pictures.find((asset) => asset.file?.contentType !== "image/svg+xml") ?? pictures[0];
  const palette = rows.find((asset) => asset.palette?.role === "group" && membersOf(asset).length >= 3);
  if (!picture || (!featured && !example && palette)) {
    return {
      id,
      name,
      image: "",
      contain: false,
      swatches: palette ? membersOf(palette).map((member) => swatch(member)) : [],
    };
  }
  const contain = /lockup|direction=/i.test(picture.name) || picture.file?.contentType === "image/svg+xml";
  return {
    id,
    name,
    image: inlineFileSrc(assetHref(picture), picture.file),
    contain,
    swatches: [],
  };
}

function colorName(asset: PublicAsset): string {
  return asset.file?.originalName.replace(/\.[^.]+$/, "").trim() || asset.name.trim();
}

function resolvedColors(combo: Combination): BreakdownColor[] {
  const colors: BreakdownColor[] = [];
  const seen = new Set<string>();
  for (const ref of combo.colorIds) {
    const asset = assets.value.find((item) => item.id === ref)
      ?? assets.value.find((item) => colorName(item).toLowerCase() === ref.trim().toLowerCase());
    if (!asset || seen.has(asset.id)) {
      continue;
    }
    const hex = swatch(asset);
    if (hex === "#e4e4e7" && !asset.colors.some((row) => row.label.trim().toLowerCase() === "hex")) {
      continue;
    }
    seen.add(asset.id);
    colors.push({
      id: asset.id,
      name: colorName(asset),
      hex,
      createdAt: asset.createdAt,
      specs: colorSpecs(asset.colors),
    });
  }
  return colors;
}

function paletteBreakdown(asset: PublicAsset): BreakdownColor[] {
  return membersOf(asset).map((member) => ({
    id: member.id,
    name: member.name.trim() || colorName(member),
    hex: swatch(member),
    createdAt: member.createdAt,
    specs: colorSpecs(member.colors),
  }));
}

function palettePreview(asset: PublicAsset, breakdown: BreakdownColor[]): Preview {
  return {
    title: assetLabel(asset),
    contentType: "palette",
    src: "",
    name: asset.file?.originalName || asset.name,
    href: asset.file ? assetHref(asset) : "",
    breakdown,
    createdAt: asset.createdAt,
  };
}

function combinationPreview(title: string, combo: Combination | null, createdAt?: string): Preview {
  const colors = combo ? resolvedColors(combo) : [];
  return {
    title,
    contentType: "combination",
    src: "",
    name: title,
    href: "",
    colors: colors.map((color) => ({ name: color.name, hex: color.hex, specs: color.specs })),
    breakdown: colors,
    createdAt,
  };
}

function downloadColorSheet(colors: BreakdownColor[], title: string): void {
  const lines = [title.trim() || "Colors", ""];
  if (colors.length === 0) {
    lines.push("This palette has no colors yet.");
  }
  colors.forEach((color, index) => {
    lines.push(color.name.trim() || "Color " + (index + 1));
    if (color.specs.length === 0) {
      lines.push("No color values yet.");
    } else {
      for (const spec of color.specs) {
        lines.push(spec.label.toUpperCase().padEnd(8, " ") + spec.value.trim());
      }
    }
    lines.push("");
  });
  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const cleaned = (title.trim() || "Colors").replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").slice(0, 80);
  link.href = url;
  link.download = cleaned + ".txt";
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function downloadPreviewSheet(): void {
  if (!preview.value?.breakdown) {
    return;
  }
  downloadColorSheet(preview.value.breakdown, preview.value.title);
}

async function copyColor(key: string, value: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      throw new Error("Clipboard is unavailable.");
    }
  } catch {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    if (!copied) {
      return;
    }
  }
  copiedKey.value = key;
  window.setTimeout(() => {
    if (copiedKey.value === key) {
      copiedKey.value = "";
    }
  }, 1200);
}

function copyEmbed(href: string): void {
  void copyColor("embed-" + href, embedCode(href));
}

function assetKind(asset: PublicAsset): string {
  if (asset.palette?.role === "group") {
    return "PALETTE";
  }
  if (asset.combination) {
    return "COMBINATION";
  }
  if (!asset.file && asset.link) {
    return "LINK";
  }
  if (!asset.file && (asset.fonts.some((font) => font.file) || asset.tags.includes("type"))) {
    return "TYPE";
  }
  if (!asset.file) {
    return "";
  }
  return fileKind(asset.file.originalName);
}

function folderIndex(key: string): number {
  if (key === "none") {
    return orderedFolders.value.length + 1;
  }
  const index = orderedFolders.value.findIndex((category) => category.id === key);
  return index === -1 ? orderedFolders.value.length : index;
}

function compareAssets(left: PublicAsset, right: PublicAsset): number {
  if (sort.value === "folder") {
    const byFolder = folderIndex(left.categoryId ?? "none") - folderIndex(right.categoryId ?? "none");
    if (byFolder !== 0) {
      return byFolder;
    }
  }
  if (sort.value === "newest") {
    const byDate = (right.createdAt ?? "").localeCompare(left.createdAt ?? "");
    return byDate !== 0 ? byDate : left.name.localeCompare(right.name);
  }
  if (sort.value === "size") {
    const bySize = (right.file?.sizeBytes ?? 0) - (left.file?.sizeBytes ?? 0);
    return bySize !== 0 ? bySize : left.name.localeCompare(right.name);
  }
  if (left.featured !== right.featured) {
    return left.featured ? -1 : 1;
  }
  return left.name.localeCompare(right.name);
}

function groupOpen(id: string): boolean {
  return !closedGroups.value.includes(id);
}

function toggleGroup(id: string): void {
  closedGroups.value = groupOpen(id)
    ? [...closedGroups.value, id]
    : closedGroups.value.filter((item) => item !== id);
}

function groupAssets(rows: PublicAsset[]): { id: string; label: string; assets: PublicAsset[] }[] {
  if (sort.value !== "folder") {
    return [{ id: "all", label: "", assets: rows }];
  }
  const buckets = new Map<string, PublicAsset[]>();
  for (const asset of rows) {
    const key = asset.categoryId ?? "none";
    const bucket = buckets.get(key) ?? [];
    bucket.push(asset);
    buckets.set(key, bucket);
  }
  const keys = [...buckets.keys()].sort((left, right) => folderIndex(left) - folderIndex(right));
  if (keys.length <= 1 && !allAssetsView.value) {
    return [{ id: "all", label: "", assets: rows }];
  }
  return keys.map((key) => ({
    id: key,
    label: key === "none" ? "No folder" : categoryName(key),
    assets: buckets.get(key) ?? [],
  }));
}

function clearFilters(): void {
  search.value = "";
  assetType.value = "all";
  tagFilter.value = "all";
  categoryFilter.value = "all";
}

function showCategoryLabel(grouped: boolean): boolean {
  return !grouped && (allAssetsView.value || simplifiedView.value);
}

function imageUrl(imageId: string): string {
  return "/api/library/categories/" + folderId.value + "/page/images/" + imageId;
}

function openPictures(images: PageImage[], index: number): void {
  gallery.value = { images, index };
}

function categoryName(categoryId: string | null): string {
  const names: string[] = [];
  let current = categoryId;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const category = categories.value.find((item) => item.id === current);
    if (!category) {
      break;
    }
    names.unshift(category.name);
    current = category.parentId;
  }
  return names.join(" / ") || "No folder";
}

function assetLabel(asset: PublicAsset): string {
  if (asset.palette?.role === "member") {
    return asset.name;
  }
  return asset.file?.originalName || asset.name;
}

function sectionTabs(section: PageSection): FileGroup[] {
  return tabsForFiles(section.groups);
}

function shownFiles(section: PageSection, blockId: string): PageFile[] {
  const owned = filesForBlock(section.files, layoutBlocks(section), blockId);
  return filesForTab(owned, sectionTabs(section), fileTab.value[blockId] ?? "");
}

function fileTabName(section: PageSection, file: PageFile, blockId: string): string {
  if (fileTab.value[blockId]) {
    return "";
  }
  if (!file.groupId) {
    return "";
  }
  return section.groups?.find((group) => group.id === file.groupId)?.name.trim() ?? "";
}

function pickFileTab(sectionId: string, groupId: string): void {
  fileTab.value = { ...fileTab.value, [sectionId]: groupId };
}

function scrollToAssets(): void {
  document.getElementById("folder-assets")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function formatShareDay(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) {
    return "";
  }
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function emptyMessage(): string {
  if (hasActiveFilters.value) {
    return "No assets match these filters.";
  }
  if (simplifiedView.value) {
    return "Nothing is in the simplified version yet.";
  }
  if (folder.value) {
    return "No assets in this folder.";
  }
  return "Nothing is published yet.";
}

function stickyHeader(): HTMLElement | null {
  const header = document.querySelector("header");
  if (!(header instanceof HTMLElement) || getComputedStyle(header).position !== "sticky") {
    return null;
  }
  return header;
}

function measureChrome(): void {
  chromeTop.value = stickyHeader()?.offsetHeight ?? 0;
  chromeHeight.value = pageChrome.value?.offsetHeight ?? 0;
  updatePin();
}

function updatePin(): void {
  const node = chromeSentinel.value;
  chromePinned.value = node ? node.getBoundingClientRect().top < chromeTop.value - 1 : false;
}

function bindChrome(): void {
  measureChrome();
  chromeObserver?.disconnect();
  chromeObserver = new ResizeObserver(() => {
    measureChrome();
  });
  const header = stickyHeader();
  if (header) {
    chromeObserver.observe(header);
  }
  if (pageChrome.value) {
    chromeObserver.observe(pageChrome.value);
  }
}
</script>

<template>
  <section
    v-if="folderId && !folder"
    class="px-5 py-8 sm:px-8"
  >
    <h1 class="text-3xl font-semibold text-mint">
      Folder not available
    </h1>
    <p class="mt-3 text-sm text-zinc-600">
      This folder is hidden or does not exist.
    </p>
    <router-link
      class="mt-6 inline-flex rounded-full bg-pea px-5 py-2.5 text-sm font-bold tracking-tight text-squid"
      to="/library"
    >
      Back to the library
    </router-link>
  </section>

  <section
    v-else-if="libraryHome"
    class="px-5 py-6 sm:px-8"
  >
    <ul class="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
      <li
        v-for="card in covers"
        :key="card.id"
      >
        <router-link
          class="group block"
          :to="'/library/' + card.id"
        >
          <span class="flex aspect-[5/3] items-center justify-center overflow-hidden rounded-2xl bg-zinc-100">
            <img
              v-if="card.image"
              class="h-full w-full"
              :class="card.contain ? 'object-contain p-8' : 'object-cover'"
              :src="card.image"
              alt=""
            >
            <span
              v-else-if="card.swatches.length"
              class="flex h-full w-full"
            >
              <span
                v-for="(hex, index) in card.swatches"
                :key="card.id + index"
                class="h-full min-w-0 flex-1"
                :style="{ backgroundColor: hex }"
              />
            </span>
          </span>
          <span class="mt-3 block text-lg font-semibold text-squid group-hover:text-mint">
            {{ card.name }}
          </span>
        </router-link>
      </li>
    </ul>
    <p
      v-if="covers.length === 0"
      class="text-sm text-zinc-500"
    >
      Nothing is published yet.
    </p>
  </section>

  <section
    v-else
    class="px-5 pb-6 sm:px-8"
    :style="{ '--library-scroll-offset': scrollOffset }"
  >
    <div
      ref="chromeSentinel"
      class="pointer-events-none h-px -mb-px"
      aria-hidden="true"
    />
    <div
      ref="pageChrome"
      class="sticky z-[15] -mx-5 bg-white px-5 pb-4 pt-6 sm:-mx-8 sm:px-8"
      :class="chromePinned ? 'border-b border-zinc-200' : ''"
      :style="{ top: chromeTop + 'px' }"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <template v-if="shareInfo">
            <h1 class="text-3xl font-semibold text-mint">
              {{ shareInfo.name.trim() || "Simplified" }}
            </h1>
            <p class="mt-2 max-w-2xl text-sm text-zinc-600">
              Simplified Version of the Brand Hub
            </p>
            <p
              v-if="shareUntil"
              class="mt-1 max-w-2xl text-sm text-zinc-600"
            >
              Available until {{ shareUntil }}.
            </p>
            <p
              v-if="hubOpen"
              class="mt-1 max-w-2xl text-sm text-zinc-600"
            >
              You can open the extended version
              <button
                class="inline bg-transparent p-0 font-semibold text-mint underline decoration-mint/40 underline-offset-2"
                type="button"
                @click="openExtended"
              >here</button>.
            </p>
            <p
              v-else
              class="mt-1 max-w-2xl text-sm text-zinc-600"
            >
              If you need the extended version, please request access
              <button
                class="inline bg-transparent p-0 font-semibold text-mint underline decoration-mint/40 underline-offset-2"
                type="button"
                @click="openExtended"
              >here</button>.
            </p>
          </template>
          <template v-else>
            <h1 class="text-3xl font-semibold text-mint">
              {{ simplifiedView ? "Simplified" : folder ? folder.name : "All assets" }}
            </h1>
            <p
              v-if="simplifiedView"
              class="mt-2 max-w-2xl text-sm text-zinc-600"
            >
              The short set of brand assets chosen for everyday use.
            </p>
            <p
              v-else-if="allAssetsView"
              class="mt-2 max-w-2xl text-sm text-zinc-600"
            >
              Every published asset, in one place, grouped by category.
            </p>
          </template>
        </div>
        <button
          v-if="folder"
          class="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
          type="button"
          @click="scrollToAssets"
        >
          Assets
        </button>
      </div>
      <nav
        v-if="folder && topFolderSections.length"
        class="mt-4 flex gap-2 overflow-x-auto sm:flex-wrap sm:overflow-visible"
        aria-label="Sections"
      >
        <router-link
          v-for="section in topFolderSections"
          :key="section.id"
          class="shrink-0 rounded-full px-3 py-1 text-sm sm:shrink"
          :class="sectionId === section.id ? 'bg-pea font-semibold text-squid' : 'text-squid/80 hover:bg-parsnip'"
          :to="{ path: '/library/' + folder.id, query: { section: section.id } }"
        >
          {{ section.title }}
        </router-link>
      </nav>
    </div>
    <p
      v-if="pageError"
      class="mt-4 text-sm text-red-700"
      role="alert"
    >
      {{ pageError }}
    </p>
    <LoadingSpinner
      v-if="pageLoading"
      class="mt-10 min-h-40 justify-center"
      label="Opening this page"
    />
    <RichText
      v-if="!pageLoading && page?.intro"
      class="mt-4 max-w-3xl text-base leading-7"
      :text="page.intro"
    />
    <article
      v-for="section in arrangedPageSections"
      :id="'section-' + section.id"
      :key="section.id"
      class="scroll-mt-[var(--library-scroll-offset,9rem)] bg-white"
      :class="isPageSubtitle(section) ? 'ml-6 mt-2 rounded-xl border border-pea/50 p-4 sm:p-5' : 'mt-4 rounded-2xl border border-zinc-200 p-5 sm:p-6'"
    >
      <div class="grid grid-cols-1 items-start gap-x-4 md:grid-cols-6">
      <template
        v-for="block in layoutBlocks(section)"
        :key="block.id"
      >
        <h2
          v-if="block.type === 'title' && block.body.trim()"
          class="border-l-4 border-pea pl-3 font-semibold first:mt-0"
          :class="[isPageSubtitle(section) ? 'mt-6 text-lg' : 'mt-8 text-xl', blockColumnClass(block)]"
        >
          {{ block.body }}
        </h2>
        <RichText
          v-else-if="block.type === 'text' && block.body"
          class="mt-3 max-w-3xl leading-7 text-zinc-700"
          :class="blockColumnClass(block)"
          :text="block.body"
        />
        <div
          v-else-if="block.type === 'assets' && filesForBlock(section.files, layoutBlocks(section), block.id).length"
          class="mt-4"
          :class="blockColumnClass(block)"
        >
          <FileGroupTabs
            :groups="sectionTabs(section)"
            :model-value="fileTab[block.id] ?? ''"
            @update:model-value="pickFileTab(block.id, $event)"
          />
          <p
            v-if="shownFiles(section, block.id).length === 0"
            class="rounded-xl border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-500"
          >
            No files in this tab.
          </p>
          <div
            v-else
            class="grid gap-3"
            :class="shownFiles(section, block.id).some((file) => soloColorHex(file)) ? 'sm:grid-cols-2 lg:grid-cols-3' : 'sm:grid-cols-2'"
          >
          <div
            v-for="file in shownFiles(section, block.id)"
            :key="file.id"
            class="rounded-xl border border-zinc-200 p-3"
            :class="soloColorHex(file) ? '' : shownFiles(section, block.id).some((item) => soloColorHex(item)) ? 'lg:col-span-2' : ''"
          >
            <button
              class="w-full text-left"
              type="button"
              @click="openPageFile(file)"
            >
              <span
                class="relative flex items-center justify-center overflow-hidden rounded-lg"
                :class="soloColorHex(file) ? 'h-14' : 'h-36 bg-zinc-100'"
                :style="soloColorHex(file) ? { backgroundColor: soloColorHex(file) } : undefined"
              >
                <template v-if="!soloColorHex(file)">
                  <SwatchStrip
                    v-if="pageSwatches(file).length && !isImage(pageFileType(file), pageShownFile(file).originalName) && !isVideo(pageFileType(file), pageShownFile(file).originalName)"
                    :colors="pageSwatches(file)"
                  />
                  <video
                    v-else-if="isVideo(pageFileType(file), pageShownFile(file).originalName)"
                    class="pointer-events-none max-h-32 max-w-full object-contain"
                    :src="pagePreviewSrc(file)"
                    muted
                    playsinline
                    preload="metadata"
                    tabindex="-1"
                  />
                  <img
                    v-else-if="isImage(pageFileType(file), pageShownFile(file).originalName)"
                    class="max-h-32 max-w-full object-contain"
                    :src="pagePreviewSrc(file)"
                    :alt="pageFileLabel(file)"
                  >
                  <FileKindMark
                    v-else
                    :kind="pageLink(file) ? 'LINK' : pageCombination(file) || file.contentType === 'combination' ? 'MIX' : fileKind(pageShownFile(file).originalName)"
                  />
                </template>
              </span>
              <span
                class="block truncate text-sm font-medium"
                :class="soloColorHex(file) ? 'mt-2' : 'mt-3'"
              >{{ pageFileLabel(file) }}</span>
              <span class="text-xs text-zinc-500">{{ pageLink(file) ? "LINK · " + linkHost(pageLink(file)) : pageCombination(file) || file.contentType === "combination" ? "Color combination" : fileKind(pageShownFile(file).originalName) + " · " + formatSize(pageShownFile(file).sizeBytes) }}<template v-if="fileTabName(section, file, block.id)"> · {{ fileTabName(section, file, block.id) }}</template></span>
              <AssetDate :value="pageAssetDate(file)" />
            </button>
            <ul
              v-if="fileSpecs(file).length"
              :class="soloColorHex(file) ? 'mt-2 space-y-0.5' : 'mt-3 space-y-1'"
            >
              <li
                v-for="color in fileSpecs(file)"
                :key="color.label + color.value"
                class="flex items-center gap-2"
              >
                <span class="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-400">{{ color.label }}</span>
                <span class="min-w-0 flex-1 font-mono text-xs" :class="soloColorHex(file) ? 'break-words' : 'truncate'">{{ color.value }}</span>
                <button
                  class="rounded-md px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100"
                  type="button"
                  @click="copyColor(file.id + color.label, color.value)"
                >
                  {{ copiedKey === file.id + color.label ? "Copied" : "Copy" }}
                </button>
              </li>
            </ul>
            <ul
              v-if="packedFiles(pageAsset(file)).length || packedLinks(pageAsset(file)).some((item) => item.href !== primaryEmbed(pageAsset(file)))"
              class="mt-3 space-y-1"
            >
              <li
                v-for="item in packedFiles(pageAsset(file))"
                :key="item.kind + item.id"
                class="flex items-center justify-between gap-2 text-sm"
              >
                <span>{{ item.label }}</span>
                <button
                  class="btn-download"
                  type="button"
                  @click="downloadPagePart(file, item)"
                >
                  {{ downloadExtensionLabel(item.originalName) }}
                </button>
              </li>
              <li
                v-for="item in packedLinks(pageAsset(file)).filter((item) => item.href !== primaryEmbed(pageAsset(file)))"
                :key="'link-' + item.id"
                class="flex items-center justify-between gap-2 text-sm"
              >
                <span class="min-w-0 truncate">{{ item.label }}</span>
                <button
                  class="btn-download"
                  type="button"
                  @click="openExternal(item.href)"
                >
                  Open link
                </button>
              </li>
            </ul>
            <div
              v-if="embedSnippetFor(pageAsset(file))"
              :class="soloColorHex(file) ? 'mt-2' : 'mt-3'"
            >
              <p class="break-all rounded-lg bg-zinc-100 px-3 py-2 font-mono text-xs">
                {{ embedSnippetFor(pageAsset(file)) }}
              </p>
              <button
                class="btn-download mt-2"
                type="button"
                @click="primaryEmbed(pageAsset(file)) && copyEmbed(primaryEmbed(pageAsset(file)))"
              >
                {{ copiedKey === "embed-" + primaryEmbed(pageAsset(file)) ? "Copied" : "Copy code" }}
              </button>
            </div>
            <button
              v-else-if="pageLink(file) || (file.contentType !== 'combination' && !pageCombination(file)) || packedFiles(pageAsset(file)).length || packedLinks(pageAsset(file)).length"
              :class="soloColorHex(file) ? 'btn-download mt-2' : 'btn-download mt-3'"
              type="button"
              @click="downloadPublicFile(file)"
            >
              {{ pageLink(file) || (!pageAsset(file)?.file && packedFiles(pageAsset(file)).length === 0 && packedLinks(pageAsset(file)).length) ? "Open link" : "Download" }}
            </button>
          </div>
          </div>
        </div>
        <div
          v-else-if="block.type === 'pictures' && imagesForBlock(section.images, layoutBlocks(section), block.id).length"
          class="mt-4 flex flex-wrap items-start gap-3"
          :class="blockColumnClass(block)"
        >
          <PictureTile
            v-for="(image, index) in imagesForBlock(section.images, layoutBlocks(section), block.id)"
            :key="image.id"
            :src="imageUrl(image.id)"
            :alt="image.originalName"
            :size="image.displaySize"
            :content-type="image.contentType"
            @open="openPictures(imagesForBlock(section.images, layoutBlocks(section), block.id), index)"
          />
        </div>
        <div
          v-else-if="block.type === 'combinations'"
          class="mt-4 grid gap-3 sm:grid-cols-2"
          :class="blockColumnClass(block)"
        >
          <ColorCombinationCard
            v-for="combo in section.combinations"
            :key="combo.id"
            :label="combo.label"
            :note="combo.note"
            :colors="resolvedColors(combo)"
          />
        </div>
      </template>
      </div>
    </article>

    <div
      id="folder-assets"
      class="scroll-mt-[var(--library-scroll-offset,9rem)]"
      :class="allAssetsView ? '' : 'mt-10'"
    >
      <div
        class="sticky z-10 -mx-5 border-b border-zinc-200 bg-white px-5 py-3 sm:-mx-8 sm:px-8"
        :style="{ top: 'calc(' + chromeTop + 'px + ' + chromeHeight + 'px)' }"
      >
        <div class="flex flex-wrap items-center gap-2">
          <label class="min-w-56 flex-1">
            <span class="sr-only">Search assets</span>
            <input
              v-model="search"
              class="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
              placeholder="Search assets"
              type="search"
            >
          </label>
          <label
            v-if="allAssetsView"
            class="text-sm"
          >
            <span class="sr-only">Category</span>
            <select
              v-model="categoryFilter"
              class="rounded-lg border border-zinc-200 bg-white px-3 py-2"
            >
              <option value="all">
                All categories
              </option>
              <option
                v-for="category in categoryChoices"
                :key="category.id"
                :value="category.id"
              >
                {{ categoryName(category.id) }}
              </option>
            </select>
          </label>
          <label
            v-if="types.length"
            class="text-sm"
          >
            <span class="sr-only">Asset type</span>
            <select
              v-model="assetType"
              class="rounded-lg border border-zinc-200 bg-white px-3 py-2"
            >
              <option value="all">
                All types
              </option>
              <option
                v-for="kind in types"
                :key="kind"
                :value="kind"
              >
                {{ kind }}
              </option>
            </select>
          </label>
          <label
            v-if="tags.length"
            class="text-sm"
          >
            <span class="sr-only">Tag</span>
            <select
              v-model="tagFilter"
              class="rounded-lg border border-zinc-200 bg-white px-3 py-2"
            >
              <option value="all">
                All tags
              </option>
              <option
                v-for="item in tags"
                :key="item"
                :value="item"
              >
                {{ item }}
              </option>
            </select>
          </label>
          <label class="text-sm">
            <span class="sr-only">Sort by</span>
            <select
              v-model="sort"
              class="rounded-lg border border-zinc-200 bg-white px-3 py-2"
            >
              <option value="folder">
                Sort by category
              </option>
              <option value="name">
                Sort by name
              </option>
              <option value="newest">
                Sort by newest
              </option>
              <option value="size">
                Sort by size
              </option>
            </select>
          </label>
          <button
            v-if="hasActiveFilters"
            class="rounded-lg px-3 py-2 text-sm text-zinc-600 hover:bg-zinc-100"
            type="button"
            @click="clearFilters"
          >
            Clear
          </button>
        </div>
        <div class="mt-3 flex items-center justify-between gap-3">
          <p class="text-sm text-zinc-500">
            Showing {{ shownAssets.length }} {{ shownAssets.length === 1 ? "asset" : "assets" }}
          </p>
          <FileLayoutToggle />
        </div>
      </div>
      <p
        v-if="shownAssets.length === 0"
        class="mt-8 text-sm text-zinc-500"
      >
        {{ emptyMessage() }}
      </p>
      <template v-else>
        <div
          v-for="group in assetGroups"
          :key="group.id"
          class="mt-8"
        >
          <button
            v-if="group.label"
            class="flex items-center gap-2 text-lg font-semibold text-squid"
            type="button"
            :aria-expanded="groupOpen(group.id)"
            @click="toggleGroup(group.id)"
          >
            <span aria-hidden="true">{{ groupOpen(group.id) ? "▾" : "▸" }}</span>
            {{ group.label }}
            <span class="text-sm font-normal text-zinc-400">{{ group.assets.length }}</span>
          </button>
          <ul
            v-show="!group.label || groupOpen(group.id)"
            class="mt-3"
            :class="layout === 'list' ? 'flex flex-col gap-2' : 'grid grid-cols-[repeat(auto-fill,minmax(220px,240px))] gap-4'"
          >
            <li
              v-for="asset in group.assets"
              :id="'asset-' + asset.id"
              :key="asset.id"
              class="scroll-mt-[var(--library-scroll-offset,9rem)] rounded-xl"
              :class="foundAssetId === asset.id ? 'ring-2 ring-mint' : ''"
            >
              <article
                v-if="layout === 'list'"
                class="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white p-2 shadow-sm"
              >
                <button
                  class="flex min-w-0 flex-1 items-center gap-3 text-left"
                  type="button"
                  :aria-label="assetLabel(asset)"
                  @click="openAsset(asset)"
                >
                  <span class="relative flex h-14 w-32 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-100">
                    <span
                      v-if="asset.palette?.role === 'member'"
                      class="h-full w-full"
                      :style="{ backgroundColor: swatch(asset) }"
                    />
                    <PreviewImage
                      v-else-if="asset.file && (isImage(asset.file.contentType, asset.file.originalName) || isVideo(asset.file.contentType, asset.file.originalName))"
                      class="h-full w-full object-contain"
                      :src="inlineFileSrc(assetHref(asset), asset.file)"
                      :alt="assetLabel(asset)"
                      :content-type="asset.file.contentType"
                      :name="asset.file.originalName"
                    />
                    <span
                      v-else-if="swatchesOf(asset).length"
                      class="flex h-full w-full"
                    >
                      <span
                        v-for="(hex, index) in swatchesOf(asset)"
                        :key="hex + index"
                        class="h-full min-w-0 flex-1"
                        :style="{ backgroundColor: hex }"
                      />
                    </span>
                    <span
                      v-else-if="membersOf(asset).length"
                      class="flex h-full w-full"
                    >
                      <span
                        v-for="member in membersOf(asset)"
                        :key="member.id"
                        class="h-full min-w-0 flex-1"
                        :style="{ backgroundColor: swatch(member) }"
                      />
                    </span>
                    <FileKindMark
                      v-else
                      :kind="asset.combination ? 'MIX' : asset.link && !asset.file ? 'LINK' : !asset.file && asset.fonts.some((font) => font.file) ? 'TYPE' : asset.file ? fileKind(asset.file.originalName) : 'FILE'"
                    />
                  </span>
                  <span class="min-w-0 flex-1">
                    <span
                      v-if="showCategoryLabel(Boolean(group.label))"
                      class="block truncate text-xs text-zinc-400"
                    >{{ categoryName(asset.categoryId) }}</span>
                    <span class="block truncate text-sm text-zinc-800">{{ assetLabel(asset) }}</span>
                    <span
                      v-if="asset.featured"
                      class="block text-xs font-semibold text-mint"
                    >Recommended</span>
                    <span class="block truncate text-xs text-zinc-500">
                      <template v-if="asset.palette?.role === 'group'">
                        Palette · {{ membersOf(asset).length }} colors
                      </template>
                      <template v-else-if="asset.palette?.role === 'member'">
                        Color
                      </template>
                      <template v-else-if="asset.combination">
                        Color combination
                      </template>
                      <template v-else-if="asset.link && !asset.file">
                        LINK | {{ linkHost(asset.link) }}
                      </template>
                      <template v-else-if="asset.pack">
                        Pack
                      </template>
                      <template v-else-if="!asset.file && asset.fonts.some((font) => font.file)">
                        Typography
                      </template>
                      <template v-else>
                        {{ asset.file ? fileKind(asset.file.originalName) : "No file" }}<span v-if="asset.file"> | {{ formatSize(asset.file.sizeBytes) }}</span>
                      </template>
                    </span>
                    <AssetDate :value="asset.createdAt" />
                  </span>
                </button>
                <button
                  class="btn-download"
                  type="button"
                  :disabled="!asset.file && !asset.link && packedFiles(asset).length === 0 && packedLinks(asset).length === 0"
                  @click="downloadPublicAsset(asset)"
                >
                  {{ primaryEmbed(asset) ? (copiedKey === "embed-" + primaryEmbed(asset) ? "Copied" : "Copy code") : asset.link && !asset.file && packedFiles(asset).length === 0 || (!asset.file && packedFiles(asset).length === 0 && packedLinks(asset).length) ? "Open link" : "Download" }}
                </button>
              </article>
              <template v-else>
                <p
                  v-if="asset.featured"
                  class="mb-1 text-xs font-semibold text-mint"
                >
                  Recommended
                </p>
                <PublicAssetCard
                  :asset="asset"
                  :members="membersOf(asset)"
                  :swatches="swatchesOf(asset)"
                  :eyebrow="showCategoryLabel(Boolean(group.label)) ? categoryName(asset.categoryId) : ''"
                  @open="openAsset(asset)"
                  @download="downloadPublicAsset(asset)"
                />
              </template>
            </li>
          </ul>
        </div>
      </template>
    </div>

    <ImageLightbox
      v-if="gallery"
      :images="gallery.images.map((image) => ({ src: imageUrl(image.id), alt: image.originalName, contentType: image.contentType }))"
      :start="gallery.index"
      @close="gallery = null"
    />

    <div
      v-if="preview"
      class="fixed inset-0 z-50 flex items-end justify-center bg-squid/40 p-4 sm:items-center"
      @click.self="closePreview"
    >
      <div
        class="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        :aria-label="preview.title"
      >
        <button
          v-if="canStepPreview"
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
          v-if="canStepPreview"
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
            <h2 class="truncate text-lg font-semibold">
              {{ preview.title }}
            </h2>
            <AssetDate :value="preview.createdAt" />
            <p
              v-if="canStepPreview"
              class="mt-1 text-sm text-zinc-500"
            >
              {{ previewIndex + 1 }} / {{ previewQueue.length }}
            </p>
          </div>
          <button
            class="rounded-lg px-3 py-2 text-sm"
            type="button"
            @click="closePreview"
          >
            Close
          </button>
        </div>
        <div
          v-if="preview.breakdown"
          class="mx-5 mb-1 min-h-0 flex-1 space-y-3 overflow-auto"
        >
          <ColorCombinationCard
            v-if="preview.contentType === 'combination'"
            :label="preview.title"
            note=""
            :colors="preview.colors ?? []"
          />
          <ColorBreakdown
            v-if="preview.contentType !== 'combination' && preview.breakdown.length"
            :colors="preview.breakdown"
          />
          <p
            v-if="preview.breakdown.length === 0"
            class="text-sm text-zinc-500"
          >
            {{ preview.contentType === "palette" ? "This palette has no colors yet." : "This combination has no colors yet." }}
          </p>
        </div>
        <div
          v-else
          class="relative mx-5 overflow-hidden rounded-xl"
          :class="specHex(preview.specs) ? 'h-16' : preview.specs?.length ? 'h-48 bg-zinc-100' : 'min-h-72 flex-1 bg-zinc-100'"
        >
          <span
            v-if="specHex(preview.specs)"
            class="block h-full w-full"
            :style="{ backgroundColor: specHex(preview.specs) }"
          />
          <video
            v-else-if="isVideo(preview.contentType, preview.name)"
            class="h-full max-h-[65vh] w-full object-contain"
            :src="preview.src"
            :aria-label="preview.title"
            controls
            playsinline
            autoplay
            muted
          />
          <img
            v-else-if="isImage(preview.contentType, preview.name)"
            class="h-full max-h-[65vh] w-full object-contain"
            :src="preview.src"
            :alt="preview.title"
          >
          <PdfPreview
            v-else-if="isPdfFile(preview.contentType, preview.name)"
            :src="preview.src"
          />
          <span
            v-else-if="preview.swatch"
            class="block h-full min-h-48 w-full"
            :style="{ backgroundColor: preview.swatch }"
          />
          <FileKindMark
            v-else
            :kind="fileKind(preview.name)"
          />
        </div>
        <ul
          v-if="preview.specs?.length"
          class="mx-5 mt-4 space-y-1"
        >
          <li
            v-for="color in preview.specs"
            :key="color.label + color.value"
            class="flex items-center gap-2"
          >
            <span class="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-400">{{ color.label }}</span>
            <span class="min-w-0 flex-1 truncate font-mono text-xs">{{ color.value }}</span>
            <button
              class="rounded-md px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100"
              type="button"
              @click="copyColor('preview-' + color.label, color.value)"
            >
              {{ copiedKey === "preview-" + color.label ? "Copied" : "Copy" }}
            </button>
          </li>
        </ul>
        <ul
          v-if="preview.parts?.length"
          class="mx-5 mt-4 space-y-1"
        >
          <li
            v-for="part in preview.parts"
            :key="part.href"
            class="flex items-center justify-between gap-2 text-sm"
          >
            <span class="min-w-0 truncate">{{ part.label }}</span>
            <button
              class="btn-download"
              type="button"
              @click="part.external ? openExternal(part.href) : beginDownload([{ extension: fileExtension(part.name), href: part.href, name: part.name }])"
            >
              {{ part.external ? "Open link" : downloadExtensionLabel(part.name) }}
            </button>
            <button
              v-if="part.external"
              class="rounded-md px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100"
              type="button"
              @click="copyEmbed(part.href)"
            >
              {{ copiedKey === "embed-" + part.href ? "Copied" : "Copy code" }}
            </button>
          </li>
        </ul>
        <div
          v-if="preview.embed"
          class="px-5 pt-4"
        >
          <p class="break-all rounded-lg bg-zinc-100 px-3 py-2 font-mono text-xs">
            {{ preview.embed }}
          </p>
        </div>
        <div class="flex flex-wrap justify-end gap-2 px-5 py-4">
          <button
            v-if="preview.embed"
            class="btn-download"
            type="button"
            @click="copyColor('embed-preview', preview.embed)"
          >
            {{ copiedKey === "embed-preview" ? "Copied" : "Copy code" }}
          </button>
          <button
            v-else-if="preview.href && preview.contentType !== 'combination'"
            class="btn-download"
            type="button"
            @click="downloadCurrent"
          >
            Download
          </button>
          <button
            v-if="preview.breakdown?.length"
            class="btn-download"
            type="button"
            @click="downloadPreviewSheet"
          >
            Download colors
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

