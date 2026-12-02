<script setup lang="ts">
import { embedCode } from "@tfhub/shared";
import { storeToRefs } from "pinia";
import { computed, inject, nextTick, onBeforeUnmount, onMounted, provide, ref, watch, type Ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api, uploadFile } from "../../api";
import { noteCountMark, type NoteCount } from "../../collaboration";
import AssetDate from "../../components/AssetDate.vue";
import AssetNoteBadge from "../../components/AssetNoteBadge.vue";
import AssetUploadDialog from "../../components/AssetUploadDialog.vue";
import BackButton from "../../components/BackButton.vue";
import LoadingSpinner from "../../components/LoadingSpinner.vue";
import FavoriteButton from "../../components/FavoriteButton.vue";
import FileKindMark from "../../components/FileKindMark.vue";
import FileLayoutToggle from "../../components/FileLayoutToggle.vue";
import NewAssetTile from "../../components/NewAssetTile.vue";
import NoteThread from "../../components/NoteThread.vue";
import PdfPreview from "../../components/PdfPreview.vue";
import PreviewImage from "../../components/PreviewImage.vue";
import PeoplePicker from "../../components/PeoplePicker.vue";
import SimplifiedShares, { type SimplifiedVersion } from "../../components/SimplifiedShares.vue";
import SimplifiedToggle from "../../components/SimplifiedToggle.vue";
import { beginDownload, fileExtension, isPdfFile, openDownload } from "../../download";
import { archivePath, downloadExtensionLabel, packedFilePath, packedFiles, packedLinks, type PackedFile, zipFileName } from "../../pack";
import { presentAssetTypes } from "../../file-kind-tone";
import { inlineFileSrc, isPreviewImage, isPreviewVideo } from "../../file-url";
import { useFileLayout } from "../../file-layout";
import { selectSections } from "../../section-selection";
import { assetByMember, creatorName, sortMembers, type WorkspaceMember } from "../../members";
import { useCategoriesStore, type LibraryCategory } from "../../stores/categories";
import { useSessionStore } from "../../stores/session";
import { createAssetFromFile, type UploadedAsset } from "../../upload-asset";
import LogoGuide from "./LogoGuide.vue";

type AssetFile = { originalName: string; contentType: string; sizeBytes: number } | null;
type ColorValue = { label: string; value: string };
type FontStyle = { id: string; style: string; file: AssetFile };
type PaletteLink = { role: "group"; memberIds: string[] } | { role: "member"; groupId: string } | null;
type CombinationLink = { categoryId: string; id: string; label: string; note: string; colorIds: string[] } | null;
type Asset = {
  id: string;
  name: string;
  status: string;
  featured: boolean;
  includeInSimplified?: boolean;
  categoryId: string | null;
  createdAt: string;
  createdBy?: string;
  creator?: string;
  tags: string[];
  colors: ColorValue[];
  fonts: FontStyle[];
  downloads?: { id: string; name: string; href?: string | null; file: AssetFile }[];
  pack?: boolean;
  file: AssetFile;
  palette?: PaletteLink;
  link?: string | null;
  combination?: CombinationLink;
};

const route = useRoute();
const router = useRouter();
const session = useSessionStore();
const library = useCategoriesStore();
const { categories } = storeToRefs(library);
const assets = ref<Asset[]>([]);
const assetNotes = inject<Ref<Record<string, NoteCount>>>("assetNoteCounts", ref({}));
const members = ref<WorkspaceMember[]>([]);
provide("workspaceMembers", members);
const query = ref("");
const assetType = ref("all");
const subcategory = ref("all");
const sort = ref("folder");
const layout = useFileLayout();
const closedGroups = ref<string[]>([]);
const error = ref("");
const ready = ref(false);
const previewing = ref(false);
const pageEditing = ref(false);
const heading = ref<HTMLElement | null>(null);
const chromeTop = ref(0);
const headingHeight = ref(0);

function measureChrome(): void {
  const header = document.querySelector("header");
  chromeTop.value = header instanceof HTMLElement ? header.offsetHeight : 0;
  headingHeight.value = heading.value?.offsetHeight ?? 0;
}
const copiedKey = ref("");
const selectedAssetIds = ref<string[]>([]);
const assetSelectionAnchor = ref("");
const deletingAssets = ref(false);
const actionProgress = ref("");
const openAsset = ref<Asset | null>(null);
const duplicatingAsset = ref(false);
const uploadChoice = ref(false);
const uploadingFiles = ref(false);
const dialogBusy = ref(false);
const splitting = ref(false);
const paletteInput = ref<HTMLInputElement | null>(null);

const folderId = computed(() => (typeof route.query.folder === "string" ? route.query.folder : ""));
const pageAssetIds = ref<string[]>([]);
const pageSections = ref<{ id: string; title: string; assetIds: string[] }[] | null>(null);
const creatorFilter = computed({
  get(): string {
    return typeof route.query.creator === "string" ? route.query.creator : "all";
  },
  set(value: string) {
    const query = { ...route.query };
    if (value === "all") {
      delete query.creator;
    } else {
      query.creator = value;
    }
    void router.replace({ query });
  },
});
const people = computed(() => sortMembers(members.value, session.user?.id ?? ""));
const backFallback = computed(() => {
  if (folderId.value && (route.name === "library" || route.name === "simplified" || route.name === "drafts")) {
    return { name: String(route.name) };
  }
  return "/library";
});
const foundId = computed(() => (typeof route.query.find === "string" ? route.query.find : ""));
const draftsView = computed(() => route.name === "drafts");
const simplifiedView = computed(() => route.name === "simplified");
const versions = ref<SimplifiedVersion[]>([]);
const legacyToken = ref("");
const versionsReady = ref(false);
const creatingShare = ref(false);
const copiedToken = ref("");
const shareBusy = ref(false);
const simplifiedBusy = ref(false);
const shareError = ref("");
const createdShareUrl = ref("");
const editingVersionId = computed(() => (simplifiedView.value && typeof route.query.version === "string" ? route.query.version : ""));
const editingVersion = computed(() => versions.value.find((version) => version.id === editingVersionId.value) ?? null);
const selectedVersionKey = "tfhub-selected-simplified-version";
const selectedVersionId = ref(sessionStorage.getItem(selectedVersionKey) ?? "");
const blankShare = ref(false);
const selectedVersion = computed(() => versions.value.find((version) => version.id === selectedVersionId.value) ?? null);
const focusedVersion = computed(() => editingVersion.value ?? selectedVersion.value);
const latestVersion = computed(() => versions.value.reduce<SimplifiedVersion | null>((latest, version) => {
  if (!latest || version.createdAt > latest.createdAt) {
    return version;
  }
  return latest;
}, null));
const checkboxVersion = computed(() => selectedVersion.value ?? editingVersion.value ?? latestVersion.value);
const simplifiedIncludedIds = computed(() => {
  if (checkboxVersion.value) {
    return checkboxVersion.value.assetIds;
  }
  return assets.value.flatMap((asset) => (asset.includeInSimplified ? [asset.id] : []));
});
const simplifiedChoices = computed(() => versions.value.map((version) => ({ id: version.id, name: version.name })));
const simplifiedAssetsVisible = computed(() => !simplifiedView.value || Boolean(focusedVersion.value));
let versionWrites = Promise.resolve();

watch(folderId, () => {
  pageAssetIds.value = [];
  pageSections.value = null;
  subcategory.value = "all";
  previewing.value = false;
  openAsset.value = null;
  clearAssetSelection();
  void nextTick(measureChrome);
});

watch([foundId, assets], async ([id]) => {
  if (!id) {
    return;
  }
  previewing.value = false;
  await nextTick();
  const scroll = (): void => {
    document.getElementById("asset-" + id)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  scroll();
  window.setTimeout(scroll, 500);
});

const folderName = computed(() => {
  if (!folderId.value) {
    return "Assets";
  }
  return categories.value.find((category) => category.id === folderId.value)?.name ?? "Assets";
});

const types = computed(() => presentAssetTypes(
  assets.value.flatMap((asset) => (listedHere(asset) ? [fileKind(asset)] : [])),
));

watch(types, (kinds) => {
  if (assetType.value !== "all" && !kinds.includes(assetType.value)) {
    assetType.value = "all";
  }
});

const orderedFolders = computed(() => {
  const roots = categories.value
    .filter((category) => category.parentId === null)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
  const ordered: LibraryCategory[] = [];
  for (const root of roots) {
    ordered.push(root);
    ordered.push(
      ...categories.value
        .filter((category) => category.parentId === root.id)
        .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name)),
    );
  }
  return ordered;
});

const selectedAssets = computed(() => {
  const byId = new Map(assets.value.map((asset) => [asset.id, asset]));
  return selectedAssetIds.value.flatMap((id) => {
    const asset = byId.get(id);
    return asset ? [asset] : [];
  });
});

watch(previewing, (active) => {
  if (active) {
    clearAssetSelection();
  }
});

const stakeholderAssets = computed(() =>
  assets.value
    .filter((asset) => asset.status === "published" && !asset.tags.includes("download") && folderIsPublic(asset.categoryId))
    .sort((left, right) => compareAssets(left, right, "folder")),
);

const stakeholderGroups = computed(() => {
  const groups = groupRows(stakeholderAssets.value, "folder");
  const recommended = stakeholderAssets.value.filter((asset) => asset.featured);
  if (recommended.length === 0) {
    return groups;
  }
  return [{ id: "recommended", label: "Recommended", assets: recommended }, ...groups];
});

const subcategoryChoices = computed(() => {
  const visibleIds = new Set(assets.value.flatMap((asset) => (listedHere(asset) ? [asset.id] : [])));
  const withAssets = (assetIds: string[]) => assetIds.some((id) => visibleIds.has(id));
  if (folderId.value) {
    const sections = pageSections.value ?? (library.outlines[folderId.value] ?? []).map((section) => ({
      id: section.id,
      title: section.title,
      assetIds: section.assetIds ?? [],
    }));
    return sections.flatMap((section) => (
      withAssets(section.assetIds)
        ? [{ id: section.id, label: section.title, assetIds: section.assetIds }]
        : []
    ));
  }
  return orderedFolders.value.flatMap((category) => (library.outlines[category.id] ?? []).flatMap((section) => {
    const assetIds = section.assetIds ?? [];
    return withAssets(assetIds)
      ? [{ id: category.id + ":" + section.id, label: category.name + " / " + section.title, assetIds }]
      : [];
  }));
});

