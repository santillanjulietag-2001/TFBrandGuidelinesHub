<script setup lang="ts">
const props = defineProps<{
  checked: boolean;
  label?: string;
}>();
const emit = defineEmits<{ change: [value: boolean] }>();

function onChange(event: Event): void {
  const input = event.target;
  if (input instanceof HTMLInputElement) {
    emit("change", input.checked);
  }
}

function caption(): string {
  const name = props.label?.trim();
  return name || "Simplified";
}
</script>

<template>
  <label
    class="flex min-w-0 max-w-full items-start gap-1.5 text-xs text-zinc-600"
    :title="label ? 'Only ' + caption() + '. Other versions stay as they are.' : undefined"
    @click.stop
    @mousedown.stop
  >
    <input
      class="mt-0.5 h-3.5 w-3.5 shrink-0 accent-squid"
      type="checkbox"
      :checked="checked"
      :aria-label="'Include in ' + caption()"
      @change="onChange"
    >
    <span class="min-w-0 leading-4">{{ caption() }}</span>
  </label>
</template>
