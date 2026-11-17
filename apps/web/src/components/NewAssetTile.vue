<script setup lang="ts">
import { ref } from "vue";

withDefaults(defineProps<{
  prominent?: boolean;
  layout?: "grid" | "list";
  tone?: "zinc" | "stone";
  busy?: boolean;
}>(), {
  prominent: false,
  layout: "grid",
  tone: "zinc",
  busy: false,
});

const emit = defineEmits<{
  open: [];
  files: [files: ArrayLike<File>];
}>();

const dragging = ref(false);
let dropped = false;

function onClick(): void {
  if (dropped) {
    dropped = false;
    return;
  }
  emit("open");
}

function onDrop(event: { dataTransfer: { files: ArrayLike<File> } | null }): void {
  dragging.value = false;
  const files = event.dataTransfer?.files;
  if (!files || files.length === 0) {
    return;
  }
  dropped = true;
  emit("files", files);
}
</script>

<template>
  <button
    class="flex w-full text-left"
    :class="[
      prominent
        ? 'min-h-96 flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-16 text-center'
        : layout === 'list'
          ? ['items-center gap-3 border border-dashed p-2', tone === 'stone' ? 'rounded-2xl' : 'rounded-xl']
          : ['w-full flex-1 flex-col self-stretch overflow-hidden border border-dashed', tone === 'stone' ? 'rounded-2xl' : 'rounded-xl shadow-sm'],
      dragging ? 'border-mint bg-pea/30' : tone === 'stone' ? 'border-stone-300 bg-white hover:border-mint hover:bg-stone-50' : 'border-zinc-300 bg-white hover:border-mint hover:bg-zinc-50',
    ]"
    type="button"
    aria-label="New asset"
    @click="onClick"
    @dragover.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="onDrop"
  >
    <template v-if="prominent">
      <span class="flex h-14 w-14 items-center justify-center rounded-full bg-pea text-3xl font-medium leading-none text-squid">+</span>
      <span class="mt-4 text-lg font-semibold">{{ busy ? "Uploading…" : "New asset" }}</span>
      <span class="mt-2 max-w-md text-sm text-zinc-500">Drop a file here, or click to choose one. Any file type works.</span>
    </template>
    <template v-else-if="layout === 'list'">
      <span class="flex h-14 w-32 shrink-0 items-center justify-center rounded-lg bg-zinc-50 text-2xl text-mint">+</span>
      <span class="min-w-0">
        <span class="block text-sm font-medium">{{ busy ? "Uploading…" : "New asset" }}</span>
        <span class="mt-1 block text-xs text-zinc-500">Any file type</span>
      </span>
    </template>
    <template v-else>
      <span class="flex aspect-[4/3] min-h-40 flex-1 items-center justify-center bg-zinc-50 text-4xl text-mint">+</span>
      <span class="px-3 py-3">
        <span class="block text-sm font-medium">{{ busy ? "Uploading…" : "New asset" }}</span>
        <span class="mt-1 block text-xs text-zinc-500">Any file type</span>
      </span>
    </template>
  </button>
</template>