watch(subcategoryChoices, (choices) => {
  if (subcategory.value !== "all" && !choices.some((choice) => choice.id === subcategory.value)) {
    subcategory.value = "all";
  }
});

const visible = computed(() => {
  const needle = query.value.trim().toLowerCase();
  const rows = assets.value.filter((asset) => {
    if (!listedHere(asset)) {
      return false;
    }
    if (assetType.value !== "all" && !matchesType(asset, assetType.value)) {
      return false;
    }
    if (subcategory.value !== "all") {
      const choice = subcategoryChoices.value.find((item) => item.id === subcategory.value);
      if (!choice?.assetIds.includes(asset.id)) {
        return false;
      }
    }
    if (creatorFilter.value !== "all") {
      const member = members.value.find((item) => item.id === creatorFilter.value);
      const matches = member
        ? assetByMember(asset, member)
        : asset.creator === creatorFilter.value || asset.createdBy === creatorFilter.value;
      if (!matches) {
        return false;
      }
    }
    if (!needle) {
      return true;
    }
    const haystack = [asset.name, asset.file?.originalName ?? "", asset.link ?? "", asset.combination?.label ?? "", creatorName(asset, members.value), ...asset.tags].join(" ").toLowerCase();
    return haystack.includes(needle);
  });
  return rows.sort((left, right) => {
    if (previewing.value && left.featured !== right.featured) {
      return left.featured ? -1 : 1;
    }
    return compareAssets(left, right, sort.value);
  });
});

const groups = computed(() => groupRows(visible.value, sort.value));
const shownGroups = computed(() => (simplifiedAssetsVisible.value ? groups.value : []));
const visibleAssetIds = computed(() => groups.value.flatMap((group) => group.assets.map((asset) => asset.id)));
const allVisibleSelected = computed(() =>
  visibleAssetIds.value.length > 0 && visibleAssetIds.value.every((id) => selectedAssetIds.value.includes(id)),
);

watch(visibleAssetIds, (ids) => {
  const live = new Set(ids);
  const next = selectedAssetIds.value.filter((id) => live.has(id));
  if (next.length !== selectedAssetIds.value.length) {
    selectedAssetIds.value = next;
  }
  if (!live.has(assetSelectionAnchor.value)) {
    assetSelectionAnchor.value = next[0] ?? "";
  }
});

const placedCount = computed(() => assets.value.filter((asset) => listedHere(asset)).length);

const offerUpload = computed(() => !previewing.value && !simplifiedView.value);

function matchesType(asset: Asset, type: string): boolean {
  if (type === "TYPE") {
    return asset.fonts.some((font) => font.file) || asset.tags.includes("type");
  }
  if (type === "LINK") {
    return Boolean(asset.link) && !asset.file;
  }
  if (type === "COMBINATION") {
    return Boolean(asset.combination);
  }
  return fileKind(asset) === type;
}

function combinationSwatches(asset: Asset): string[] {
  const refs = asset.combination?.colorIds ?? [];
  const swatches: string[] = [];
  for (const ref of refs) {
    const match = assets.value.find((item) => item.id === ref)
      ?? assets.value.find((item) => item.name.trim().toLowerCase() === ref.trim().toLowerCase());
    const hex = match ? swatchHex(match) : "";
    if (hex && hex !== "#e4e4e7") {
      swatches.push(hex);
    }
  }
  return swatches;
}

function fileKind(asset: Asset): string {
  if (asset.palette?.role === "group") {
    return "PALETTE";
  }
  if (asset.combination) {
    return "COMBINATION";
  }
  if (asset.pack) {
    return "PACK";
  }
  if (!asset.file && asset.link) {
    return "LINK";
  }
  if (!asset.file && asset.fonts.some((font) => font.file)) {
    return "TYPE";
  }
  const fileName = asset.file?.originalName ?? "";
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0 || dot >= fileName.length - 1) {
    return asset.file ? "FILE" : "";
  }
  const extension = fileName.slice(dot + 1).toUpperCase();
  return extension === "JPEG" ? "JPG" : extension;
}

