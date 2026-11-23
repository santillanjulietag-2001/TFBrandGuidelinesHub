<script setup lang="ts">
import { computed } from "vue";
import type { FileGroup } from "../file-groups";

const props = defineProps<{
  groups: FileGroup[];
  modelValue: string;
}>();

const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const selected = computed(() => {
  if (props.groups.some((group) => group.id === props.modelValue)) {
    return props.modelValue;
  }
  return props.groups[0]?.id ?? "";
});
</script>

<template>
  <nav
    v-if="groups.length"
    class="mb-3 flex gap-2 overflow-x-auto"
    aria-label="Asset tabs"
  >
    <button
      v-for="group in groups"
      :key="group.id || 'all'"
      class="shrink-0 rounded-full px-3 py-1 text-sm"
      :class="selected === group.id ? 'bg-pea font-semibold text-squid' : 'text-squid/80 hover:bg-parsnip'"
      type="button"
      @click="emit('update:modelValue', group.id)"
    >
      {{ group.name }}
    </button>
  </nav>
</template>
