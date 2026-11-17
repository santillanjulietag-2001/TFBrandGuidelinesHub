<script setup lang="ts">
import { cancelDownload, downloadChoices, logoBundle, pickDownload } from "../download";
import LogoDownloadList from "./LogoDownloadList.vue";
</script>

<template>
  <div
    v-if="logoBundle || downloadChoices"
    class="fixed inset-0 z-[70] flex items-end justify-center bg-squid/40 p-4 sm:items-center"
    @click.self="cancelDownload"
  >
    <div
      v-if="logoBundle"
      class="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
      role="dialog"
      aria-modal="true"
      aria-label="Downloads"
    >
      <div class="flex items-start justify-between gap-3 px-5 py-4">
        <h2 class="text-lg font-semibold">
          Downloads
        </h2>
        <button
          class="rounded-lg px-3 py-2 text-sm"
          type="button"
          @click="cancelDownload"
        >
          Close
        </button>
      </div>
      <div class="overflow-auto px-5 pb-5">
        <LogoDownloadList :bundle="logoBundle" />
      </div>
    </div>
    <div
      v-else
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
          class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid"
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