function linkHost(asset: Asset): string {
  if (!asset.link) {
    return "";
  }
  try {
    return new URL(asset.link).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function openExternal(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer");
}

function folderIndex(key: string): number {
  if (key === "none") {
    return orderedFolders.value.length + 1;
  }
  const index = orderedFolders.value.findIndex((category) => category.id === key);
  return index === -1 ? orderedFolders.value.length : index;
}

function folderLabel(id: string): string {
  const category = categories.value.find((item) => item.id === id);
  if (!category) {
    return "No folder";
  }
  const parent = category.parentId
    ? categories.value.find((item) => item.id === category.parentId)
    : undefined;
  return parent ? parent.name + " / " + category.name : category.name;
}

function groupOpen(id: string): boolean {
  return !closedGroups.value.includes(id);
}

function toggleGroup(id: string): void {
  closedGroups.value = groupOpen(id)
    ? [...closedGroups.value, id]
    : closedGroups.value.filter((item) => item !== id);
}

function groupRows(rows: Asset[], mode: string): { id: string; label: string; assets: Asset[] }[] {
  if (mode !== "folder") {
    return [{ id: "all", label: "", assets: rows }];
  }
  const buckets = new Map<string, Asset[]>();
  for (const asset of rows) {
    const key = asset.categoryId ?? "none";
    const bucket = buckets.get(key) ?? [];
    bucket.push(asset);
    buckets.set(key, bucket);
  }
  const keys = [...buckets.keys()].sort((left, right) => folderIndex(left) - folderIndex(right));
  if (keys.length <= 1) {
    return [{ id: "all", label: "", assets: rows }];
  }
  return keys.map((key) => ({
    id: key,
    label: key === "none" ? "No folder" : folderLabel(key),
    assets: buckets.get(key) ?? [],
  }));
}

function folderIsPublic(categoryId: string | null): boolean {
  let current = categoryId;
  while (current) {
    const category = categories.value.find((item) => item.id === current);
    if (!category) {
      return true;
    }
    if (category.visibility === "hidden") {
      return false;
    }
    current = category.parentId;
  }
  return true;
}

function toggleLibraryPreview(): void {
  previewing.value = !previewing.value;
  openAsset.value = null;
}

function listedOnPage(asset: Asset): boolean {
  return pageAssetIds.value.includes(asset.id);
}

function inSimplified(asset: Asset): boolean {
  if (checkboxVersion.value) {
    return checkboxVersion.value.assetIds.includes(asset.id);
  }
  return Boolean(asset.includeInSimplified);
}

function listedHere(asset: Asset): boolean {
  if (asset.tags.includes("download")) {
    return false;
  }
  if (simplifiedView.value) {
    return Boolean(focusedVersion.value?.assetIds.includes(asset.id)) && asset.status !== "archived";
  }
  if (draftsView.value) {
    return asset.status === "draft";
  }
  if (asset.status === "draft") {
    return false;
  }
  return inThisFolder(asset);
}

function inThisFolder(asset: Asset): boolean {
  if (!folderId.value || draftsView.value || simplifiedView.value) {
    return true;
  }
  return insideFolder(asset.categoryId, folderId.value) || listedOnPage(asset);
}

function insideFolder(categoryId: string | null, folder: string): boolean {
  if (!folder) {
    return true;
  }
  let current = categoryId;
  while (current) {
    if (current === folder) {
      return true;
    }
    current = categories.value.find((category) => category.id === current)?.parentId ?? null;
  }
  return false;
}

function compareAssets(left: Asset, right: Asset, mode: string): number {
  if (mode === "folder") {
    const byFolder = folderIndex(left.categoryId ?? "none") - folderIndex(right.categoryId ?? "none");
    if (byFolder !== 0) {
      return byFolder;
    }
  }
  if (mode === "newest") {
    return right.createdAt.localeCompare(left.createdAt);
  }
  if (mode === "size") {
    return (right.file?.sizeBytes ?? 0) - (left.file?.sizeBytes ?? 0);
  }
  return left.name.localeCompare(right.name);
}

async function setCreator(asset: Asset, creator: string): Promise<void> {
  const previous = assets.value;
  assets.value = assets.value.map((item) => (item.id === asset.id ? { ...item, creator } : item));
  if (openAsset.value?.id === asset.id) {
    openAsset.value = { ...openAsset.value, creator };
  }
  try {
    const saved = await api<Asset>("/api/admin/assets/" + asset.id + "/creator", {
      method: "PATCH",
      body: JSON.stringify({ creator }),
    });
    assets.value = assets.value.map((item) => (item.id === saved.id ? { ...item, ...saved } : item));
    if (openAsset.value?.id === saved.id) {
      openAsset.value = { ...openAsset.value, ...saved };
    }
  } catch (caught) {
    assets.value = previous;
    if (openAsset.value?.id === asset.id) {
      openAsset.value = previous.find((item) => item.id === asset.id) ?? openAsset.value;
    }
    error.value = caught instanceof Error ? caught.message : "The creator could not be saved.";
  }
}

const shareableAssets = computed(() =>
  assets.value
    .filter((asset) => asset.status !== "archived" && !asset.tags.includes("download"))
    .map((asset) => ({ id: asset.id, name: asset.name }))
    .sort((left, right) => left.name.localeCompare(right.name)),
);

async function setSimplifiedSelection(includeInSimplified: boolean): Promise<void> {
  if (!includeInSimplified && focusedVersion.value) {
    untickSimplifiedLink(focusedVersion.value, null);
    return;
  }
  const message = focusedVersion.value
    ? "Add every asset in the hub to this link?"
    : includeInSimplified
      ? "Add every asset in the hub to the simplified version?"
      : "Remove every asset from the simplified version?";
  if (!window.confirm(message)) {
    return;
  }
  if (focusedVersion.value) {
    saveVersion(focusedVersion.value.id, { assetIds: shareableAssets.value.map((asset) => asset.id) });
    return;
  }
  const previous = assets.value;
  const previousOpen = openAsset.value;
  simplifiedBusy.value = true;
  error.value = "";
  try {
    const saved = await api<{ ids: string[] }>("/api/admin/simplified", {
      method: "PATCH",
      body: JSON.stringify({ includeInSimplified }),
    });
    const selected = new Set(saved.ids);
    assets.value = assets.value.map((item) => ({ ...item, includeInSimplified: selected.has(item.id) }));
    if (openAsset.value) {
      openAsset.value = { ...openAsset.value, includeInSimplified: selected.has(openAsset.value.id) };
    }
  } catch (caught) {
    assets.value = previous;
    openAsset.value = previousOpen;
    error.value = caught instanceof Error ? caught.message : "The simplified version could not be updated.";
  } finally {
    simplifiedBusy.value = false;
  }
}

function togglePageSimplified(assetId: string, includeInSimplified: boolean): void {
  const asset = assets.value.find((item) => item.id === assetId);
  if (asset) {
    void toggleSimplified(asset, includeInSimplified);
    return;
  }
  if (checkboxVersion.value) {
    const current = checkboxVersion.value.assetIds;
    const next = includeInSimplified
      ? (current.includes(assetId) ? current : [...current, assetId])
      : current.filter((id) => id !== assetId);
    saveVersion(checkboxVersion.value.id, { assetIds: next });
  }
}

async function toggleSimplified(asset: Asset, includeInSimplified: boolean): Promise<void> {
  if (checkboxVersion.value) {
    const current = checkboxVersion.value.assetIds;
    const next = includeInSimplified
      ? current.includes(asset.id) ? current : [...current, asset.id]
      : current.filter((id) => id !== asset.id);
    saveVersion(checkboxVersion.value.id, { assetIds: next });
    return;
  }
  const previous = assets.value;
  assets.value = assets.value.map((item) => (item.id === asset.id ? { ...item, includeInSimplified } : item));
  if (openAsset.value?.id === asset.id) {
    openAsset.value = { ...openAsset.value, includeInSimplified };
  }
  try {
    const saved = await api<Asset>("/api/admin/assets/" + asset.id + "/simplified", {
      method: "PATCH",
      body: JSON.stringify({ includeInSimplified }),
    });
    assets.value = assets.value.map((item) => (item.id === saved.id ? { ...item, ...saved } : item));
    if (openAsset.value?.id === saved.id) {
      openAsset.value = { ...openAsset.value, ...saved };
    }
  } catch (caught) {
    assets.value = previous;
    if (openAsset.value?.id === asset.id) {
      openAsset.value = previous.find((item) => item.id === asset.id) ?? openAsset.value;
    }
    error.value = caught instanceof Error ? caught.message : "The simplified version could not be updated.";
  }
}

async function toggleFavorite(asset: Asset): Promise<void> {
  const next = !asset.featured;
  const previous = assets.value;
  assets.value = assets.value.map((item) => (item.id === asset.id ? { ...item, featured: next } : item));
  if (openAsset.value?.id === asset.id) {
    openAsset.value = { ...openAsset.value, featured: next };
  }
  try {
    const saved = await api<Asset>("/api/admin/assets/" + asset.id + "/featured", {
      method: "PATCH",
      body: JSON.stringify({ featured: next }),
    });
    assets.value = assets.value.map((item) => (item.id === saved.id ? { ...item, ...saved } : item));
  } catch (caught) {
    assets.value = previous;
    error.value = caught instanceof Error ? caught.message : "The favorite could not be saved.";
  }
}

function embedHrefOf(asset: Asset): string {
  if (asset.link) {
    return asset.link;
  }
  const links = packedLinks(asset);
  return links.length > 0 && packedFiles(asset).length === 0 ? links[0]?.href ?? "" : "";
}

function embedSnippetOf(asset: Asset): string {
  const href = embedHrefOf(asset);
  return href ? embedCode(href) : "";
}

function canTake(asset: Asset): boolean {
  return Boolean(asset.file || asset.link || embedHrefOf(asset) || asset.palette?.role === "group" || packedFiles(asset).length);
}

function downloadPacked(asset: Asset, file: PackedFile): void {
  beginDownload([{
    extension: fileExtension(file.originalName),
    href: packedFilePath("admin", asset.id, file),
    name: file.originalName,
  }]);
}

function downloadAsset(asset: Asset): void {
  const href = embedHrefOf(asset);
  if (href) {
    void copyAssetEmbed(asset);
    return;
  }
  if (asset.palette?.role === "group") {
    downloadPaletteSheet(asset);
    return;
  }
  if (packedFiles(asset).length) {
    beginDownload([{
      extension: "ZIP",
      href: archivePath("admin", asset.id),
      name: zipFileName(asset.name),
    }]);
    return;
  }
  if (!asset.file) {
    if (asset.link) {
      openExternal(asset.link);
    }
    return;
  }
  const others = assets.value.flatMap((item) => (item.file
    ? [{ name: item.file.originalName, href: "/api/admin/assets/" + item.id + "/file", sizeBytes: item.file.sizeBytes }]
    : []));
  openDownload(asset.file.originalName, "/api/admin/assets/" + asset.id + "/file", others);
}

function downloadPaletteSheet(asset: Asset): void {
  const members = paletteMembers(asset);
  const lines = [asset.name.trim() || "Palette", ""];
  if (members.length === 0) {
    lines.push("This palette has no colors yet.");
  }
  members.forEach((member, index) => {
    lines.push(member.name.trim() || "Color " + (index + 1));
    const colors = member.colors.filter((color) => color.value.trim());
    if (colors.length === 0) {
      lines.push("No color values yet.");
    } else {
      for (const color of colors) {
        lines.push(color.label.toUpperCase().padEnd(8, " ") + color.value.trim());
      }
    }
    lines.push("");
  });
  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const cleaned = (asset.name.trim() || "Palette").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").slice(0, 80);
  link.href = url;
  link.download = cleaned + ".txt";
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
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

function assetImageSrc(asset: { id: string; file: AssetFile }): string {
  return inlineFileSrc("/api/admin/assets/" + asset.id + "/file", asset.file);
}

function isImage(file: AssetFile): boolean {
  return Boolean(file && isPreviewImage(file.contentType, file.originalName));
}

function isVideo(file: AssetFile): boolean {
  return Boolean(file && isPreviewVideo(file.contentType, file.originalName));
}

function closePreview(): void {
  openAsset.value = null;
}

const savedNotice = computed(() => {
  const saved = route.query.saved;
  if (saved === "draft") {
    return "Saved as a draft. It is in this list.";
  }
  if (saved === "palette") {
    return "Colors saved. The palette is in this list.";
  }
  if (saved === "asset") {
    return "Asset saved. It is in this list.";
  }
  return "";
});

function dismissSaved(): void {
  const next: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(route.query)) {
    if (key === "saved" || value == null) {
      continue;
    }
    if (typeof value === "string") {
      next[key] = value;
      continue;
    }
    const values = value.filter((item): item is string => typeof item === "string");
    if (values.length > 0) {
      next[key] = values;
    }
  }
  void router.replace({ path: route.path, query: next });
}

function editingField(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}

function hasTextSelection(): boolean {
  const selection = window.getSelection();
  return Boolean(selection && !selection.isCollapsed && selection.toString().trim());
}

function onLibraryKey(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    if (savedNotice.value) {
      dismissSaved();
      return;
    }
    const hadDialog = Boolean(openAsset.value || uploadChoice.value);
    closePreview();
    closeUpload();
    if (!hadDialog) {
      clearAssetSelection();
    }
    return;
  }
  if (previewing.value || editingField(event.target) || openAsset.value || uploadChoice.value || selectedAssetIds.value.length === 0) {
    return;
  }
  if (event.key === "Backspace" || event.key === "Delete") {
    event.preventDefault();
    void removeSelectedAssets();
    return;
  }
  if (!event.metaKey && !event.ctrlKey) {
    return;
  }
  const key = event.key.toLowerCase();
  if (key === "c" && !hasTextSelection()) {
    event.preventDefault();
    void copySelectedAssets();
  } else if (key === "d") {
    event.preventDefault();
    void duplicateSelectedAssets();
  }
}

function folderKindOf(id: string): "color" | "" {
  const seen = new Set<string>();
  let current = categories.value.find((category) => category.id === id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    const folder = current.name.trim().toLowerCase();
    if (folder === "color" || folder === "colors" || folder === "colour" || folder === "colours") {
      return "color";
    }
    const parentId = current.parentId;
    current = parentId ? categories.value.find((category) => category.id === parentId) : undefined;
  }
  return "";
}

const inColorSection = computed(() => folderKindOf(folderId.value) === "color");

function startUpload(): void {
  uploadChoice.value = true;
}

function closeUpload(): void {
  if (dialogBusy.value) {
    return;
  }
  uploadChoice.value = false;
}

function startPack(): void {
  uploadChoice.value = false;
  const query: Record<string, string> = { kind: "pack" };
  if (folderId.value) {
    query.folder = folderId.value;
  }
  void router.push({ name: "asset-new", query });
}

function onAssetCreated(saved: UploadedAsset): void {
  assets.value = [saved, ...assets.value.filter((item) => item.id !== saved.id)];
}

function openUploaded(saved: UploadedAsset[]): void {
  const asset = saved[saved.length - 1];
  if (!asset) {
    return;
  }
  void router.push({
    path: "/admin/assets/" + asset.id,
    query: { uploaded: String(saved.length) },
  });
}

async function receiveFiles(list: ArrayLike<File>): Promise<void> {
  const files = Array.from(list);
  if (files.length === 0 || uploadingFiles.value) {
    return;
  }
  uploadingFiles.value = true;
  error.value = "";
  const saved: UploadedAsset[] = [];
  try {
    for (const file of files) {
      const created = await createAssetFromFile(file, {
        categoryId: folderId.value || null,
        status: draftsView.value ? "draft" : "published",
      });
      saved.push(created);
      onAssetCreated(created);
    }
    openUploaded(saved);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The file could not be uploaded.";
  } finally {
    uploadingFiles.value = false;
  }
}

async function reloadAssets(): Promise<void> {
  try {
    assets.value = await api<Asset[]>("/api/admin/assets");
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The library could not be refreshed.";
  }
}

function choosePalette(): void {
  paletteInput.value?.click();
  uploadChoice.value = false;
}

async function onPaletteFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || !folderId.value) {
    return;
  }
  splitting.value = true;
  error.value = "";
  try {
    const saved = await uploadFile<{ palette: { id: string } }>(
      "/api/admin/palettes?categoryId=" + encodeURIComponent(folderId.value),
      file,
    );
    await router.push({ path: "/admin/palettes/" + saved.palette.id, query: { folder: folderId.value } });
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The palette could not be split.";
  } finally {
    splitting.value = false;
  }
}

function paletteMembers(asset: Asset): Asset[] {
  const ids = asset.palette?.role === "group" ? asset.palette.memberIds : [];
  const byId = new Map(assets.value.map((item) => [item.id, item]));
  return ids.flatMap((id) => {
    const member = byId.get(id);
    return member ? [member] : [];
  });
}

