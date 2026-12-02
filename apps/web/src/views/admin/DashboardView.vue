<script setup lang="ts">
import { storeToRefs } from "pinia";
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { api } from "../../api";
import AssetDate from "../../components/AssetDate.vue";
import AssetUploadDialog from "../../components/AssetUploadDialog.vue";
import FavoriteButton from "../../components/FavoriteButton.vue";
import PeoplePicker from "../../components/PeoplePicker.vue";
import SimplifiedToggle from "../../components/SimplifiedToggle.vue";
import FileKindMark from "../../components/FileKindMark.vue";
import PreviewImage from "../../components/PreviewImage.vue";
import FileLayoutToggle from "../../components/FileLayoutToggle.vue";
import LoadingSpinner from "../../components/LoadingSpinner.vue";
import NewAssetTile from "../../components/NewAssetTile.vue";
import { beginDownload, openDownload } from "../../download";
import { archivePath, packedFiles, zipFileName } from "../../pack";
import { presentAssetTypes } from "../../file-kind-tone";
import { inlineFileSrc, isPreviewImage, isPreviewVideo } from "../../file-url";
import { useFileLayout } from "../../file-layout";
import { type WorkspaceMember } from "../../members";
import { useCategoriesStore } from "../../stores/categories";
import { useSessionStore } from "../../stores/session";
import { createAssetFromFile, type UploadedAsset } from "../../upload-asset";

type AssetFile = { originalName: string; contentType: string; sizeBytes: number } | null;
type ColorValue = { label: string; value: string };
type Asset = {
  id: string;
  name: string;
  status: string;
  featured: boolean;
  includeInSimplified?: boolean;
  creator?: string;
  categoryId: string | null;
  createdAt?: string;
  file: AssetFile;
  colors?: ColorValue[];
  tags?: string[];
  fonts?: { id: string; style: string; file: AssetFile }[];
  downloads?: { id: string; name: string; file: AssetFile }[];
  pack?: boolean;
  link?: string | null;
  combination?: { id: string; colorIds?: string[] } | null;
  palette?: { role: "group"; memberIds: string[] } | { role: "member"; groupId: string } | null;
};

const router = useRouter();
const library = useCategoriesStore();
const session = useSessionStore();
const { categories } = storeToRefs(library);
const assets = ref<Asset[]>([]);
const members = ref<WorkspaceMember[]>([]);
const error = ref("");
const ready = ref(false);
const layout = useFileLayout();
const uploadOpen = ref(false);
const uploadingFiles = ref(false);
const dialogBusy = ref(false);
const assetType = ref("all");
const listedAssets = computed(() => assets.value);
const types = computed(() => presentAssetTypes(listedAssets.value.map((asset) => {
  const kind = fileKind(asset);
  return kind === "NO FILE" ? "" : kind;
})));
const visibleAssets = computed(() => listedAssets.value.filter((asset) => assetType.value === "all" || fileKind(asset) === assetType.value));

watch(types, (kinds) => {
  if (assetType.value !== "all" && !kinds.includes(assetType.value)) {
    assetType.value = "all";
  }
});

const statusLabel: Record<string, string> = {
  draft: "Draft",
  published: "Published",
  archived: "Archived",
};

function categoryName(id: string | null): string {
  if (!id) {
    return "No category";
  }
  return categories.value.find((category) => category.id === id)?.name ?? "No category";
}

function swatchHex(asset: Asset): string {
  const hex = asset.colors?.find((color) => color.label.toLowerCase() === "hex")?.value.trim() ?? "";
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "";
}

function combinationSwatches(asset: Asset): string[] {
  const swatches: string[] = [];
  for (const ref of asset.combination?.colorIds ?? []) {
    const match = assets.value.find((item) => item.id === ref)
      ?? assets.value.find((item) => item.name.trim().toLowerCase() === ref.trim().toLowerCase());
    const hex = match ? swatchHex(match) : "";
    if (hex) {
      swatches.push(hex);
    }
  }
  return swatches;
}

function isImage(file: AssetFile): boolean {
  return Boolean(file && isPreviewImage(file.contentType, file.originalName));
}

function isVideo(file: AssetFile): boolean {
  return Boolean(file && isPreviewVideo(file.contentType, file.originalName));
}

function editTo(asset: Asset): string {
  return asset.palette?.role === "group" ? "/admin/palettes/" + asset.id : "/admin/assets/" + asset.id;
}

function editLabel(asset: Asset): string {
  return asset.palette?.role === "group" ? "Edit colors" : "Edit";
}

function canDownload(asset: Asset): boolean {
  return Boolean(asset.file || asset.link || asset.palette?.role === "group" || packedFiles(asset).length);
}

function downloadLabel(asset: Asset): string {
  if (asset.palette?.role === "group") {
    return "Download colors";
  }
  return asset.link && !asset.file ? "Open link" : "Download";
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
  if (!asset.file && asset.fonts?.some((font) => font.file)) {
    return "TYPE";
  }
  const fileName = asset.file?.originalName ?? "";
  const dot = fileName.lastIndexOf(".");
  if (dot > 0 && dot < fileName.length - 1) {
    return fileName.slice(dot + 1).toUpperCase();
  }
  return asset.file ? "FILE" : "NO FILE";
}

