<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { defaultHomeScreen, type HomeScreenInput } from "@tfhub/shared";
import { api, uploadFile } from "../../api";
import HomeColorPicker from "../../components/HomeColorPicker.vue";
import LoadingSpinner from "../../components/LoadingSpinner.vue";
import HomeScreen from "../../components/HomeScreen.vue";

type HomeCard = HomeScreenInput["cards"][number];
type AdminHome = HomeScreenInput & {
  media: { kind: "image" | "video"; name: string } | null;
  eyebrowImage: { name: string } | null;
};

type ColorAsset = {
  id: string;
  name: string;
  status: string;
  colors: { label: string; value: string }[];
  file: { originalName: string; contentType: string } | null;
  palette: { role: "group" | "member" } | null;
};

type BrandColor = { id: string; name: string; hex: string };
type ImageAsset = { id: string; name: string };

const draft = ref<HomeScreenInput>(structuredClone(defaultHomeScreen));
const media = ref<AdminHome["media"]>(null);
const eyebrowImage = ref<AdminHome["eyebrowImage"]>(null);
const brandColors = ref<BrandColor[]>([]);
const imageAssets = ref<ImageAsset[]>([]);
const picked = ref<File | null>(null);
const pickedUrl = ref("");
const eyebrowFile = ref<File | null>(null);
const eyebrowFileUrl = ref("");
const error = ref("");
const pending = ref(false);
const ready = ref(false);
const picker = ref<HTMLInputElement | null>(null);
const eyebrowPicker = ref<HTMLInputElement | null>(null);

const previewMedia = computed(() => {
  if (picked.value && pickedUrl.value && fileKind(picked.value) === draft.value.background) {
    return pickedUrl.value;
  }
  if (media.value && media.value.kind === draft.value.background) {
    return "/api/home/media";
  }
  return null;
});

const previewEyebrow = computed(() => {
  if (draft.value.eyebrowKind === "image") {
    if (eyebrowFileUrl.value) {
      return eyebrowFileUrl.value;
    }
    if (eyebrowImage.value) {
      return "/api/home/eyebrow";
    }
  }
  if (draft.value.eyebrowKind === "asset" && draft.value.eyebrowAssetId) {
    return "/api/admin/assets/" + draft.value.eyebrowAssetId + "/file?inline=1";
  }
  return null;
});

onMounted(async () => {
  await Promise.all([load(), loadBrandColors()]);
});

onBeforeUnmount(() => {
  clearPick();
  clearEyebrowFile();
});

async function load(): Promise<void> {
  error.value = "";
  try {
    const loaded = await api<AdminHome>("/api/admin/home");
    applyHome(loaded);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The home screen could not be opened.";
  } finally {
    ready.value = true;
  }
}

function applyHome(loaded: AdminHome): void {
  draft.value = {
    eyebrow: loaded.eyebrow,
    eyebrowKind: loaded.eyebrowKind,
    eyebrowAssetId: loaded.eyebrowAssetId,
    title: loaded.title,
    intro: loaded.intro,
    eyebrowColor: loaded.eyebrowColor,
    titleColor: loaded.titleColor,
    introColor: loaded.introColor,
    background: loaded.background,
    color: loaded.color,
    cards: [copyCard(loaded.cards[0], 0), copyCard(loaded.cards[1], 1)],
  };
  media.value = loaded.media;
  eyebrowImage.value = loaded.eyebrowImage;
}

function copyCard(card: HomeCard | undefined, index: number): HomeCard {
  const fallback = defaultHomeScreen.cards[index] ?? defaultHomeScreen.cards[0];
  return {
    title: card?.title || fallback.title,
    body: card?.body || fallback.body,
    button: card?.button || fallback.button,
    titleColor: card?.titleColor || fallback.titleColor,
    bodyColor: card?.bodyColor || fallback.bodyColor,
    buttonColor: card?.buttonColor || fallback.buttonColor,
    buttonFill: card?.buttonFill || fallback.buttonFill,
  };
}

function chooseBackground(kind: HomeScreenInput["background"]): void {
  draft.value.background = kind;
  clearPick();
}

function chooseBrandColor(hex: string): void {
  draft.value.color = hex;
}