function colorSpecs(asset: Asset): ColorValue[] {
  const order = ["hex", "rgb", "cmyk", "pantone", "ral"];
  return asset.colors
    .filter((row) => row.label.trim() && row.value.trim())
    .slice()
    .sort((left, right) => {
      const leftIndex = order.indexOf(left.label.trim().toLowerCase());
      const rightIndex = order.indexOf(right.label.trim().toLowerCase());
      return (leftIndex === -1 ? order.length : leftIndex) - (rightIndex === -1 ? order.length : rightIndex);
    });
}

function swatchHex(asset: Asset): string {
  const hex = asset.colors.find((color) => color.label.toLowerCase() === "hex")?.value.trim() ?? "";
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#e4e4e7";
}

function openCard(asset: Asset): void {
  if (asset.palette?.role === "group") {
    openAsset.value = asset;
  }
}

function openReader(asset: Asset): void {
  if (asset.link && !asset.file) {
    openExternal(asset.link);
    return;
  }
  openAsset.value = asset;
}

function displayName(asset: Asset): string {
  if (asset.palette?.role === "member") {
    return asset.name;
  }
  return asset.file?.originalName ?? asset.name;
}

function blurField(event: Event): void {
  (event.target as HTMLInputElement).blur();
}

function cancelRename(asset: Asset, event: Event): void {
  const input = event.target as HTMLInputElement;
  input.value = displayName(asset);
  input.blur();
}

async function commitName(asset: Asset, event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const next = input.value.trim();
  const current = displayName(asset);
  if (!next || next === current) {
    input.value = current;
    return;
  }
  error.value = "";
  try {
    const saved = await api<Asset>("/api/admin/assets/" + asset.id + "/name", {
      method: "PATCH",
      body: JSON.stringify({ name: next }),
    });
    const index = assets.value.findIndex((item) => item.id === asset.id);
    if (index !== -1) {
      assets.value[index] = { ...assets.value[index], name: saved.name, file: saved.file };
    }
  } catch (caught) {
    input.value = current;
    error.value = caught instanceof Error ? caught.message : "Could not rename the asset.";
  }
}

async function writeClipboard(value: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return;
    }
  } catch {
    // The library can be visible while the document itself is not focused.
  }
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
    throw new Error("Could not copy that value.");
  }
}

async function copyAssetEmbed(asset: Asset): Promise<void> {
  const snippet = embedSnippetOf(asset);
  if (!snippet) {
    return;
  }
  const key = "embed:" + asset.id;
  try {
    await writeClipboard(snippet);
    copiedKey.value = key;
    window.setTimeout(() => {
      if (copiedKey.value === key) {
        copiedKey.value = "";
      }
    }, 1500);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "Could not copy that code.";
  }
}

async function copyColor(assetId: string, color: ColorValue): Promise<void> {
  const key = assetId + ":" + color.label + ":" + color.value;
  try {
    await writeClipboard(color.value);
    copiedKey.value = key;
    window.setTimeout(() => {
      if (copiedKey.value === key) {
        copiedKey.value = "";
      }
    }, 1500);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "Could not copy that value.";
  }
}

function fontExtension(name: string): string {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return extension === "otf" || extension === "ttf" ? "." + extension : "font";
}

function downloadFont(asset: Asset, font: FontStyle): void {
  if (!font.file) {
    return;
  }
  beginDownload([{
    extension: "TTF",
    href: "/api/admin/assets/" + asset.id + "/fonts/" + font.id + "/file",
    name: font.file.originalName,
  }]);
}

function isAssetSelected(id: string): boolean {
  return selectedAssetIds.value.includes(id);
}

function selectionActsOn(asset: Asset): boolean {
  return selectedAssets.value.length > 1 && selectedAssets.value.some((item) => item.id === asset.id);
}

function clearAssetSelection(): void {
  selectedAssetIds.value = [];
  assetSelectionAnchor.value = "";
}

function clearPressed(): void {
  const version = focusedVersion.value;
  const selected = new Set(selectedAssetIds.value);
  if (simplifiedView.value && version && version.assetIds.some((id) => selected.has(id))) {
    untickSimplifiedLink(version, selected);
    return;
  }
  clearAssetSelection();
}

function toggleAssetSelection(id: string, event: MouseEvent): void {
  event.preventDefault();
  const next = selectSections(
    { categoryId: "assets", ids: selectedAssetIds.value, anchorId: assetSelectionAnchor.value },
    "assets",
    id,
    visibleAssetIds.value,
    event.shiftKey,
  );
  selectedAssetIds.value = next.ids;
  assetSelectionAnchor.value = next.anchorId;
}

function selectAllVisibleAssets(): void {
  selectedAssetIds.value = visibleAssetIds.value.slice();
  assetSelectionAnchor.value = selectedAssetIds.value[0] ?? "";
}

