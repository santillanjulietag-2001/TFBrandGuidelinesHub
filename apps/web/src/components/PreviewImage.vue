<script setup lang="ts">
import { computed, ref, useAttrs, watch } from "vue";
import { isPreviewVideo } from "../file-url";

defineOptions({ inheritAttrs: false });

const props = defineProps<{
  src: string;
  alt: string;
  contentType?: string;
  name?: string;
  controls?: boolean;
}>();

const fallthrough = useAttrs();
const attempt = ref(0);
const shown = computed(() => (attempt.value ? props.src + "&retry=" + attempt.value : props.src));
const video = computed(() => isPreviewVideo(props.contentType ?? "", props.name || props.alt));

watch(() => props.src, () => {
  attempt.value = 0;
});

function retry(): void {
  if (attempt.value >= 5) {
    return;
  }
  const next = attempt.value + 1;
  window.setTimeout(() => {
    if (attempt.value < next) {
      attempt.value = next;
    }
  }, 500 * next);
}
</script>

<template>
  <span
    v-if="video"
    class="relative block h-full w-full overflow-hidden"
    v-bind="fallthrough"
  >
    <video
      class="h-full w-full"
      :class="[fallthrough.class, controls ? '' : 'pointer-events-none']"
      :src="shown"
      :aria-label="alt"
      muted
      playsinline
      preload="metadata"
      :controls="Boolean(controls)"
      :autoplay="Boolean(controls)"
      :tabindex="controls ? undefined : -1"
      @error="retry"
    />
    <span
      v-if="!controls"
      class="pointer-events-none absolute inset-0 grid place-items-center"
    >
      <span class="grid h-8 w-8 place-items-center rounded-full bg-white/90 text-squid shadow">
        <svg
          class="ml-0.5 h-4 w-4"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          <path d="M8 5.5v13l11-6.5-11-6.5Z" />
        </svg>
      </span>
    </span>
  </span>
  <img
    v-else
    v-bind="fallthrough"
    :src="shown"
    :alt="alt"
    loading="lazy"
    decoding="async"
    @error="retry"
  >
</template>
