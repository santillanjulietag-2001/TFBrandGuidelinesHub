<script setup lang="ts">
import { pictureFrameClass } from "../picture-size";

defineProps<{
  src: string;
  alt: string;
  size?: string;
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
    <img
      class="w-full"
      :src="src"
      :alt="alt"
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
</template>
