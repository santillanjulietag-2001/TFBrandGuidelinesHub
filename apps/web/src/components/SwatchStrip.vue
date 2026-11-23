<script setup lang="ts">
defineProps<{ colors: string[] }>();
</script>

<template>
  <span class="flex h-full w-full">
    <span
      v-for="(hex, index) in colors"
      :key="hex + '-' + index"
      class="h-full min-w-0 flex-1"
      :style="{ backgroundColor: hex }"
    />
  </span>
</template>
