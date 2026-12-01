<script setup lang="ts">
import AssetDate from "../../components/AssetDate.vue";
import PreviewImage from "../../components/PreviewImage.vue";
import FileKindMark from "../../components/FileKindMark.vue";
import { inlineFileSrc, isPreviewImage, isPreviewVideo } from "../../file-url";
import { packedFiles, packedLinks } from "../../pack";
import type { PublicAsset } from "./LibraryLayout.vue";

const props = defineProps<{
  asset: PublicAsset;
  members: PublicAsset[];
  swatches?: string[];
  eyebrow?: string;
}>();

defineEmits<{ open: []; download: [] }>();

function embedHref(asset: PublicAsset): string {
  if (asset.link) {
    return asset.link;
  }
  const links = packedLinks(asset);
  return links.length > 0 && packedFiles(asset).length === 0 ? links[0]?.href ?? "" : "";
}

function kindOf(asset: PublicAsset): string {
  if (asset.combination) {
    return "COMBINATION";
  }
  if (!asset.file && asset.link) {
    return "LINK";
  }
  if (!asset.file && asset.fonts.some((font) => font.file)) {
    return "TYPE";
  }
  const name = asset.file?.originalName ?? "";
  const raw = name.includes(".") ? (name.split(".").pop() ?? "FILE").toUpperCase() : "FILE";
  return raw === "JPEG" ? "JPG" : raw.slice(0, 8);
}

function imageType(contentType: string, name = ""): boolean {
  return isPreviewImage(contentType, name);
}

function videoType(contentType: string, name = ""): boolean {
  return isPreviewVideo(contentType, name);
}

function caption(asset: PublicAsset): string {
  if (asset.palette?.role === "group") {
    return "Palette";
  }
  if (asset.palette?.role === "member") {
    return "Color";
  }
  if (asset.combination) {
    return "Color combination";
  }
  if (!asset.file && asset.link) {
    return "Link";
  }
  if (asset.pack) {
    return "Pack";
  }
  if (!asset.file && asset.fonts.some((font) => font.file)) {
    return "Typography";
  }
  return asset.file ? kindOf(asset) : "No file";
}

function swatchHex(asset: PublicAsset): string {
  const value = asset.colors.find((row) => row.label.trim().toLowerCase() === "hex")?.value.trim() ?? "";
  const match = value.match(/^#?([0-9a-fA-F]{6})$/);
  return match ? "#" + match[1] : "#e4e4e7";
}
</script>

<template>
  <article class="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
    <button
      class="block w-full text-left"
      type="button"
      @click="$emit('open')"
    >
      <span class="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-zinc-100">
        <span
          v-if="props.asset.palette?.role === 'member'"
          class="block h-full w-full"
          :style="{ backgroundColor: swatchHex(props.asset) }"
        />
        <PreviewImage
          v-else-if="props.asset.file && (imageType(props.asset.file.contentType, props.asset.file.originalName) || videoType(props.asset.file.contentType, props.asset.file.originalName))"
          class="h-full w-full object-cover"
          :src="inlineFileSrc('/api/library/assets/' + props.asset.id + '/file', props.asset.file)"
          :alt="props.asset.name"
          :content-type="props.asset.file.contentType"
          :name="props.asset.file.originalName"
        />
        <span
          v-else-if="props.swatches?.length"
          class="flex h-full w-full"
        >
          <span
            v-for="(hex, index) in props.swatches"
            :key="hex + index"
            class="h-full min-w-0 flex-1"
            :style="{ backgroundColor: hex }"
          />
        </span>
        <span
          v-else-if="props.members.length"
          class="flex h-full w-full"
        >
          <span
            v-for="member in props.members"
            :key="member.id"
            class="h-full min-w-0 flex-1"
            :style="{ backgroundColor: swatchHex(member) }"
          />
        </span>
        <FileKindMark
          v-else
          :kind="props.asset.link && !props.asset.file ? 'LINK' : props.asset.file ? kindOf(props.asset) : 'FILE'"
        />
      </span>
    </button>
    <div class="flex items-center justify-between gap-2 px-3 py-3">
      <div class="min-w-0">
        <p
          v-if="props.eyebrow"
          class="truncate text-xs text-zinc-400"
        >
          {{ props.eyebrow }}
        </p>
        <p class="truncate text-sm font-medium">
          {{ props.asset.name }}
        </p>
        <p class="text-xs text-zinc-500">
          {{ caption(props.asset) }}
        </p>
        <AssetDate :value="props.asset.createdAt" />
      </div>
      <button
        class="btn-download"
        type="button"
        :disabled="!props.asset.file && !props.asset.link && packedFiles(props.asset).length === 0 && packedLinks(props.asset).length === 0"
        @click="$emit('download')"
      >
        {{ embedHref(props.asset) ? "Copy code" : props.asset.link && !props.asset.file && packedFiles(props.asset).length === 0 || (!props.asset.file && packedFiles(props.asset).length === 0 && packedLinks(props.asset).length) ? "Open" : "Download" }}
      </button>
    </div>
  </article>
</template>
