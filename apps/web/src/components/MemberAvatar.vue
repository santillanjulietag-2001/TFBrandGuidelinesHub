<script setup lang="ts">
import { computed } from "vue";
import { memberColor, memberInitials } from "../members";

const props = defineProps<{ name: string; size?: "sm" | "md" | "lg" }>();

const sizeClass = computed(() => {
  if (props.size === "lg") {
    return "h-14 w-14 text-lg";
  }
  if (props.size === "sm") {
    return "h-6 w-6 text-[10px]";
  }
  return "h-7 w-7 text-xs";
});
</script>

<template>
  <span
    class="grid shrink-0 place-items-center rounded-full font-semibold text-white"
    :class="sizeClass"
    :style="{ backgroundColor: memberColor(name) }"
    aria-hidden="true"
  >
    {{ memberInitials(name) }}
  </span>
</template>
