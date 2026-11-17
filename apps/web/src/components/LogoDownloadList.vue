<script setup lang="ts">
import { ref } from "vue";
import { saveDownload, type LogoBundle } from "../download";

defineProps<{ bundle: LogoBundle | null }>();

const closed = ref<Record<string, boolean>>({});

function toggle(id: string): void {
  closed.value = { ...closed.value, [id]: !closed.value[id] };
}

function formatSize(bytes?: number): string {
  if (bytes == null) {
    return "";
  }
  if (bytes < 1024) {
    return bytes + "B";
  }
  return (bytes / 1024).toFixed(1) + "KB";
}
</script>

<template>
  <div
    v-if="bundle"
    class="space-y-4"
  >
    <section
      v-for="section in bundle.sections"
      :key="section.id"
    >
      <button
        class="flex w-full items-center gap-2 text-left text-sm font-semibold"
        type="button"
        :aria-expanded="!closed[section.id]"
        @click="toggle(section.id)"
      >
        <svg
          class="h-3 w-3 shrink-0 transition"
          :class="closed[section.id] ? '-rotate-90' : ''"
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path d="M4.5 6.5 8 10l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        {{ section.title }}
      </button>
      <div
        v-if="!closed[section.id]"
        class="mt-3 space-y-4 pl-1"
      >
        <div
          v-for="group in section.groups"
          :key="group.id"
        >
          <button
            class="flex w-full items-center gap-2 text-left text-sm font-medium"
            type="button"
            :aria-expanded="!closed[group.id]"
            @click="toggle(group.id)"
          >
            <svg
              class="h-3 w-3 shrink-0 transition"
              :class="closed[group.id] ? '-rotate-90' : ''"
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path d="M4.5 6.5 8 10l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            {{ group.title }}
          </button>
          <ul
            v-if="!closed[group.id]"
            class="mt-2 space-y-1 pl-5"
          >
            <li
              v-for="file in group.files"
              :key="file.name"
            >
              <button
                class="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-zinc-100"
                type="button"
                @click="saveDownload(file.href)"
              >
                <svg
                  class="h-4 w-4 shrink-0"
                  :class="file.extension === 'PDF' ? 'text-red-600' : 'text-zinc-400'"
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M4 1.75h5.1L12.75 5.4V13.5a.75.75 0 0 1-.75.75H4a.75.75 0 0 1-.75-.75v-11A.75.75 0 0 1 4 1.75Z"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.2"
                  />
                  <path d="M9 1.8V5h3.2" fill="none" stroke="currentColor" stroke-width="1.2" />
                </svg>
                <span class="min-w-0 flex-1 truncate">{{ file.name }}</span>
                <span
                  v-if="file.sizeBytes != null"
                  class="shrink-0 text-xs text-zinc-500"
                >{{ formatSize(file.sizeBytes) }}</span>
              </button>
            </li>
          </ul>
        </div>
      </div>
    </section>
  </div>
</template>