function onAssetOpen(asset: Asset, event: MouseEvent): void {
  if (!previewing.value && (event.shiftKey || event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    toggleAssetSelection(asset.id, event);
    return;
  }
  if (previewing.value) {
    openReader(asset);
    return;
  }
  openCard(asset);
}

function assetActionTargets(list: Asset[]): Asset[] {
  const ids = new Set(list.map((asset) => asset.id));
  return list.filter((asset) => {
    const palette = asset.palette;
    return palette?.role !== "member" || !ids.has(palette.groupId);
  });
}

function assetClipboardText(asset: Asset): string {
  const name = displayName(asset);
  const snippet = embedSnippetOf(asset);
  if (snippet) {
    return name + "\n" + snippet;
  }
  if (asset.link) {
    return name + "\n" + asset.link;
  }
  return name;
}

function removalLabel(list: Asset[]): string {
  const asset = list[0];
  if (list.length === 1 && asset) {
    const label = asset.palette?.role === "group" ? displayName(asset) + " and its colors" : displayName(asset);
    return 'Delete "' + label + '"? It leaves the library and stays in Deleted assets, where you can restore it.';
  }
  const colors = list.some((item) => item.palette?.role === "group");
  return "Delete " + list.length + " assets" + (colors ? " and their colors" : "") + "? They leave the library and stay in Deleted assets, where you can restore them.";
}

function dropAssets(ids: Set<string>): void {
  assets.value = assets.value.filter((item) => !ids.has(item.id));
  if (openAsset.value && ids.has(openAsset.value.id)) {
    openAsset.value = null;
  }
}

async function duplicateAssets(list: Asset[]): Promise<void> {
  const targets = assetActionTargets(list);
  if (duplicatingAsset.value || deletingAssets.value || targets.length === 0) {
    return;
  }
  duplicatingAsset.value = true;
  error.value = "";
  const created: Asset[] = [];
  const pending = targets.slice();
  let finished = 0;
  try {
    for (const asset of targets) {
      actionProgress.value = targets.length === 1 ? "Duplicating…" : "Duplicating " + (finished + 1) + " of " + targets.length + "…";
      const result = await api<{ asset: Asset; members: Asset[] }>("/api/admin/assets/" + asset.id + "/duplicate", {
        method: "POST",
      });
      created.push(result.asset, ...result.members);
      pending.shift();
      finished += 1;
    }
    const ids = new Set(created.map((item) => item.id));
    assets.value = [...created, ...assets.value.filter((item) => !ids.has(item.id))];
    openAsset.value = null;
    clearAssetSelection();
  } catch (caught) {
    if (created.length > 0) {
      const ids = new Set(created.map((item) => item.id));
      assets.value = [...created, ...assets.value.filter((item) => !ids.has(item.id))];
    }
    selectedAssetIds.value = pending.map((item) => item.id);
    assetSelectionAnchor.value = pending[0]?.id ?? "";
    error.value = caught instanceof Error ? caught.message : "Could not duplicate the asset.";
  } finally {
    duplicatingAsset.value = false;
    actionProgress.value = "";
  }
}

async function duplicateAsset(asset: Asset): Promise<void> {
  await duplicateAssets([asset]);
}

async function duplicateSelectedAssets(): Promise<void> {
  await duplicateAssets(selectedAssets.value);
}

async function copySelectedAssets(): Promise<void> {
  const list = selectedAssets.value;
  if (list.length === 0) {
    return;
  }
  const key = "assets:selection";
  try {
    await writeClipboard(list.map((asset) => assetClipboardText(asset)).join("\n\n"));
    copiedKey.value = key;
    window.setTimeout(() => {
      if (copiedKey.value === key) {
        copiedKey.value = "";
      }
    }, 1500);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "Could not copy the selection.";
  }
}

async function deleteAssets(list: Asset[]): Promise<void> {
  const targets = assetActionTargets(list);
  if (deletingAssets.value || duplicatingAsset.value || targets.length === 0) {
    return;
  }
  if (!window.confirm(removalLabel(targets))) {
    return;
  }
  deletingAssets.value = true;
  error.value = "";
  let finished = 0;
  try {
    for (const asset of targets) {
      if (!assets.value.some((item) => item.id === asset.id)) {
        finished += 1;
        continue;
      }
      actionProgress.value = targets.length === 1 ? "Deleting…" : "Deleting " + (finished + 1) + " of " + targets.length + "…";
      await api("/api/admin/assets/" + asset.id, { method: "DELETE" });
      const memberIds = asset.palette?.role === "group" ? asset.palette.memberIds : [];
      dropAssets(new Set([asset.id, ...memberIds]));
      finished += 1;
    }
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "Could not delete the asset.";
  } finally {
    deletingAssets.value = false;
    actionProgress.value = "";
  }
}

async function removeAsset(asset: Asset): Promise<void> {
  const chosen = selectedAssets.value;
  const list = chosen.length > 1 && chosen.some((item) => item.id === asset.id) ? chosen : [asset];
  await deleteAssets(list);
}

async function removeSelectedAssets(): Promise<void> {
  await deleteAssets(selectedAssets.value);
}

watch(selectedVersionId, (id) => {
  if (id) {
    sessionStorage.setItem(selectedVersionKey, id);
    return;
  }
  sessionStorage.removeItem(selectedVersionKey);
});

watch([versions, versionsReady], () => {
  if (!versionsReady.value || !selectedVersionId.value) {
    return;
  }
  if (!versions.value.some((version) => version.id === selectedVersionId.value)) {
    selectedVersionId.value = "";
  }
});

watch(simplifiedView, () => {
  void loadVersions();
}, { immediate: true });

async function loadVersions(): Promise<void> {
  try {
    const loaded = await api<{ versions: SimplifiedVersion[]; legacy: { token: string } | null }>("/api/admin/simplified-versions");
    versions.value = loaded.versions;
    legacyToken.value = loaded.legacy?.token ?? "";
    versionsReady.value = true;
  } catch (caught) {
    if (simplifiedView.value) {
      shareError.value = caught instanceof Error ? caught.message : "The share links could not be loaded.";
    }
    versionsReady.value = true;
  }
}

function saveVersion(
  id: string,
  patch: { name?: string; expiresOn?: string; recipients?: { userId: string | null; email: string }[]; assetIds?: string[] },
): void {
  const sentAssets = patch.assetIds ? [...patch.assetIds] : null;
  versions.value = versions.value.map((version) => {
    if (version.id !== id) {
      return version;
    }
    const expiresOn = patch.expiresOn ?? version.expiresOn;
    return {
      ...version,
      name: patch.name ?? version.name,
      expiresOn,
      recipients: patch.recipients
        ? patch.recipients.map((recipient) => ({
          userId: recipient.userId,
          email: recipient.email,
          name: version.recipients.find((item) => item.email === recipient.email)?.name
            ?? propsName(recipient.userId, recipient.email),
        }))
        : version.recipients,
      assetIds: patch.assetIds ?? version.assetIds,
      active: expiresOn >= new Date().toISOString().slice(0, 10),
    };
  });
  versionWrites = versionWrites
    .then(async () => {
      const saved = await api<SimplifiedVersion>("/api/admin/simplified-versions/" + id, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      versions.value = versions.value.map((version) => {
        if (version.id !== saved.id) {
          return version;
        }
        if (sentAssets && version.assetIds.join("\n") !== sentAssets.join("\n")) {
          return { ...saved, assetIds: version.assetIds };
        }
        return saved;
      });
      shareError.value = "";
    })
    .catch((caught: unknown) => {
      shareError.value = caught instanceof Error ? caught.message : "This simplified link could not be saved.";
      return loadVersions();
    });
}

function propsName(userId: string | null, email: string): string {
  return members.value.find((member) => member.id === userId)?.name ?? email;
}

function openShareDialog(): void {
  blankShare.value = false;
  createdShareUrl.value = "";
  shareError.value = "";
  creatingShare.value = true;
}

function openBlankShare(): void {
  openShareDialog();
  blankShare.value = true;
}

async function createVersion(draft: { name: string; expiresOn: string; recipients: { userId: string | null; email: string }[] }): Promise<void> {
  shareBusy.value = true;
  shareError.value = "";
  try {
    const fromScratch = blankShare.value;
    const saved = await api<SimplifiedVersion>("/api/admin/simplified-versions", {
      method: "POST",
      body: JSON.stringify({
        expiresOn: draft.expiresOn,
        recipients: draft.recipients,
        ...(fromScratch ? { assetIds: [] } : {}),
        ...(draft.name ? { name: draft.name } : {}),
      }),
    });
    await loadVersions();
    selectedVersionId.value = saved.id;
    createdShareUrl.value = window.location.origin + "/share/" + saved.token;
  } catch (caught) {
    shareError.value = caught instanceof Error ? caught.message : "The simplified link could not be created.";
  } finally {
    shareBusy.value = false;
  }
}

async function removeVersion(id: string): Promise<void> {
  shareError.value = "";
  const previous = versions.value;
  versions.value = versions.value.filter((version) => version.id !== id);
  if (selectedVersionId.value === id) {
    selectedVersionId.value = "";
  }
  if (editingVersionId.value === id) {
    closeVersion();
  }
  try {
    await api("/api/admin/simplified-versions/" + id, { method: "DELETE" });
  } catch (caught) {
    versions.value = previous;
    shareError.value = caught instanceof Error ? caught.message : "This simplified link could not be stopped.";
  }
}

async function stopLegacyShare(): Promise<void> {
  shareBusy.value = true;
  shareError.value = "";
  try {
    await api("/api/admin/simplified-share", { method: "DELETE" });
    legacyToken.value = "";
  } catch (caught) {
    shareError.value = caught instanceof Error ? caught.message : "Sharing could not be stopped.";
  } finally {
    shareBusy.value = false;
  }
}

function untickSimplifiedLink(version: SimplifiedVersion, drop: Set<string> | null): void {
  const next = drop ? version.assetIds.filter((id) => !drop.has(id)) : [];
  if (drop && next.length === version.assetIds.length) {
    clearAssetSelection();
    return;
  }
  clearAssetSelection();
  if (next.length > 0) {
    saveVersion(version.id, { assetIds: next });
    return;
  }
  const label = version.name.trim() || "This simplified version";
  if (window.confirm(label + " has no assets left. Delete this simplified version completely?")) {
    void removeVersion(version.id);
    return;
  }
  saveVersion(version.id, { assetIds: [] });
}

function selectVersion(id: string): void {
  shareError.value = "";
  selectedVersionId.value = selectedVersionId.value === id ? "" : id;
}

function pickCheckboxVersion(id: string): void {
  if (!versions.value.some((version) => version.id === id)) {
    return;
  }
  shareError.value = "";
  selectedVersionId.value = id;
  if (editingVersionId.value && editingVersionId.value !== id) {
    void router.replace({ name: "simplified", query: { ...route.query, version: id } });
  }
}

function openVersion(id: string): void {
  shareError.value = "";
  selectedVersionId.value = id;
  void router.push({ name: "simplified", query: { ...route.query, version: id } });
}

watch(editingVersionId, (id) => {
  if (id) {
    selectedVersionId.value = id;
  }
});

function closeVersion(): void {
  const query = { ...route.query };
  delete query.version;
  void router.push({ name: "simplified", query });
}

function assetNoteMark(id: string): { label: string; task: boolean } | null {
  return noteCountMark(assetNotes.value[id]);
}

onMounted(async () => {
  window.addEventListener("keydown", onLibraryKey);
  window.addEventListener("resize", measureChrome);
  await nextTick();
  measureChrome();
  try {
    const [assetRows, memberRows] = await Promise.all([
      api<Asset[]>("/api/admin/assets"),
      api<WorkspaceMember[]>("/api/admin/members").catch(() => [] as WorkspaceMember[]),
      library.load(),
    ]);
    assets.value = assetRows;
    members.value = memberRows;
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The library could not be loaded.";
  } finally {
    ready.value = true;
  }
  await nextTick();
  measureChrome();
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onLibraryKey);
  window.removeEventListener("resize", measureChrome);
});
</script>

<template>
  <section
    class="px-5 sm:px-8"
    :class="pageEditing ? 'pb-28' : 'pb-6'"
    :style="{ '--page-sticky-top': (chromeTop + headingHeight) + 'px' }"
  >
    <div
      ref="heading"
      class="sticky z-20 -mx-5 border-b border-zinc-200 bg-zinc-50 px-5 py-4 sm:-mx-8 sm:px-8"
      :style="{ top: chromeTop + 'px' }"
    >
      <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <BackButton
          class="mb-4"
          :fallback="backFallback"
        />
        <h1 class="text-2xl font-semibold tracking-tight">
          {{ editingVersion ? editingVersion.name : simplifiedView ? "Simplified" : draftsView ? "Drafts" : folderName }}
        </h1>
        <p
          v-if="!previewing"
          class="mt-1 text-sm text-zinc-500"
        >
          {{ editingVersion ? "Change the assets, the last day, and the people for this link." : focusedVersion ? "These are the assets attached to this version." : simplifiedView ? "Create a simplified version with +, then click it to see the assets it includes." : draftsView ? "Assets saved before they are published. They stay out of the library until you publish them." : "Your brand's digital home. Upload and maintain all your brand assets in this library." }}
        </p>
      </div>
      <div class="flex gap-2">
        <button
          v-if="!folderId && !draftsView && !simplifiedView"
          class="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
          type="button"
          @click="toggleLibraryPreview"
        >
          {{ previewing ? "Close preview" : "Preview" }}
        </button>
        <button
          v-if="!previewing && !simplifiedView"
          class="whitespace-nowrap rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-60"
          type="button"
          :disabled="splitting || uploadingFiles || dialogBusy"
          @click="startUpload"
        >
          {{ splitting ? "Splitting palette…" : uploadingFiles || dialogBusy ? "Uploading…" : "Upload new asset" }}
        </button>
        <input
          ref="paletteInput"
          class="sr-only"
          type="file"
          accept=".ase,.aco,.gpl,.svg,.png,.jpg,.jpeg,.txt,.css,.json,image/png,image/jpeg,image/svg+xml,text/plain"
          aria-label="Upload a color palette"
          @change="onPaletteFile"
        >
      </div>
      </div>
      <div
        v-if="simplifiedView && focusedVersion"
        class="mt-4 max-w-3xl"
      >
        <div class="mb-3 flex flex-wrap gap-2">
          <button
            class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-60"
            type="button"
            :disabled="simplifiedBusy || shareBusy"
            @click="setSimplifiedSelection(true)"
          >
            {{ simplifiedBusy ? "Updating…" : "Select all assets" }}
          </button>
          <button
            class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-60"
            type="button"
            :disabled="simplifiedBusy || shareBusy"
            @click="setSimplifiedSelection(false)"
          >
            Clear this link
          </button>
        </div>
      </div>
    </div>

    <LoadingSpinner
      v-if="!ready"
      class="min-h-[40vh] justify-center"
      label="Loading the library"
    />

    <div
      v-if="ready && previewing && !folderId"
      class="mt-6 rounded-2xl border border-zinc-200 bg-white p-6 sm:p-10"
    >
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="text-xs font-medium uppercase tracking-wide text-zinc-400">
            What stakeholders see in the library
          </p>
          <h2 class="mt-2 text-3xl font-semibold tracking-tight">
            Assets
          </h2>
        </div>
        <FileLayoutToggle />
      </div>
      <p class="mt-3 max-w-3xl text-sm leading-6 text-zinc-500">
        Published assets in visible folders. Drafts, archived assets, and hidden folders stay out of this view.
      </p>
      <p
        v-if="stakeholderAssets.length === 0"
        class="mt-8 text-sm text-zinc-500"
      >
        Nothing is published for stakeholders yet.
      </p>
      <div
        v-for="group in stakeholderGroups"
        v-else
        :key="group.id"
        class="mt-8"
      >
        <button
          v-if="group.label"
          class="flex items-center gap-2 text-xl font-semibold"
          type="button"
          :aria-expanded="groupOpen('preview:' + group.id)"
          @click="toggleGroup('preview:' + group.id)"
        >
          <span aria-hidden="true">{{ groupOpen('preview:' + group.id) ? "▾" : "▸" }}</span>
          {{ group.label }}
        </button>
        <ul
          v-show="!group.label || groupOpen('preview:' + group.id)"
          class="mt-3"
          :class="layout === 'list' ? 'flex flex-col gap-2' : 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3'"
        >
          <li
            v-for="asset in group.assets"
            :key="asset.id"
          >
            <article
              class="rounded-xl border border-zinc-200"
              :class="layout === 'list' ? 'flex items-center gap-3 p-2' : 'p-3'"
            >
              <button
                class="text-left"
                :class="layout === 'list' ? 'flex min-w-0 flex-1 items-center gap-3' : 'w-full'"
                type="button"
                @click="asset.link && !asset.file ? openExternal(asset.link) : (openAsset = asset)"
              >
                <span
                  class="relative flex items-center justify-center overflow-hidden rounded-lg bg-zinc-100"
                  :class="layout === 'list' ? 'h-14 w-32 shrink-0' : 'h-36'"
                >
                  <PreviewImage
                    v-if="isImage(asset.file)"
                    class="max-w-full object-contain"
                    :class="layout === 'list' ? 'max-h-10' : 'max-h-32'"
                    :src="assetImageSrc(asset)"
                    :alt="displayName(asset)"
                  />
                  <span
                    v-else-if="combinationSwatches(asset).length"
                    class="flex h-full w-full"
                  >
                    <span
                      v-for="(hex, index) in combinationSwatches(asset)"
                      :key="hex + index"
                      class="h-full min-w-0 flex-1"
                      :style="{ backgroundColor: hex }"
                    />
                  </span>
                  <FileKindMark
                    v-else
                    :kind="fileKind(asset) || 'FILE'"
                  />
                </span>
                <span class="min-w-0" :class="layout === 'list' ? '' : 'mt-3 block'">
                  <span class="block truncate text-sm font-medium">{{ displayName(asset) }}</span>
                  <span
                    v-if="asset.featured"
                    class="text-xs font-semibold text-mint"
                  >Recommended</span>
                  <AssetDate :value="asset.createdAt" />
                  <span class="text-xs text-zinc-500">
                    {{ fileKind(asset) || "No file" }}<span v-if="asset.file"> · {{ formatSize(asset.file.sizeBytes) }}</span><span v-else-if="linkHost(asset)"> · {{ linkHost(asset) }}</span><span v-if="creatorName(asset, members)"> · {{ creatorName(asset, members) }}</span>
                  </span>
                </span>
              </button>
              <button
                class="btn-download"
                :class="layout === 'list' ? 'shrink-0' : 'mt-3'"
                type="button"
                :disabled="!canTake(asset)"
                @click="downloadAsset(asset)"
              >
                {{ asset.palette?.role === "group" ? "Download colors" : embedHrefOf(asset) ? (copiedKey === "embed:" + asset.id ? "Copied" : "Copy code") : asset.link && !asset.file ? "Open link" : "Download" }}
              </button>
            </article>
          </li>
        </ul>
      </div>
    </div>

    <LogoGuide
      v-if="ready && folderId"
      :folder-id="folderId"
      :folder-name="folderName"
      :simplified-versions="simplifiedChoices"
      :simplified-version-id="checkboxVersion?.id ?? ''"
      :simplified-asset-ids="simplifiedIncludedIds"
      :simplified-ready="versionsReady"
      @preview="previewing = $event"
      @editing="pageEditing = $event"
      @created="reloadAssets"
      @page-assets="pageAssetIds = $event"
      @page-sections="pageSections = $event"
      @simplified-change="togglePageSimplified"
      @simplified-pick="pickCheckboxVersion"
    />

    <SimplifiedShares
      v-if="ready && simplifiedView && !previewing"
      v-model:creating="creatingShare"
      :versions="versions"
      :legacy-token="legacyToken"
      :members="people"
      :assets="shareableAssets"
      :editing-id="editingVersionId"
      :selected-id="selectedVersionId"
      :blank="blankShare"
      :ready="versionsReady"
      :busy="shareBusy"
      :error="shareError"
      :copied-token="copiedToken"
      :created-url="createdShareUrl"
      @create="createVersion"
      @create-blank="openBlankShare"
      @update="saveVersion"
      @remove="removeVersion"
      @select="selectVersion"
      @open="openVersion"
      @close="closeVersion"
      @stop-legacy="stopLegacyShare"
    />

    <div
      v-if="ready && !previewing && simplifiedAssetsVisible"
      class="mt-6 flex flex-wrap items-center gap-2"
    >
      <label class="min-w-56 flex-1">
        <span class="sr-only">Search assets</span>
        <input
          v-model="query"
          class="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
          placeholder="Search assets"
          type="search"
        >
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
            Asset Type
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
      <label class="text-sm">
        <span class="sr-only">Creator</span>
        <select
          v-model="creatorFilter"
          class="rounded-lg border border-zinc-200 bg-white px-3 py-2"
        >
          <option value="all">
            Creator
          </option>
          <option
            v-for="member in people"
            :key="member.id"
            :value="member.id"
          >
            {{ member.name }}
          </option>
        </select>
      </label>
      <label class="text-sm">
        <span class="sr-only">Subcategory</span>
        <select
          v-model="subcategory"
          class="rounded-lg border border-zinc-200 bg-white px-3 py-2"
        >
          <option value="all">
            Subcategory
          </option>
          <option
            v-for="item in subcategoryChoices"
            :key="item.id"
            :value="item.id"
          >
            {{ item.label }}
          </option>
        </select>
      </label>
      <label class="ml-auto text-sm">
        <span class="sr-only">Sort by</span>
        <select
          v-model="sort"
          class="rounded-lg border border-zinc-200 bg-white px-3 py-2"
        >
          <option value="folder">
            Sort by folder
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
    </div>

    <p
      v-if="error"
      class="mt-6 text-sm text-red-700"
      role="alert"
    >
      {{ error }}
    </p>
    <template v-if="ready && (!previewing || folderId)">
      <div
        :id="folderId ? 'folder-assets' : undefined"
        class="scroll-mt-8"
        :class="previewing ? 'mt-10' : ''"
      >
      <div
        v-if="simplifiedAssetsVisible"
        class="mt-5 flex items-center justify-between gap-3"
      >
        <div>
          <h2
            v-if="previewing"
            class="text-xl font-semibold"
          >
            Assets
          </h2>
          <div
            class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-500"
            :class="previewing ? 'mt-1' : ''"
          >
            <p>
              Showing {{ visible.length }} {{ focusedVersion ? (visible.length === 1 ? "asset in this link" : "assets in this link") : draftsView ? (visible.length === 1 ? "draft" : "drafts") : (visible.length === 1 ? "asset" : "assets") }}
            </p>
            <button
              v-if="!previewing && visible.length"
              class="font-medium text-zinc-700 underline-offset-2 hover:underline"
              type="button"
              @click="allVisibleSelected ? clearAssetSelection() : selectAllVisibleAssets()"
            >
              {{ allVisibleSelected ? "Clear selection" : "Select all" }}
            </button>
          </div>
        </div>
        <FileLayoutToggle />
      </div>
      <div
        v-if="!previewing && selectedAssets.length"
        class="sticky z-10 mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 shadow-sm"
        :style="{ top: (chromeTop + headingHeight + 8) + 'px' }"
        role="toolbar"
        aria-label="Selected assets"
        data-asset-selection
      >
        <span class="text-sm font-medium text-zinc-700">
          {{ actionProgress || (selectedAssets.length + " selected") }}
        </span>
        <span class="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            class="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50"
            type="button"
            title="Copy names and links"
            :disabled="duplicatingAsset || deletingAssets"
            @click="copySelectedAssets"
          >
            {{ copiedKey === "assets:selection" ? "Copied" : "Copy" }}
          </button>
          <button
            class="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50"
            type="button"
            title="Duplicate selected assets"
            :disabled="duplicatingAsset || deletingAssets"
            @click="duplicateSelectedAssets"
          >
            {{ duplicatingAsset ? "Duplicating…" : "Duplicate" }}
          </button>
          <button
            class="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
            type="button"
            title="Delete selected assets"
            :disabled="duplicatingAsset || deletingAssets"
            @click="removeSelectedAssets"
          >
            {{ deletingAssets ? "Deleting…" : "Delete" }}
          </button>
          <button
            class="rounded-lg px-3 py-1.5 text-sm text-zinc-600 hover:bg-zinc-100 disabled:opacity-50"
            type="button"
            :disabled="duplicatingAsset || deletingAssets || shareBusy"
            :title="simplifiedView && focusedVersion ? 'Untick the selected assets from ' + focusedVersion.name : 'Clear selection'"
            @click="clearPressed"
          >
            Clear
          </button>
        </span>
      </div>

    <NewAssetTile
      v-if="offerUpload && placedCount === 0"
      class="mt-8"
      prominent
      :busy="uploadingFiles || dialogBusy"
      :layout="layout"
      @open="startUpload"
      @files="receiveFiles"
    />
    <p
      v-else-if="simplifiedAssetsVisible && !error && visible.length === 0"
      class="mt-8 text-sm text-zinc-500"
    >
      {{ previewing ? "No assets in this folder." : focusedVersion ? "This version has no assets yet. Use Select all assets, or Edit, to attach some." : "No assets match this view." }}
    </p>

    <div
      v-for="(group, groupIndex) in shownGroups"
      v-show="!(offerUpload && placedCount === 0)"
      :key="group.id"
      class="mt-8"
    >
      <button
        v-if="group.label"
        class="flex items-center gap-2 text-sm font-medium text-zinc-500"
        type="button"
        :aria-expanded="groupOpen(group.id)"
        @click="toggleGroup(group.id)"
      >
        <span aria-hidden="true">{{ groupOpen(group.id) ? "▾" : "▸" }}</span>
        {{ group.label }}
      </button>
      <ul
        v-show="!group.label || groupOpen(group.id)"
        class="mt-3"
        :class="layout === 'list' ? 'flex flex-col gap-2' : 'grid grid-cols-[repeat(auto-fill,minmax(220px,240px))] gap-4'"
      >
        <li
          v-if="offerUpload && groupIndex === 0 && placedCount > 0"
          class="flex"
        >
          <NewAssetTile
            :layout="layout"
            :busy="uploadingFiles || dialogBusy"
            @open="startUpload"
            @files="receiveFiles"
          />
        </li>
        <li
          v-for="asset in group.assets"
          :key="asset.id"
        >
          <article
            :id="'asset-' + asset.id"
            class="relative scroll-mt-36 rounded-xl border bg-white shadow-sm"
            :class="[
              layout === 'list' ? 'flex items-start gap-3 p-2' : 'overflow-hidden',
              isAssetSelected(asset.id) ? 'border-squid ring-2 ring-squid' : foundId === asset.id ? 'border-zinc-200 ring-2 ring-mint' : 'border-zinc-200',
            ]"
          >
            <button
              v-if="!previewing"
              class="grid h-5 w-5 place-items-center rounded border shadow-sm"
              :class="[
                isAssetSelected(asset.id) ? 'border-squid bg-squid text-white' : 'border-zinc-300 bg-white',
                layout === 'list' ? 'absolute left-3 top-3 z-10' : 'absolute left-2 top-2 z-10',
              ]"
              type="button"
              role="checkbox"
              :aria-checked="isAssetSelected(asset.id)"
              :aria-label="'Select ' + displayName(asset)"
              title="Select. Shift-click selects a range."
              @mousedown.prevent
              @click.stop="toggleAssetSelection(asset.id, $event)"
            >
              <svg
                v-if="isAssetSelected(asset.id)"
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
            <component
              :is="previewing || asset.palette?.role === 'group' ? 'button' : 'router-link'"
              class="text-left"
              :class="layout === 'list' ? 'shrink-0' : 'block w-full'"
              v-bind="previewing || asset.palette?.role === 'group' ? { type: 'button', 'aria-label': displayName(asset) } : { to: '/admin/assets/' + asset.id }"
              @click="onAssetOpen(asset, $event)"
            >
              <div
                class="relative flex items-center justify-center overflow-hidden bg-zinc-100"
                :class="layout === 'list' ? 'h-14 w-32 shrink-0 rounded-lg' : 'aspect-[4/3]'"
              >
                <span
                  v-if="asset.palette?.role === 'member'"
                  class="h-full w-full"
                  :style="{ backgroundColor: swatchHex(asset) }"
                />
                <PreviewImage
                  v-else-if="isImage(asset.file) || isVideo(asset.file)"
                  class="h-full w-full"
                  :class="layout === 'list' ? 'object-contain' : 'object-cover'"
                  :src="assetImageSrc(asset)"
                  :alt="displayName(asset)"
                  :content-type="asset.file?.contentType"
                  :name="asset.file?.originalName"
                />
                <span
                  v-else-if="asset.palette?.role === 'group' && paletteMembers(asset).length"
                  class="flex h-full w-full"
                >
                  <span
                    v-for="member in paletteMembers(asset)"
                    :key="member.id"
                    class="h-full min-w-0 flex-1"
                    :style="{ backgroundColor: swatchHex(member) }"
                  />
                </span>
                <span
                  v-else-if="combinationSwatches(asset).length"
                  class="flex h-full w-full"
                >
                  <span
                    v-for="(hex, index) in combinationSwatches(asset)"
                    :key="hex + index"
                    class="h-full min-w-0 flex-1"
                    :style="{ backgroundColor: hex }"
                  />
                </span>
                <FileKindMark
                  v-else
                  :kind="fileKind(asset) || 'FILE'"
                />
              </div>
            </component>
            <div :class="layout === 'list' ? 'min-w-0 flex-1 py-1 pr-1' : 'px-3 py-3'">
              <p
                v-if="previewing"
                class="truncate px-1 py-0.5 text-sm text-zinc-800"
              >
                {{ displayName(asset) }}
              </p>
              <p
                v-if="previewing && asset.featured"
                class="px-1 text-xs font-semibold text-mint"
              >
                Recommended
              </p>
              <input
                v-else
                class="w-full truncate rounded border border-transparent px-1 py-0.5 text-sm text-zinc-800 outline-none hover:border-zinc-200 focus:border-zinc-400"
                :value="displayName(asset)"
                :aria-label="'Rename ' + displayName(asset)"
                maxlength="180"
                @keydown.enter.prevent="blurField"
                @keydown.esc="cancelRename(asset, $event)"
                @blur="commitName(asset, $event)"
              >
              <div
                v-if="!previewing && layout !== 'list' && assetNoteMark(asset.id)"
                class="mt-1 flex justify-end px-1"
              >
                <AssetNoteBadge
                  inline
                  :asset-id="asset.id"
                  :label="assetNoteMark(asset.id)?.label ?? ''"
                  :task="assetNoteMark(asset.id)?.task ?? false"
                  :members="members"
                />
              </div>
              <div class="mt-1 flex items-center justify-between gap-2 px-1">
                <div class="min-w-0">
                  <p class="truncate text-xs text-zinc-500">
                    <template v-if="asset.palette?.role === 'group'">
                      Palette · {{ paletteMembers(asset).length }} colors
                    </template>
                    <template v-else-if="asset.palette?.role === 'member'">
                      Color
                    </template>
                    <template v-else>
                      {{ fileKind(asset) || "No file" }}<span v-if="asset.file"> | {{ formatSize(asset.file.sizeBytes) }}</span><span v-else-if="linkHost(asset)"> | {{ linkHost(asset) }}</span>
                    </template>
                  </p>
                  <AssetNoteBadge
                    v-if="!previewing && layout === 'list' && assetNoteMark(asset.id)"
                    inline
                    :asset-id="asset.id"
                    :label="assetNoteMark(asset.id)?.label ?? ''"
                    :task="assetNoteMark(asset.id)?.task ?? false"
                    :members="members"
                  />
                  <AssetDate :value="asset.createdAt" />
                  <PeoplePicker
                    v-if="!previewing"
                    class="mt-2"
                    compact
                    :model-value="asset.creator ?? ''"
                    :members="members"
                    :current-user-id="session.user?.id ?? ''"
                    @update:model-value="setCreator(asset, $event)"
                  />
                </div>
                <div class="flex shrink-0 items-center">
                  <FavoriteButton
                    v-if="!previewing"
                    :active="asset.featured"
                    @toggle="toggleFavorite(asset)"
                  />
                  <router-link
                    v-if="!previewing"
                    class="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                    :to="asset.palette?.role === 'group' ? { path: '/admin/palettes/' + asset.id, query: route.query } : '/admin/assets/' + asset.id"
                    :aria-label="asset.palette?.role === 'group' ? 'Edit colors' : 'Edit'"
                    :title="asset.palette?.role === 'group' ? 'Edit colors' : 'Edit'"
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
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                    </svg>
                  </router-link>
                  <button
                    v-if="!previewing && simplifiedView"
                    class="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                    type="button"
                    :aria-label="focusedVersion ? 'Remove from ' + focusedVersion.name : 'Remove from simplified'"
                    :title="focusedVersion ? 'Remove from ' + focusedVersion.name : 'Remove from simplified'"
                    @click="toggleSimplified(asset, false)"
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
                      <circle
                        cx="12"
                        cy="12"
                        r="9"
                      />
                      <path d="M8 12h8" />
                    </svg>
                  </button>
                  <button
                    v-if="!previewing"
                    class="rounded-md p-1.5 text-zinc-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-40"
                    type="button"
                    :aria-label="selectionActsOn(asset) ? 'Delete selected' : 'Delete'"
                    :title="selectionActsOn(asset) ? 'Delete selected' : 'Delete'"
                    :disabled="deletingAssets || duplicatingAsset"
                    @click="removeAsset(asset)"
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
                      <path d="M3 6h18" />
                      <path d="M8 6V4h8v2" />
                      <path d="M19 6l-1 14H6L5 6" />
                      <path d="M10 11v6" />
                      <path d="M14 11v6" />
                    </svg>
                  </button>
                  <button
                    class="btn-download"
                    type="button"
                    :disabled="!canTake(asset)"
                    @click="downloadAsset(asset)"
                  >
                    {{ asset.palette?.role === "group" ? "Download colors" : embedHrefOf(asset) ? (copiedKey === "embed:" + asset.id ? "Copied" : "Copy code") : asset.link && !asset.file ? "Open link" : "Download" }}
                  </button>
                </div>
              </div>
              <SimplifiedToggle
                v-if="!previewing"
                class="mt-2 px-1"
                :checked="inSimplified(asset)"
                :label="checkboxVersion?.name"
                :versions="versions"
                :version-id="checkboxVersion?.id"
                @change="toggleSimplified(asset, $event)"
                @pick="pickCheckboxVersion"
              />
              <ul
                v-if="asset.colors?.length"
                class="mt-3 space-y-1 border-t border-zinc-100 px-1 pt-3"
              >
                <li
                  v-for="color in asset.colors"
                  :key="color.label + color.value"
                  class="flex items-center gap-1"
                >
                  <span class="w-14 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-400">{{ color.label }}</span>
                  <span
                    class="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-800"
                    :title="color.value"
                  >{{ color.value }}</span>
                  <button
                    class="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                    type="button"
                    :aria-label="'Copy ' + color.label + ' ' + color.value"
                    :title="copiedKey === asset.id + ':' + color.label + ':' + color.value ? 'Copied' : 'Copy ' + color.label"
                    @click="copyColor(asset.id, color)"
                  >
                    <svg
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
                v-if="asset.fonts?.length"
                class="mt-3 space-y-1 border-t border-zinc-100 px-1 pt-3"
              >
                <li
                  v-for="font in asset.fonts"
                  :key="font.id"
                  class="flex items-center justify-between gap-2"
                >
                  <span class="min-w-0 truncate text-xs text-zinc-700">{{ font.style }}</span>
                  <button
                    class="btn-download"
                    type="button"
                    :disabled="!font.file"
                    @click="downloadFont(asset, font)"
                  >
                    {{ font.file ? "Download " + fontExtension(font.file.originalName) : "Download" }}
                  </button>
                </li>
              </ul>
              <ul
                v-if="packedFiles(asset).some((file) => file.kind === 'download')"
                class="mt-3 space-y-1 border-t border-zinc-100 px-1 pt-3"
              >
                <li
                  v-for="file in packedFiles(asset).filter((item) => item.kind === 'download')"
                  :key="file.id"
                  class="flex items-center justify-between gap-2"
                >
                  <span class="min-w-0 truncate text-xs text-zinc-700">{{ file.label }}</span>
                  <button
                    class="btn-download"
                    type="button"
                    @click="downloadPacked(asset, file)"
                  >
                    {{ downloadExtensionLabel(file.originalName) }}
                  </button>
                </li>
              </ul>
            </div>
          </article>
        </li>
      </ul>
    </div>
      </div>
    </template>

    <Teleport to="body">
      <div
        v-if="openAsset"
        class="fixed inset-0 z-50 flex items-end justify-center bg-squid/40 p-4 sm:items-center"
        @click.self="closePreview"
      >
        <div
          class="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-y-auto rounded-2xl bg-white shadow-xl"
          role="dialog"
          aria-modal="true"
          :aria-label="displayName(openAsset)"
        >
          <div class="flex items-start justify-between gap-3 px-5 py-4">
            <div class="min-w-0">
              <h3 class="truncate text-lg font-semibold">
                {{ displayName(openAsset) }}
              </h3>
              <p class="mt-1 text-sm text-zinc-500">
                {{ openAsset.palette?.role === "member" ? "Color" : fileKind(openAsset) || "No file" }}<span v-if="openAsset.file && openAsset.palette?.role !== 'member'"> · {{ formatSize(openAsset.file.sizeBytes) }}</span>
              </p>
              <AssetDate :value="openAsset.createdAt" />
              <SimplifiedToggle
                v-if="!previewing"
                class="mt-2"
                :checked="inSimplified(openAsset)"
                :label="checkboxVersion?.name"
                :versions="versions"
                :version-id="checkboxVersion?.id"
                @change="toggleSimplified(openAsset, $event)"
                @pick="pickCheckboxVersion"
              />
              <PeoplePicker
                v-if="!previewing"
                class="mt-2 max-w-xs"
                compact
                :model-value="openAsset.creator ?? ''"
                :members="members"
                :current-user-id="session.user?.id ?? ''"
                @update:model-value="setCreator(openAsset, $event)"
              />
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
            v-if="openAsset.palette?.role === 'group'"
            class="mx-5 mb-5 flex-1 space-y-3 overflow-auto"
          >
            <p class="text-sm text-zinc-500">
              Each color is its own asset. They stay together because they were uploaded as one palette.
            </p>
            <article
              v-for="member in paletteMembers(openAsset)"
              :key="member.id"
              class="rounded-xl border border-zinc-200 p-3"
            >
              <div class="flex items-start gap-3">
                <span
                  class="h-14 w-14 shrink-0 rounded-lg border border-zinc-200"
                  :style="{ backgroundColor: swatchHex(member) }"
                />
                <div class="min-w-0 flex-1">
                  <div class="flex items-start justify-between gap-2">
                    <h4 class="truncate text-sm font-medium">
                      {{ member.name }}
                    </h4>
                    <SimplifiedToggle
                      v-if="!previewing"
                      :checked="inSimplified(member)"
                      :label="checkboxVersion?.name"
                      :versions="versions"
                      :version-id="checkboxVersion?.id"
                      @change="toggleSimplified(member, $event)"
                      @pick="pickCheckboxVersion"
                    />
                    <AssetDate :value="member.createdAt" />
                    <router-link
                      v-if="!previewing"
                      class="shrink-0 rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                      :to="'/admin/assets/' + member.id"
                      aria-label="Edit"
                      title="Edit"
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
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                      </svg>
                    </router-link>
                  </div>
                  <PeoplePicker
                    v-if="!previewing"
                    class="mt-2"
                    compact
                    :model-value="member.creator ?? ''"
                    :members="members"
                    :current-user-id="session.user?.id ?? ''"
                    @update:model-value="setCreator(member, $event)"
                  />
                  <ul class="mt-2 space-y-1">
                    <li
                      v-for="color in member.colors"
                      :key="color.label + color.value"
                      class="flex items-center gap-2"
                    >
                      <span class="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-400">{{ color.label }}</span>
                      <span class="min-w-0 flex-1 truncate font-mono text-xs">{{ color.value }}</span>
                      <button
                        class="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                        type="button"
                        :aria-label="copiedKey === member.id + ':' + color.label + ':' + color.value ? 'Copied' : 'Copy ' + color.label + ' ' + color.value"
                        :title="copiedKey === member.id + ':' + color.label + ':' + color.value ? 'Copied' : 'Copy ' + color.label"
                        @click="copyColor(member.id, color)"
                      >
                        <svg
                          v-if="copiedKey === member.id + ':' + color.label + ':' + color.value"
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
                    <li
                      v-if="member.colors.length === 0"
                      class="text-xs text-zinc-500"
                    >
                      No color values yet.
                    </li>
                  </ul>
                </div>
              </div>
            </article>
            <p
              v-if="paletteMembers(openAsset).length === 0"
              class="text-sm text-zinc-500"
            >
              This palette has no colors yet.
            </p>
          </div>
          <div
            v-else
            class="relative mx-5 overflow-hidden rounded-xl bg-zinc-100"
            :class="openAsset.file && isPdfFile(openAsset.file.contentType, openAsset.file.originalName)
              ? 'h-[65vh]'
              : isVideo(openAsset.file)
                ? 'flex min-h-72 flex-1 items-center justify-center'
                : colorSpecs(openAsset).length || packedFiles(openAsset).length
                  ? 'flex h-48 items-center justify-center'
                  : 'flex min-h-72 flex-1 items-center justify-center'"
          >
            <PreviewImage
              v-if="isVideo(openAsset.file)"
              class="max-h-[60vh] w-full object-contain"
              :src="assetImageSrc(openAsset)"
              :alt="displayName(openAsset)"
              :content-type="openAsset.file?.contentType"
              :name="openAsset.file?.originalName"
              controls
            />
            <img
              v-else-if="isImage(openAsset.file)"
              class="max-w-full object-contain"
              :class="packedFiles(openAsset).length ? 'max-h-44' : 'max-h-[60vh]'"
              :src="assetImageSrc(openAsset)"
              :alt="displayName(openAsset)"
            >
            <PdfPreview
              v-else-if="openAsset.file && isPdfFile(openAsset.file.contentType, openAsset.file.originalName)"
              :src="assetImageSrc(openAsset)"
            />
            <span
              v-else-if="combinationSwatches(openAsset).length"
              class="flex h-40 w-full"
            >
              <span
                v-for="(hex, index) in combinationSwatches(openAsset)"
                :key="hex + index"
                class="h-full min-w-0 flex-1"
                :style="{ backgroundColor: hex }"
              />
            </span>
            <span
              v-else-if="openAsset.palette?.role === 'member'"
              class="block h-full w-full"
              :style="{ backgroundColor: swatchHex(openAsset) }"
            />
            <FileKindMark
              v-else
              :kind="fileKind(openAsset) || 'FILE'"
            />
          </div>
          <ul
            v-if="openAsset.palette?.role !== 'group' && colorSpecs(openAsset).length"
            class="mx-5 mt-4 space-y-1"
          >
            <li
              v-for="color in colorSpecs(openAsset)"
              :key="color.label + color.value"
              class="flex items-center gap-2"
            >
              <span class="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-400">{{ color.label }}</span>
              <span class="min-w-0 flex-1 truncate font-mono text-xs">{{ color.value }}</span>
              <button
                class="rounded-md px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100"
                type="button"
                @click="copyColor(openAsset.id, color)"
              >
                {{ copiedKey === openAsset.id + ":" + color.label + ":" + color.value ? "Copied" : "Copy" }}
              </button>
            </li>
          </ul>
          <ul
            v-if="openAsset.palette?.role !== 'group' && packedFiles(openAsset).length"
            class="mx-5 mt-4 max-h-40 space-y-1 overflow-auto border-t border-zinc-100 pt-3"
          >
            <li
              v-for="part in packedFiles(openAsset)"
              :key="part.kind + part.id"
              class="flex items-center justify-between gap-2 text-sm"
            >
              <span class="min-w-0 truncate">{{ part.label }}</span>
              <button
                class="btn-download"
                type="button"
                @click="downloadPacked(openAsset, part)"
              >
                {{ downloadExtensionLabel(part.originalName) }}
              </button>
            </li>
          </ul>
          <p
            v-if="error"
            class="px-5 pt-3 text-sm text-red-700"
            role="alert"
          >
            {{ error }}
          </p>
          <div
            v-if="embedSnippetOf(openAsset)"
            class="px-5 pt-4"
          >
            <p class="break-all rounded-lg bg-zinc-100 px-3 py-2 font-mono text-xs">
              {{ embedSnippetOf(openAsset) }}
            </p>
          </div>
          <div class="flex flex-wrap gap-2 px-5 py-4">
            <button
              class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium disabled:opacity-60"
              type="button"
              :disabled="duplicatingAsset"
              @click="duplicateAsset(openAsset)"
            >
              {{ duplicatingAsset ? "Duplicating…" : "Duplicate" }}
            </button>
            <button
              class="rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-700"
              type="button"
              @click="removeAsset(openAsset)"
            >
              Delete
            </button>
            <router-link
              v-if="openAsset.palette?.role === 'group'"
              class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
              :to="{ path: '/admin/palettes/' + openAsset.id, query: route.query }"
            >
              Edit
            </router-link>
            <router-link
              v-else
              class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
              :to="'/admin/assets/' + openAsset.id"
            >
              Edit
            </router-link>
            <button
              class="btn-download"
              type="button"
              :disabled="!openAsset || !canTake(openAsset)"
              @click="openAsset && downloadAsset(openAsset)"
            >
              {{ openAsset.palette?.role === "group" ? "Download colors" : embedSnippetOf(openAsset) ? (copiedKey === "embed:" + openAsset.id ? "Copied" : "Copy code") : openAsset.link && !openAsset.file ? "Open link" : "Download" }}
            </button>
          </div>
          <div
            v-if="!previewing"
            class="border-t border-zinc-200 px-5 py-4"
          >
            <NoteThread
              target-type="asset"
              :target-id="openAsset.id"
              :category-id="openAsset.categoryId ?? ''"
              :highlight-id="typeof route.query.note === 'string' ? route.query.note : ''"
            />
          </div>
        </div>
      </div>
    </Teleport>

    <AssetUploadDialog
      :open="uploadChoice"
      :category-id="folderId || null"
      :status="draftsView ? 'draft' : 'published'"
      :allow-palette="inColorSection"
      @close="closeUpload"
      @busy="dialogBusy = $event"
      @created="onAssetCreated"
      @uploaded="openUploaded"
      @palette="choosePalette"
      @pack="startPack"
    />

    <Teleport to="body">
      <div
        v-if="savedNotice"
        class="fixed inset-0 z-[60] flex items-end justify-center bg-squid/40 p-4 sm:items-center"
        @click.self="dismissSaved"
      >
        <div
          class="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="saved-asset-title"
        >
          <h2
            id="saved-asset-title"
            class="text-lg font-semibold"
          >
            Saved
          </h2>
          <p class="mt-2 text-sm leading-6 text-zinc-600">
            {{ savedNotice }}
          </p>
          <div class="mt-5 flex justify-end">
            <button
              class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid"
              type="button"
              @click="dismissSaved"
            >
              OK
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </section>
</template>
