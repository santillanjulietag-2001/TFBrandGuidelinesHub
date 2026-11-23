<script setup lang="ts">
import { cancelDownload, downloadChoices, pickDownload } from "../download";
</script>

<template>
  <div
    v-if="downloadChoices"
    class="fixed inset-0 z-[70] flex items-end justify-center bg-squid/40 p-4 sm:items-center"
    @click.self="cancelDownload"
  >
    <div
      class="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
      role="dialog"
      aria-modal="true"
      aria-label="Choose a format"
    >
      <h2 class="text-lg font-semibold">
        Choose a format
      </h2>
      <p class="mt-1 text-sm text-zinc-500">
        This file is available in more than one format.
      </p>
      <div class="mt-4 flex flex-wrap gap-2">
        <button
          v-for="option in downloadChoices"
          :key="option.extension"
          class="btn-download"
          type="button"
          @click="pickDownload(option)"
        >
          {{ option.extension }}
        </button>
      </div>
      <button
        class="mt-4 text-sm text-zinc-500"
        type="button"
        @click="cancelDownload"
      >
        Cancel
      </button>
    </div>
  </div>
</template>