function sameColor(hex: string): boolean {
  return draft.value.color.toUpperCase() === hex.toUpperCase();
}

async function loadBrandColors(): Promise<void> {
  try {
    const assets = await api<ColorAsset[]>("/api/admin/assets");
    const byHex = new Map<string, { color: BrandColor; rank: number }>();
    for (const asset of assets) {
      if (asset.status === "archived" || asset.palette?.role === "group") {
        continue;
      }
      const hex = hexOf(asset);
      const name = colorName(asset);
      if (!hex || !name) {
        continue;
      }
      const rank = asset.palette?.role === "member" ? 0 : asset.file ? 2 : 1;
      const current = byHex.get(hex);
      if (current && (current.rank < rank || (current.rank === rank && current.color.name.length <= name.length))) {
        continue;
      }
      byHex.set(hex, { color: { id: asset.id, name, hex }, rank });
    }
    brandColors.value = [...byHex.values()]
      .map((entry) => entry.color)
      .sort((left, right) => left.name.localeCompare(right.name));
    imageAssets.value = assets
      .filter((asset) => asset.status === "published" && pictureFile(asset.file))
      .map((asset) => ({ id: asset.id, name: asset.name }))
      .sort((left, right) => left.name.localeCompare(right.name));
  } catch {
    brandColors.value = [];
    imageAssets.value = [];
  }
}

function hexOf(asset: ColorAsset): string {
  const value = asset.colors.find((row) => row.label.trim().toLowerCase() === "hex")?.value.trim() ?? "";
  const match = value.match(/^#?([0-9a-fA-F]{6})$/);
  return match ? "#" + match[1].toUpperCase() : "";
}

function colorName(asset: ColorAsset): string {
  const fileName = asset.file?.originalName.replace(/\.[^.]+$/, "").trim();
  return fileName || asset.name.trim();
}

function pictureFile(file: ColorAsset["file"]): boolean {
  if (!file) {
    return false;
  }
  const type = file.contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  const extension = file.originalName.split(".").pop()?.toLowerCase() ?? "";
  return type.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(extension);
}

function chooseEyebrow(kind: HomeScreenInput["eyebrowKind"]): void {
  draft.value.eyebrowKind = kind;
  if (kind !== "image") {
    clearEyebrowFile();
  }
}

function chooseEyebrowFile(event: Event): void {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.files?.[0]) {
    return;
  }
  const file = input.files[0];
  input.value = "";
  if (fileKind(file) !== "image") {
    error.value = "Use a PNG, JPG, GIF or WebP image.";
    return;
  }
  clearEyebrowFile();
  eyebrowFile.value = file;
  eyebrowFileUrl.value = URL.createObjectURL(file);
  error.value = "";
}

function clearEyebrowFile(): void {
  if (eyebrowFileUrl.value) {
    URL.revokeObjectURL(eyebrowFileUrl.value);
  }
  eyebrowFile.value = null;
  eyebrowFileUrl.value = "";
}

async function removeEyebrow(): Promise<void> {
  if (!window.confirm("Remove the eyebrow image?")) {
    return;
  }
  pending.value = true;
  error.value = "";
  try {
    const saved = await api<AdminHome>("/api/admin/home/eyebrow", { method: "DELETE" });
    draft.value.eyebrowKind = saved.eyebrowKind;
    eyebrowImage.value = saved.eyebrowImage;
    clearEyebrowFile();
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The eyebrow image could not be removed.";
  } finally {
    pending.value = false;
  }
}

function chooseFile(event: Event): void {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.files?.[0]) {
    return;
  }
  const file = input.files[0];
  input.value = "";
  if (fileKind(file) !== draft.value.background) {
    error.value = draft.value.background === "video"
      ? "Choose an MP4 or WebM video."
      : "Choose a PNG, JPG, GIF or WebP photo.";
    return;
  }
  clearPick();
  picked.value = file;
  pickedUrl.value = URL.createObjectURL(file);
  error.value = "";
}

function clearPick(): void {
  if (pickedUrl.value) {
    URL.revokeObjectURL(pickedUrl.value);
  }
  picked.value = null;
  pickedUrl.value = "";
}

