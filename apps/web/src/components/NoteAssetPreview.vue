<script setup lang="ts">
import { computed } from "vue";
import { inlineFileSrc, isPreviewImage, isPreviewVideo } from "../file-url";
import FileKindMark from "./FileKindMark.vue";
import PreviewImage from "./PreviewImage.vue";

const props = defineProps<{
  assetId: string;
  name: string;
  file: { originalName: string; contentType: string; sizeBytes: number } | null;
}>();

const preview = computed(() => {
  const file = props.file;
  return Boolean(file && (isPreviewImage(file.contentType, file.originalName) || isPreviewVideo(file.contentType, file.originalName)));
});

function kind(name: string): string {
  const raw = name.includes(".") ? (name.split(".").pop() ?? "FILE").toUpperCase() : "FILE";
  return raw === "JPEG" ? "JPG" : raw.slice(0, 8) || "FILE";
}
</script>

<template>
  <span class="relative block h-24 w-36 shrink-0 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50">
    <PreviewImage
      v-if="preview && file"
      class="absolute left-1/2 top-1/2 max-h-[calc(100%-1rem)] max-w-[calc(100%-1rem)] -translate-x-1/2 -translate-y-1/2 object-contain"
      :src="inlineFileSrc('/api/admin/assets/' + assetId + '/file', file)"
      :alt="name"
      :content-type="file.contentType"
      :name="file.originalName"
    />
    <FileKindMark
      v-else
      :kind="file ? kind(file.originalName) : 'NO FILE'"
    />
  </span>
</template>
