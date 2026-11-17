<script setup lang="ts">
import { ref } from "vue";

const props = defineProps<{ row?: boolean }>();
const visible = ref(true);
const logoSrc = "/api/library/assets/2a8f14b7-a907-4fe2-8d90-ca3f5e36c707/file?inline=1";
</script>

<template>
  <div :class="props.row ? 'flex min-w-0 items-center gap-3' : ''">
    <img
      v-if="visible"
      class="w-auto max-w-full shrink-0 object-contain object-left"
      :class="props.row ? 'h-8' : 'h-10'"
      :src="logoSrc"
      alt=""
      @error="visible = false"
    >
    <p
      :class="props.row ? 'min-w-0 text-sm font-semibold leading-5 tracking-tight text-mint' : 'mt-2 text-xs font-medium leading-4 text-zinc-500'"
    >
      TheFork Brand Guidelines Hub
    </p>
  </div>
</template>
