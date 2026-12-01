<script setup lang="ts">
import { isPreviewVideo } from "../file-url";
import { pictureFrameClass } from "../picture-size";

const props = defineProps<{
  src: string;
  alt: string;
  size?: string;
  contentType?: string;
}>();

const emit = defineEmits<{
  open: [];
}>();
</script>

<template>
  <button
    class="relative cursor-zoom-in overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 text-left"
    :class="pictureFrameClass(size)"
    type="button"
    :aria-label="'View ' + alt + ' larger'"
    @click="emit('open')"
  >
    <video
      v-if="isPreviewVideo(contentType ?? '', alt)"
      class="pointer-events-none aspect-video w-full bg-black object-contain"
      :src="src"
      muted
      playsinline
      preload="metadata"
      tabindex="-1"
    />
    <img
      v-else
      class="w-full"
      :src="src"
      :alt="alt"
    >
    <span
      class="pointer-events-none absolute bottom-2 right-2 grid h-8 w-8 place-items-center rounded-full bg-white/95 text-squid shadow-sm"
      aria-hidden="true"
    >
      <svg
        v-if="isPreviewVideo(props.contentType ?? '', props.alt)"
        class="ml-0.5 h-4 w-4"
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M8 5.5v13l11-6.5-11-6.5Z" />
      </svg>
      <svg
        v-else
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
</template>
