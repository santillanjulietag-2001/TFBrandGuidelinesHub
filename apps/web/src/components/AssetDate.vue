<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{
  value?: string | number | Date | null;
}>();

const parsed = computed(() => {
  if (props.value === null || props.value === undefined || props.value === "") {
    return null;
  }
  const date = props.value instanceof Date ? props.value : new Date(props.value);
  return Number.isNaN(date.getTime()) ? null : date;
});

const label = computed(() => {
  const date = parsed.value;
  if (!date) {
    return "";
  }
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(date);
});

const iso = computed(() => parsed.value?.toISOString() ?? "");
</script>

<template>
  <time
    v-if="label"
    class="block text-[11px] font-normal leading-4 text-zinc-400"
    :datetime="iso"
    :title="'Created ' + label"
  >Created {{ label }}</time>
</template>
