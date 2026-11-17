<script setup lang="ts">
import { layoutBlocks } from "@tfhub/shared";
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { api } from "../../api";
import ColorCombinationCard from "../../components/ColorCombinationCard.vue";
import FileLayoutToggle from "../../components/FileLayoutToggle.vue";
import ImageLightbox from "../../components/ImageLightbox.vue";
import PdfPreview from "../../components/PdfPreview.vue";
import RichText from "../../components/RichText.vue";
import { isPdfFile, openDownload, type DownloadFile } from "../../download";
import { useFileLayout } from "../../file-layout";
import type { PublicAsset, PublicCatalog } from "./LibraryLayout.vue";
import AssetDate from "../../components/AssetDate.vue";
import FileKindMark from "../../components/FileKindMark.vue";
import PublicAssetCard from "./PublicAssetCard.vue";

type PageFile = {
  id: string;
  assetId?: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  colors: { label: string; value: string }[];
  styles: string[];
};
type PageImage = { id: string; originalName: string; contentType: string };
type Combination = { id: string; label: string; note: string; colorIds: string[] };
type PageSection = {
  id: string;
  title: string;
  kind: "files" | "text" | "combinations";
  body: string;
  images: PageImage[];
  files: PageFile[];
  combinations: Combination[];
};
type PageDocument = { intro: string; sections: PageSection[] };
type ColorSpec = { label: string; value: string };
type Preview = {
  title: string;
  contentType: string;
  src: string;
  name: string;
  href: string;
  colors?: { name: string; hex: string }[];
  specs?: ColorSpec[];
  createdAt?: string;
};

const catalog = inject<PublicCatalog>("publicCatalog");
const route = useRoute();
const layout = useFileLayout();
const page = ref<PageDocument | null>(null);
const pageError = ref("");
const preview = ref<Preview | null>(null);
const gallery = ref<{ images: PageImage[]; index: number } | null>(null);
const copiedKey = ref("");
const pageChrome = ref<HTMLElement | null>(null);
const chromeSentinel = ref<HTMLElement | null>(null);
const chromeTop = ref(0);
const chromeHeight = ref(0);
const chromePinned = ref(false);
const scrollOffset = computed(() => (chromeTop.value + chromeHeight.value + 12) + "px");
let chromeObserver: ResizeObserver | null = null;

const DESIGN_TYPES = [
  "PNG",
  "JPG",
  "SVG",
  "GIF",
  "WEBP",
  "TIFF",
  "PSD",
  "AI",
  "EPS",
  "PDF",
  "INDD",
  "FIG",
  "SKETCH",
  "PPTX",
  "KEY",
  "DOCX",
  "MP4",
  "MOV",
  "OTF",
  "TTF",
  "WOFF",
  "WOFF2",
  "ZIP",
  "TXT",
  "TYPE",
  "LINK",
  "COMBINATION",
];

const folderId = computed(() => (typeof route.params.folderId === "string" ? route.params.folderId : ""));
const simplifiedView = computed(() => route.name === "public-simplified" || route.name === "share-simplified");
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
  assets.value.filter((asset) => !asset.tags.includes("download") && asset.palette?.role !== "member"),
);

const covers = computed(() =>
  categories.value
    .filter((category) => category.parentId === null)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name))
    .map((category) => coverFor(category.id, category.name)),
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

const types = computed(() => {
  const present = new Set(scopeAssets.value.map((asset) => assetKind(asset)).filter((kind) => kind));
  const extras = [...present].filter((kind) => !DESIGN_TYPES.includes(kind)).sort();
  return [...DESIGN_TYPES.filter((kind) => present.has(kind)), ...extras];
});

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
  preview.value = null;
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
  window.addEventListener("keydown", onEscape);
  window.addEventListener("scroll", updatePin, { passive: true });
  void nextTick(bindChrome);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onEscape);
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

