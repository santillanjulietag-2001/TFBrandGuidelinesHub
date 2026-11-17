<script setup lang="ts">
import { useFileLayout } from "../file-layout";

const layout = useFileLayout();
</script>

<template>
  <div
    class="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5"
    role="group"
    aria-label="Layout"
  >
    <button
      class="rounded-md p-1.5"
      :class="layout === 'grid' ? 'bg-pea text-squid' : 'text-zinc-500 hover:bg-zinc-100'"
      type="button"
      aria-label="Tiles"
      title="Tiles"
      :aria-pressed="layout === 'grid'"
      @click="layout = 'grid'"
    >
      <svg
        class="h-4 w-4"
        viewBox="0 0 16 16"
        aria-hidden="true"
      >
        <rect
          x="1"
          y="1"
          width="6"
          height="6"
          rx="1"
          fill="currentColor"
        />
        <rect
          x="9"
          y="1"
          width="6"
          height="6"
          rx="1"
          fill="currentColor"
        />
        <rect
          x="1"
          y="9"
          width="6"
          height="6"
          rx="1"
          fill="currentColor"
        />
        <rect
          x="9"
          y="9"
          width="6"
          height="6"
          rx="1"
          fill="currentColor"
        />
      </svg>
    </button>
    <button
      class="rounded-md p-1.5"
      :class="layout === 'list' ? 'bg-pea text-squid' : 'text-zinc-500 hover:bg-zinc-100'"
      type="button"
      aria-label="List"
      title="List"
      :aria-pressed="layout === 'list'"
      @click="layout = 'list'"
    >
      <svg
        class="h-4 w-4"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        aria-hidden="true"
      >
        <path
          d="M2 4h12M2 8h12M2 12h12"
          stroke-linecap="round"
        />
      </svg>
    </button>
  </div>
</template>
