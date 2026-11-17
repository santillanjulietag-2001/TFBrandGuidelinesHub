<script setup lang="ts">
defineProps<{ checked: boolean }>();
const emit = defineEmits<{ change: [value: boolean] }>();

function onChange(event: Event): void {
  const input = event.target;
  if (input instanceof HTMLInputElement) {
    emit("change", input.checked);
  }
}
</script>

<template>
  <label
    class="inline-flex items-center gap-1.5 text-xs text-zinc-600"
    @click.stop
    @mousedown.stop
  >
    <input
      class="h-3.5 w-3.5 accent-squid"
      type="checkbox"
      :checked="checked"
      aria-label="Include in Simplified Version"
      @change="onChange"
    >
    <span>Simplified</span>
  </label>
</template>