function fileKind(file: File): "image" | "video" | "" {
  if (file.type.startsWith("image/")) {
    return "image";
  }
  if (file.type.startsWith("video/")) {
    return "video";
  }
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp"].includes(extension)) {
    return "image";
  }
  if (extension === "mp4" || extension === "webm") {
    return "video";
  }
  return "";
}

async function save(): Promise<void> {
  pending.value = true;
  error.value = "";
  try {
    if (picked.value) {
      const uploaded = await uploadFile<AdminHome>("/api/admin/home/media", picked.value);
      media.value = uploaded.media;
      clearPick();
    }
    if (eyebrowFile.value) {
      const uploaded = await uploadFile<AdminHome>("/api/admin/home/eyebrow", eyebrowFile.value);
      eyebrowImage.value = uploaded.eyebrowImage;
      draft.value.eyebrowKind = "image";
      clearEyebrowFile();
    }
    const saved = await api<AdminHome>("/api/admin/home", {
      method: "PUT",
      body: JSON.stringify({
        ...draft.value,
        eyebrowAssetId: draft.value.eyebrowAssetId || null,
      }),
    });
    applyHome(saved);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The home screen could not be saved.";
  } finally {
    pending.value = false;
  }
}

async function removeMedia(): Promise<void> {
  if (!window.confirm("Remove the home background file?")) {
    return;
  }
  pending.value = true;
  error.value = "";
  try {
    const saved = await api<AdminHome>("/api/admin/home/media", { method: "DELETE" });
    draft.value.background = saved.background;
    draft.value.color = saved.color;
    media.value = saved.media;
    clearPick();
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The background file could not be removed.";
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <section class="px-5 py-6 sm:px-8">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-3xl font-semibold">
        Home
      </h1>
      <button
        class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
        type="button"
        :disabled="pending || !ready"
        @click="save"
      >
        {{ pending ? "Saving…" : "Save" }}
      </button>
    </div>
    <p class="mt-3 max-w-2xl text-sm leading-6 text-zinc-600">
      This is the first screen people see. The first button opens the admin. The second opens the library.
    </p>
    <p
      v-if="error"
      class="mt-4 text-sm text-red-700"
      role="alert"
    >
      {{ error }}
    </p>
    <LoadingSpinner
      v-if="!ready"
      class="mt-10 min-h-40 justify-center"
      label="Opening the home screen"
    />
    <form
      v-else
      class="mt-6 max-w-3xl space-y-5"
      @submit.prevent="save"
    >
      <div class="block text-sm font-medium">
        <span class="flex flex-wrap items-center justify-between gap-2">
          Eyebrow
          <HomeColorPicker
            v-if="draft.eyebrowKind === 'text'"
            v-model="draft.eyebrowColor"
            label="Eyebrow"
            :brand-colors="brandColors"
          />
        </span>
        <div class="mt-2 flex flex-wrap gap-2">
          <button
            v-for="choice in (['text', 'image', 'asset'] as const)"
            :key="choice"
            class="rounded-full border px-4 py-2 text-sm font-medium"
            :class="draft.eyebrowKind === choice ? 'border-mint bg-mint text-parsnip' : 'border-zinc-300'"
            type="button"
            @click="chooseEyebrow(choice)"
          >
            {{ choice === "text" ? "Text" : choice === "image" ? "Image" : "Asset" }}
          </button>
        </div>
        <input
          v-model="draft.eyebrow"
          class="mt-3 w-full rounded-xl border border-zinc-300 px-3 py-2 font-normal"
          :placeholder="draft.eyebrowKind === 'text' ? '' : 'Name shown if the image is missing'"
          maxlength="40"
          required
        >
        <div
          v-if="draft.eyebrowKind === 'image'"
          class="mt-3"
        >
          <button
            class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
            type="button"
            @click="eyebrowPicker?.click()"
          >
            Choose image
          </button>
          <input
            ref="eyebrowPicker"
            class="hidden"
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            aria-label="Upload an eyebrow image"
            @change="chooseEyebrowFile"
          >
          <p class="mt-2 text-sm font-normal text-zinc-600">
            <template v-if="eyebrowFile">
              {{ eyebrowFile.name }} will be used when you save.
            </template>
            <template v-else-if="eyebrowImage">
              Using {{ eyebrowImage.name }}.
            </template>
            <template v-else>
              Choose a PNG, JPG, GIF or WebP image, up to 20 MB. Until then, the text shows.
            </template>
          </p>
          <button
            v-if="eyebrowImage && !eyebrowFile"
            class="mt-2 text-sm font-normal text-red-700"
            type="button"
            :disabled="pending"
            @click="removeEyebrow"
          >
            Remove image
          </button>
        </div>
        <div
          v-else-if="draft.eyebrowKind === 'asset'"
          class="mt-3"
        >
          <select
            v-model="draft.eyebrowAssetId"
            class="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 font-normal"
            aria-label="Eyebrow asset"
          >
            <option :value="null">
              Choose a published image
            </option>
            <option
              v-for="asset in imageAssets"
              :key="asset.id"
              :value="asset.id"
            >
              {{ asset.name }}
            </option>
          </select>
          <p
            v-if="imageAssets.length === 0"
            class="mt-2 text-sm font-normal text-zinc-600"
          >
            No published images yet. Until you choose one, the text shows.
          </p>
        </div>
      </div>
      <label class="block text-sm font-medium">
        <span class="flex flex-wrap items-center justify-between gap-2">
          Title
          <HomeColorPicker
            v-model="draft.titleColor"
            label="Title"
            :brand-colors="brandColors"
          />
        </span>
        <input
          v-model="draft.title"
          class="mt-2 w-full rounded-xl border border-zinc-300 px-3 py-2 font-normal"
          maxlength="120"
          required
        >
      </label>
      <label class="block text-sm font-medium">
        <span class="flex flex-wrap items-center justify-between gap-2">
          Introduction
          <HomeColorPicker
            v-model="draft.introColor"
            label="Introduction"
            :brand-colors="brandColors"
          />
        </span>
        <textarea
          v-model="draft.intro"
          class="mt-2 h-24 w-full rounded-xl border border-zinc-300 px-3 py-2 font-normal"
          maxlength="400"
          required
        />
      </label>
      <div class="grid gap-4 sm:grid-cols-2">
        <fieldset
          v-for="(card, index) in draft.cards"
          :key="index"
          class="space-y-3 rounded-2xl border border-zinc-200 p-4"
        >
          <legend class="px-1 text-sm font-semibold">
            {{ index === 0 ? "First card" : "Second card" }}
          </legend>
          <label class="block text-sm font-medium">
            <span class="flex flex-wrap items-center justify-between gap-2">
              Title
              <HomeColorPicker
                v-model="card.titleColor"
                :label="(index === 0 ? 'First' : 'Second') + ' card title'"
                :brand-colors="brandColors"
              />
            </span>
            <input
              v-model="card.title"
              class="mt-2 w-full rounded-xl border border-zinc-300 px-3 py-2 font-normal"
              maxlength="80"
              required
            >
          </label>
          <label class="block text-sm font-medium">
            <span class="flex flex-wrap items-center justify-between gap-2">
              Text
              <HomeColorPicker
                v-model="card.bodyColor"
                :label="(index === 0 ? 'First' : 'Second') + ' card text'"
                :brand-colors="brandColors"
              />
            </span>
            <textarea
              v-model="card.body"
              class="mt-2 h-24 w-full rounded-xl border border-zinc-300 px-3 py-2 font-normal"
              maxlength="400"
              required
            />
          </label>
          <label class="block text-sm font-medium">
            <span class="flex flex-wrap items-center justify-between gap-2">
              Button
              <span class="flex flex-wrap items-center gap-2">
                <HomeColorPicker
                  v-model="card.buttonColor"
                  :label="(index === 0 ? 'First' : 'Second') + ' button text'"
                  :brand-colors="brandColors"
                />
                <HomeColorPicker
                  v-model="card.buttonFill"
                  :label="(index === 0 ? 'First' : 'Second') + ' button background'"
                  :brand-colors="brandColors"
                />
              </span>
            </span>
            <input
              v-model="card.button"
              class="mt-2 w-full rounded-xl border border-zinc-300 px-3 py-2 font-normal"
              maxlength="40"
              required
            >
          </label>
        </fieldset>
      </div>
      <fieldset>
        <legend class="text-sm font-medium">
          Background
        </legend>
        <div class="mt-2 flex flex-wrap gap-2">
          <button
            v-for="choice in (['color', 'image', 'video'] as const)"
            :key="choice"
            class="rounded-full border px-4 py-2 text-sm font-medium"
            :class="draft.background === choice ? 'border-mint bg-mint text-parsnip' : 'border-zinc-300'"
            type="button"
            @click="chooseBackground(choice)"
          >
            {{ choice === "color" ? "Color" : choice === "image" ? "Photo" : "Video" }}
          </button>
        </div>
        <div
          v-if="draft.background === 'color'"
          class="mt-3 flex items-center gap-3"
        >
          <input
            v-model="draft.color"
            class="h-10 w-14 cursor-pointer rounded border border-zinc-300 bg-white"
            type="color"
            aria-label="Background color"
          >
          <span class="text-sm text-zinc-600">{{ draft.color.toUpperCase() }}</span>
        </div>
        <div
          v-if="draft.background === 'color' && brandColors.length"
          class="mt-3"
        >
          <p class="text-xs font-medium uppercase tracking-wide text-zinc-400">
            From your assets
          </p>
          <div class="mt-2 flex flex-wrap gap-2">
            <button
              v-for="swatch in brandColors"
              :key="swatch.id"
              class="flex max-w-full items-center gap-2 rounded-full border px-2.5 py-1 text-sm"
              :class="sameColor(swatch.hex) ? 'border-mint bg-mint text-parsnip' : 'border-zinc-300 hover:border-zinc-500'"
              type="button"
              :aria-pressed="sameColor(swatch.hex)"
              :aria-label="'Use ' + swatch.name"
              @click="chooseBrandColor(swatch.hex)"
            >
              <span
                class="h-5 w-8 shrink-0 rounded border border-black/10"
                :style="{ backgroundColor: swatch.hex }"
              />
              <span class="truncate">{{ swatch.name }}</span>
            </button>
          </div>
        </div>
        <div
          v-if="draft.background !== 'color'"
          class="mt-3"
        >
          <button
            class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
            type="button"
            @click="picker?.click()"
          >
            {{ draft.background === "image" ? "Choose photo" : "Choose video" }}
          </button>
          <input
            ref="picker"
            class="hidden"
            type="file"
            :accept="draft.background === 'image' ? 'image/png,image/jpeg,image/gif,image/webp' : 'video/mp4,video/webm'"
            :aria-label="draft.background === 'image' ? 'Upload a photo' : 'Upload a video'"
            @change="chooseFile"
          >
          <p class="mt-2 text-sm text-zinc-600">
            <template v-if="picked">
              {{ picked.name }} will be used when you save.
            </template>
            <template v-else-if="media && media.kind === draft.background">
              Using {{ media.name }}.
            </template>
            <template v-else>
              {{ draft.background === "image" ? "Choose a PNG, JPG, GIF or WebP photo, up to 80 MB." : "Choose an MP4 or WebM video, up to 80 MB." }}
              Until then, the colour shows.
            </template>
          </p>
          <button
            v-if="media && !picked"
            class="mt-2 text-sm text-red-700"
            type="button"
            :disabled="pending"
            @click="removeMedia"
          >
            Remove file
          </button>
        </div>
      </fieldset>
    </form>
    <div
      v-if="ready"
      class="mt-8 overflow-hidden rounded-2xl border border-zinc-200"
    >
      <p class="border-b border-zinc-200 px-4 py-2 text-xs font-medium uppercase tracking-wide text-zinc-500">
        Preview
      </p>
      <HomeScreen
        framed
        :eyebrow="draft.eyebrow"
        :title="draft.title"
        :intro="draft.intro"
        :eyebrow-color="draft.eyebrowColor"
        :eyebrow-url="previewEyebrow"
        :title-color="draft.titleColor"
        :intro-color="draft.introColor"
        :background="previewMedia ? draft.background : 'color'"
        :color="draft.color"
        :media-url="previewMedia"
        :cards="draft.cards"
      />
    </div>
  </section>
</template>