async function setCreator(asset: Asset, creator: string): Promise<void> {
  assets.value = assets.value.map((item) => (item.id === asset.id ? { ...item, creator } : item));
  try {
    const saved = await api<Asset>("/api/admin/assets/" + asset.id + "/creator", {
      method: "PATCH",
      body: JSON.stringify({ creator }),
    });
    assets.value = assets.value.map((item) => (item.id === saved.id ? { ...item, ...saved } : item));
  } catch (caught) {
    assets.value = assets.value.map((item) => (item.id === asset.id ? { ...item, creator: asset.creator } : item));
    error.value = caught instanceof Error ? caught.message : "The creator could not be saved.";
  }
}

async function toggleSimplified(asset: Asset, includeInSimplified: boolean): Promise<void> {
  assets.value = assets.value.map((item) => (item.id === asset.id ? { ...item, includeInSimplified } : item));
  try {
    const saved = await api<Asset>("/api/admin/assets/" + asset.id + "/simplified", {
      method: "PATCH",
      body: JSON.stringify({ includeInSimplified }),
    });
    assets.value = assets.value.map((item) => (item.id === saved.id ? { ...item, ...saved } : item));
  } catch (caught) {
    assets.value = assets.value.map((item) => (item.id === asset.id ? { ...item, includeInSimplified: !includeInSimplified } : item));
    error.value = caught instanceof Error ? caught.message : "The simplified version could not be updated.";
  }
}

async function toggleFavorite(asset: Asset): Promise<void> {
  const next = !asset.featured;
  assets.value = assets.value.map((item) => (item.id === asset.id ? { ...item, featured: next } : item));
  try {
    const saved = await api<Asset>("/api/admin/assets/" + asset.id + "/featured", {
      method: "PATCH",
      body: JSON.stringify({ featured: next }),
    });
    assets.value = assets.value.map((item) => (item.id === saved.id ? { ...item, ...saved } : item));
  } catch (caught) {
    assets.value = assets.value.map((item) => (item.id === asset.id ? { ...item, featured: !next } : item));
    error.value = caught instanceof Error ? caught.message : "The favorite could not be saved.";
  }
}

function paletteMembers(asset: Asset): Asset[] {
  const ids = asset.palette?.role === "group" ? asset.palette.memberIds : [];
  return ids.flatMap((id) => {
    const member = assets.value.find((item) => item.id === id);
    return member ? [member] : [];
  });
}

