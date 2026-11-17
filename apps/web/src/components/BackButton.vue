<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router";
import { useRouter } from "vue-router";

const props = defineProps<{
  fallback: RouteLocationRaw;
}>();

const router = useRouter();

function goBack(): void {
  const back = router.options.history.state.back;
  if (typeof back === "string" && back.startsWith("/")) {
    router.back();
    return;
  }
  void router.push(props.fallback);
}
</script>

<template>
  <button
    class="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-squid hover:bg-parsnip"
    type="button"
    @click="goBack"
  >
    <svg
      class="h-4 w-4"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M10 3.5 5.5 8 10 12.5"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
    Back
  </button>
</template>