async function loadPage(): Promise<void> {
  page.value = null;
  pageError.value = "";
  if (!folderId.value || !folder.value) {
    return;
  }
  try {
    const loaded = await api<{ document: PageDocument | null }>("/api/library/categories/" + folderId.value + "/page");
    page.value = loaded.document;
  } catch (caught) {
    pageError.value = caught instanceof Error ? caught.message : "This page could not be opened.";
  }
}

function onEscape(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    if (gallery.value) {
      gallery.value = null;
      return;
    }
    preview.value = null;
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

function isImage(contentType: string): boolean {
  return contentType === "image/jpeg"
    || contentType === "image/png"
    || contentType === "image/gif"
    || contentType === "image/webp"
    || contentType === "image/svg+xml";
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

function downloads(): DownloadFile[] {
  const fromAssets = assets.value.flatMap((asset) => (asset.file
    ? [{ name: asset.file.originalName, href: assetHref(asset), sizeBytes: asset.file.sizeBytes }]
    : []));
  const fromPage = (page.value?.sections ?? []).flatMap((section) => section.files.map((file) => ({
    name: file.originalName,
    href: pageFileHref(file),
    sizeBytes: file.sizeBytes,
  })));
  return [...fromAssets, ...fromPage];
}

function openExternal(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer");
}

function swatchesOf(asset: PublicAsset): string[] {
  return asset.combination ? resolvedColors(asset.combination).map((color) => color.hex) : [];
}

function openAsset(asset: PublicAsset): void {
  if (asset.link && !asset.file) {
    openExternal(asset.link);
    return;
  }
  if (asset.combination) {
    preview.value = {
      title: asset.name,
      contentType: "combination",
      src: "",
      name: asset.name,
      href: "",
      colors: resolvedColors(asset.combination),
      createdAt: asset.createdAt,
    };
    return;
  }
  if (!asset.file) {
    return;
  }
  preview.value = {
    title: asset.name,
    contentType: asset.file.contentType,
    src: assetHref(asset) + "?inline=1",
    name: asset.file.originalName,
    href: assetHref(asset),
    specs: colorSpecs(asset.colors),
    createdAt: asset.createdAt,
  };
}

function pageAssetDate(file: PageFile): string {
  if (!file.assetId) {
    return "";
  }
  return assets.value.find((item) => item.id === file.assetId)?.createdAt ?? "";
}

function pageLink(file: PageFile): string {
  if (!file.assetId) {
    return "";
  }
  const asset = assets.value.find((item) => item.id === file.assetId);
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
  const link = pageLink(file);
  if (link) {
    openExternal(link);
    return;
  }
  preview.value = {
    title: file.originalName,
    contentType: file.contentType,
    src: pageFileHref(file) + "?inline=1",
    name: file.originalName,
    href: pageFileHref(file),
    specs: fileSpecs(file),
    createdAt: pageAssetDate(file),
  };
}

function colorSpecs(rows: ColorSpec[] | undefined): ColorSpec[] {
  const order = ["hex", "rgb", "cmyk", "pantone"];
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
  const fromAsset = colorSpecs(linked?.colors);
  return fromAsset.length > 0 ? fromAsset : colorSpecs(file.colors);
}

function downloadCurrent(): void {
  if (!preview.value) {
    return;
  }
  openDownload(preview.value.name, preview.value.href, downloads());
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

function coverFor(id: string, name: string): { id: string; name: string; image: string; contain: boolean; swatches: string[] } {
  const rows = listed.value.filter((asset) => insideFolder(asset.categoryId, id));
  const pictures = rows.filter((asset) => isImage(asset.file?.contentType ?? ""));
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
    image: assetHref(picture) + "?inline=1",
    contain,
    swatches: [],
  };
}

function colorName(asset: PublicAsset): string {
  return asset.file?.originalName.replace(/\.[^.]+$/, "").trim() || asset.name.trim();
}

function resolvedColors(combo: Combination): { name: string; hex: string }[] {
  const colors = [];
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
    colors.push({ name: colorName(asset), hex });
  }
  return colors;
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

function assetKind(asset: PublicAsset): string {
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
  return asset.file?.originalName || asset.name;
}

function scrollToAssets(): void {
  document.getElementById("folder-assets")?.scrollIntoView({ behavior: "smooth", block: "start" });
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
    <router-link
      class="mb-8 flex items-center justify-between gap-4 rounded-2xl bg-pea px-5 py-4 text-squid"
      to="/library/simplified"
    >
      <span>
        <span class="block text-lg font-semibold">Simplified</span>
        <span class="mt-1 block text-sm">The short set of brand assets for everyday use.</span>
      </span>
      <span class="shrink-0 text-sm font-bold">Open</span>
    </router-link>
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
        </div>
        <router-link
          v-if="allAssetsView"
          class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid"
          to="/library/simplified"
        >
          Simplified
        </router-link>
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
        v-if="folder && folderSections.length"
        class="mt-4 flex gap-2 overflow-x-auto sm:flex-wrap sm:overflow-visible"
        aria-label="Sections"
      >
        <router-link
          v-for="section in folderSections"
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
    <RichText
      v-if="page?.intro"
      class="mt-4 max-w-3xl text-base leading-7"
      :text="page.intro"
    />
    <article
      v-for="section in page?.sections ?? []"
      :id="'section-' + section.id"
      :key="section.id"
      class="mt-4 scroll-mt-[var(--library-scroll-offset,9rem)] rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6"
    >
      <template
        v-for="block in layoutBlocks(section)"
        :key="block.id"
      >
        <h2
          v-if="block.type === 'title' && section.title"
          class="border-l-4 border-pea pl-3 text-xl font-semibold"
        >
          {{ section.title }}
        </h2>
        <RichText
          v-else-if="block.type === 'text' && block.body"
          class="mt-3 max-w-3xl leading-7 text-zinc-700"
          :text="block.body"
        />
        <div
          v-else-if="block.type === 'assets' && section.files.length"
          class="mt-4 grid gap-3 sm:grid-cols-2"
        >
          <div
            v-for="file in section.files"
            :key="file.id"
            class="rounded-xl border border-zinc-200 p-3"
          >
            <button
              class="w-full text-left"
              type="button"
              @click="openPageFile(file)"
            >
              <span class="relative flex h-36 items-center justify-center overflow-hidden rounded-lg bg-zinc-100">
                <img
                  v-if="isImage(file.contentType)"
                  class="max-h-32 max-w-full object-contain"
                  :src="pageFileHref(file) + '?inline=1'"
                  :alt="file.originalName"
                >
                <FileKindMark
                  v-else
                  :kind="pageLink(file) ? 'LINK' : fileKind(file.originalName)"
                />
              </span>
              <span class="mt-3 block truncate text-sm font-medium">{{ file.originalName }}</span>
              <span class="text-xs text-zinc-500">{{ pageLink(file) ? "LINK · " + linkHost(pageLink(file)) : fileKind(file.originalName) + " · " + formatSize(file.sizeBytes) }}</span>
              <AssetDate :value="pageAssetDate(file)" />
            </button>
            <ul
              v-if="fileSpecs(file).length"
              class="mt-3 space-y-1"
            >
              <li
                v-for="color in fileSpecs(file)"
                :key="color.label + color.value"
                class="flex items-center gap-2"
              >
                <span class="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-400">{{ color.label }}</span>
                <span class="min-w-0 flex-1 truncate font-mono text-xs">{{ color.value }}</span>
                <button
                  class="rounded-md px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100"
                  type="button"
                  @click="copyColor(file.id + color.label, color.value)"
                >
                  {{ copiedKey === file.id + color.label ? "Copied" : "Copy" }}
                </button>
              </li>
            </ul>
            <button
              class="mt-3 rounded-full bg-pea px-3 py-2 text-sm font-bold tracking-tight text-squid"
              type="button"
              @click="pageLink(file) ? openExternal(pageLink(file)) : downloadNamed(file.originalName, pageFileHref(file))"
            >
              {{ pageLink(file) ? "Open link" : "Download" }}
            </button>
          </div>
        </div>
        <div
          v-else-if="block.type === 'pictures' && section.images.length"
          class="mt-4 grid gap-3 sm:grid-cols-2"
        >
          <button
            v-for="(image, index) in section.images"
            :key="image.id"
            class="relative cursor-zoom-in overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 text-left"
            type="button"
            :aria-label="'View ' + image.originalName + ' larger'"
            @click="openPictures(section.images, index)"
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
        <div
          v-else-if="block.type === 'combinations'"
          class="mt-4 grid gap-3 sm:grid-cols-2"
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
                    <img
                      v-if="asset.file && isImage(asset.file.contentType)"
                      class="h-full w-full object-contain"
                      :src="assetHref(asset) + '?inline=1'"
                      :alt="assetLabel(asset)"
                    >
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
                      <template v-else-if="asset.combination">
                        Color combination
                      </template>
                      <template v-else-if="asset.link && !asset.file">
                        LINK | {{ linkHost(asset.link) }}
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
                  class="shrink-0 rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-30"
                  type="button"
                  :disabled="!asset.file && !asset.link"
                  :aria-label="asset.link && !asset.file ? 'Open link' : 'Download'"
                  :title="asset.link && !asset.file ? 'Open link' : 'Download'"
                  @click="asset.link && !asset.file ? openExternal(asset.link) : asset.file && downloadNamed(asset.file.originalName, assetHref(asset))"
                >
                  <svg
                    class="h-4 w-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 3v12" />
                    <path d="m7 10 5 5 5-5" />
                    <path d="M5 21h14" />
                  </svg>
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
                  @download="asset.link && !asset.file ? openExternal(asset.link) : asset.file && downloadNamed(asset.file.originalName, assetHref(asset))"
                />
              </template>
            </li>
          </ul>
        </div>
      </template>
    </div>

    <ImageLightbox
      v-if="gallery"
      :images="gallery.images.map((image) => ({ src: imageUrl(image.id), alt: image.originalName }))"
      :start="gallery.index"
      @close="gallery = null"
    />

    <div
      v-if="preview"
      class="fixed inset-0 z-50 flex items-end justify-center bg-squid/40 p-4 sm:items-center"
      @click.self="preview = null"
    >
      <div
        class="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        :aria-label="preview.title"
      >
        <div class="flex items-start justify-between gap-3 px-5 py-4">
          <div class="min-w-0">
            <h2 class="truncate text-lg font-semibold">
              {{ preview.title }}
            </h2>
            <AssetDate :value="preview.createdAt" />
          </div>
          <button
            class="rounded-lg px-3 py-2 text-sm"
            type="button"
            @click="preview = null"
          >
            Close
          </button>
        </div>
        <div
          class="relative mx-5 overflow-hidden rounded-xl bg-zinc-100"
          :class="preview.specs?.length ? 'h-48' : 'min-h-72 flex-1'"
        >
          <ColorCombinationCard
            v-if="preview.contentType === 'combination'"
            class="m-4"
            :label="preview.title"
            :note="''"
            :colors="preview.colors ?? []"
          />
          <img
            v-else-if="isImage(preview.contentType)"
            class="h-full max-h-[65vh] w-full object-contain"
            :src="preview.src"
            :alt="preview.title"
          >
          <PdfPreview
            v-else-if="isPdfFile(preview.contentType, preview.name)"
            :src="preview.src"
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
        <div class="flex justify-end px-5 py-4">
          <button
            v-if="preview.contentType !== 'combination'"
            class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid"
            type="button"
            @click="downloadCurrent"
          >
            Download
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