function downloadPalette(asset: Asset): void {
  const lines = [asset.name.trim() || "Palette", ""];
  const members = paletteMembers(asset);
  if (members.length === 0) {
    lines.push("This palette has no colors yet.");
  }
  members.forEach((member, index) => {
    lines.push(member.name.trim() || "Color " + (index + 1));
    const colors = (member.colors ?? []).filter((color) => color.value.trim());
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

function downloadAsset(asset: Asset): void {
  if (asset.palette?.role === "group") {
    downloadPalette(asset);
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
      window.open(asset.link, "_blank", "noopener,noreferrer");
    }
    return;
  }
  const others = assets.value.flatMap((item) => (item.file
    ? [{ name: item.file.originalName, href: "/api/admin/assets/" + item.id + "/file", sizeBytes: item.file.sizeBytes }]
    : []));
  openDownload(asset.file.originalName, "/api/admin/assets/" + asset.id + "/file", others);
}

async function removeAsset(asset: Asset): Promise<void> {
  const label = asset.palette?.role === "group" ? asset.name + " and its colors" : asset.name;
  if (!window.confirm('Delete "' + label + '"? It leaves the library and stays in Deleted assets, where you can restore it.')) {
    return;
  }
  error.value = "";
  try {
    await api("/api/admin/assets/" + asset.id, { method: "DELETE" });
    const memberIds = asset.palette?.role === "group" ? asset.palette.memberIds : [];
    const removed = new Set([asset.id, ...memberIds]);
    assets.value = assets.value.filter((item) => !removed.has(item.id));
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "Could not delete the asset.";
  }
}

function closeUpload(): void {
  if (dialogBusy.value) {
    return;
  }
  uploadOpen.value = false;
}

function startPack(): void {
  uploadOpen.value = false;
  void router.push({ name: "asset-new", query: { kind: "pack" } });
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
      const created = await createAssetFromFile(file, { categoryId: null, status: "published" });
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

onMounted(async () => {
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
});
</script>

<template>
  <section class="px-5 py-6 sm:px-8">
    <h1 class="text-3xl font-medium tracking-tight">
      TheFork
    </h1>
    <p class="mt-3 max-w-2xl text-stone-600">
      Add an asset for each logo, document, or other brand file. Then attach the file and choose a category.
    </p>
    <div class="mt-8 flex flex-wrap gap-3">
      <router-link
        class="rounded-full bg-pea px-5 py-2.5 text-sm font-bold tracking-tight text-squid"
        to="/admin/assets/new"
      >
        Add an asset
      </router-link>
      <router-link
        class="rounded-full border border-stone-300 px-5 py-2.5 text-sm font-medium"
        to="/admin/categories"
      >
        Organize categories
      </router-link>
    </div>
    <p
      v-if="error"
      class="mt-6 text-sm text-red-700"
      role="alert"
    >
      {{ error }}
    </p>

    <div class="mt-10 flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-xl font-medium">
        Assets
      </h2>
      <div class="flex items-center gap-2">
        <label
          v-if="types.length"
          class="text-sm"
        >
          <span class="sr-only">Asset type</span>
          <select
            v-model="assetType"
            class="rounded-lg border border-stone-300 bg-white px-3 py-2"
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
        <FileLayoutToggle />
      </div>
    </div>
    <LoadingSpinner
      v-if="!ready"
      class="mt-10 min-h-40 justify-center"
      label="Loading assets"
    />
    <ul
      v-else
      class="mt-4"
      :class="layout === 'list' ? 'flex flex-col gap-2' : 'grid grid-cols-[repeat(auto-fill,minmax(220px,240px))] gap-4'"
    >
      <li
        class="flex"
        :class="visibleAssets.length === 0 && layout === 'grid' ? 'col-span-full' : ''"
      >
        <NewAssetTile
          tone="stone"
          :prominent="visibleAssets.length === 0"
          :layout="layout"
          :busy="uploadingFiles || dialogBusy"
          @open="uploadOpen = true"
          @files="receiveFiles"
        />
      </li>
      <li
        v-for="asset in visibleAssets"
        :key="asset.id"
      >
        <article
          class="rounded-2xl border border-stone-200 bg-white"
          :class="layout === 'list' ? 'flex items-center gap-3 p-2' : 'overflow-hidden'"
        >
          <router-link
            class="relative flex items-center justify-center overflow-hidden bg-zinc-100"
            :class="layout === 'list' ? 'h-14 w-32 shrink-0 overflow-hidden rounded-lg' : 'aspect-[4/3]'"
            :to="editTo(asset)"
            :aria-label="'Open ' + asset.name"
          >
            <span
              v-if="asset.palette?.role === 'member' && swatchHex(asset)"
              class="h-full w-full"
              :style="{ backgroundColor: swatchHex(asset) }"
            />
            <PreviewImage
              v-else-if="isImage(asset.file) || isVideo(asset.file)"
              class="h-full w-full object-contain"
              :src="inlineFileSrc('/api/admin/assets/' + asset.id + '/file', asset.file)"
              :alt="asset.name"
              :content-type="asset.file?.contentType"
              :name="asset.file?.originalName"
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
              :kind="fileKind(asset)"
            />
          </router-link>
          <div :class="layout === 'list' ? 'flex min-w-0 flex-1 items-center justify-between gap-2 py-1 pr-1' : 'px-3 py-3'">
            <router-link
              class="min-w-0"
              :class="layout === 'list' ? '' : 'block'"
              :to="editTo(asset)"
            >
              <span class="block truncate text-base font-medium">{{ asset.name }}</span>
              <AssetDate :value="asset.createdAt" />
              <span class="mt-1 block truncate text-sm text-stone-500">
                {{ categoryName(asset.categoryId) }}
                · {{ statusLabel[asset.status] ?? asset.status }}
              </span>
            </router-link>
            <PeoplePicker
              class="mt-2"
              compact
              :model-value="asset.creator ?? ''"
              :members="members"
              :current-user-id="session.user?.id ?? ''"
              @update:model-value="setCreator(asset, $event)"
            />
            <div
              class="flex shrink-0 items-center"
              :class="layout === 'list' ? '' : 'mt-2'"
            >
              <SimplifiedToggle
                :checked="Boolean(asset.includeInSimplified)"
                @change="toggleSimplified(asset, $event)"
              />
              <FavoriteButton
                :active="asset.featured"
                @toggle="toggleFavorite(asset)"
              />
              <router-link
                class="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                :to="editTo(asset)"
                :aria-label="editLabel(asset)"
                :title="editLabel(asset)"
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
                class="rounded-md p-1.5 text-zinc-500 hover:bg-red-50 hover:text-red-700"
                type="button"
                aria-label="Delete"
                title="Delete"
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
                :disabled="!canDownload(asset)"
                @click="downloadAsset(asset)"
              >
                {{ downloadLabel(asset) }}
              </button>
            </div>
          </div>
        </article>
      </li>
    </ul>
    <AssetUploadDialog
      :open="uploadOpen"
      :category-id="null"
      status="published"
      @close="closeUpload"
      @busy="dialogBusy = $event"
      @created="onAssetCreated"
      @uploaded="openUploaded"
      @pack="startPack"
    />
  </section>
</template>
