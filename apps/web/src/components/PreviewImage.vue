<script setup lang="ts">
import { computed, ref, watch } from "vue";

const props = defineProps<{
  src: string;
  alt: string;
}>();

const attempt = ref(0);
const shown = computed(() => (attempt.value ? props.src + "&retry=" + attempt.value : props.src));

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
  <img
    :src="shown"
    :alt="alt"
    loading="lazy"
    decoding="async"
    @error="retry"
  >
</template>
