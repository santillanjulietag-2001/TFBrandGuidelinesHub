<script setup lang="ts">
import AssetDate from "../../components/AssetDate.vue";
import FileKindMark from "../../components/FileKindMark.vue";
import type { PublicAsset } from "./LibraryLayout.vue";

const props = defineProps<{
  asset: PublicAsset;
  members: PublicAsset[];
  swatches?: string[];
  eyebrow?: string;
}>();

defineEmits<{ open: []; download: [] }>();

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

function imageType(contentType: string): boolean {
  return contentType === "image/jpeg"
    || contentType === "image/png"
    || contentType === "image/gif"
    || contentType === "image/webp"
    || contentType === "image/svg+xml";
}

function caption(asset: PublicAsset): string {
  if (asset.palette?.role === "group") {
    return "Palette";
  }
  if (asset.combination) {
    return "Color combination";
  }
  if (!asset.file && asset.link) {
    return "Link";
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
        <img
          v-if="props.asset.file && imageType(props.asset.file.contentType)"
          class="h-full w-full object-cover"
          :src="'/api/library/assets/' + props.asset.id + '/file?inline=1'"
          :alt="props.asset.name"
        >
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
        class="shrink-0 rounded-full bg-pea px-3 py-1.5 text-xs font-bold tracking-tight text-squid disabled:opacity-40"
        type="button"
        :disabled="!props.asset.file && !props.asset.link"
        @click="$emit('download')"
      >
        {{ props.asset.link && !props.asset.file ? "Open" : "Download" }}
      </button>
    </div>
  </article>
</template>
