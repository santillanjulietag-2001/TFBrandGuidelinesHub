<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { api, uploadFile } from "../../api";

type PageSource = { categoryId: string; name: string; sections: { title: string }[] };
type PageChoice = { categoryId: string; name: string; state: "included" | "added" | "available" };
type SourceFile = { id: string; name: string; originalName: string; sizeBytes: number; createdAt: number; kind?: "file" | "page" };

const pages = ref<PageSource[]>([]);
const choices = ref<PageChoice[]>([]);
const files = ref<SourceFile[]>([]);
const error = ref("");
const pending = ref(false);
const ready = ref(false);
const dialogOpen = ref(false);
const pageId = ref("");
const picker = ref<HTMLInputElement | null>(null);
const availablePages = computed(() => choices.value.filter((choice) => choice.state === "available"));

onMounted(async () => {
  await load();
});

async function load(): Promise<void> {
  error.value = "";
  try {
    const loaded = await api<{ pages: PageSource[]; pageChoices: PageChoice[]; files: SourceFile[] }>("/api/admin/assistant");
    pages.value = loaded.pages;
    choices.value = loaded.pageChoices;
    files.value = loaded.files;
    if (!availablePages.value.some((choice) => choice.categoryId === pageId.value)) {
      pageId.value = availablePages.value[0]?.categoryId ?? "";
    }
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "AskForkie could not be opened.";
  } finally {
    ready.value = true;
  }
}

async function upload(event: Event): Promise<void> {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.files?.[0]) {
    return;
  }
  const file = input.files[0];
  input.value = "";
  pending.value = true;
  error.value = "";
  try {
    const created = await uploadFile<SourceFile>("/api/admin/assistant/files", file);
    files.value = [...files.value, created];
    dialogOpen.value = false;
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The file could not be added.";
  } finally {
    pending.value = false;
  }
}

async function addPage(): Promise<void> {
  if (!pageId.value) {
    return;
  }
  pending.value = true;
  error.value = "";
  try {
    const created = await api<SourceFile>("/api/admin/assistant/pages", {
      method: "POST",
      body: JSON.stringify({ categoryId: pageId.value }),
    });
    files.value = [...files.value, created];
    choices.value = choices.value.map((choice) => (choice.categoryId === pageId.value ? { ...choice, state: "added" } : choice));
    pageId.value = availablePages.value[0]?.categoryId ?? "";
    dialogOpen.value = false;
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The page could not be added.";
  } finally {
    pending.value = false;
  }
}

async function remove(file: SourceFile): Promise<void> {
  const label = file.kind === "page" ? file.name : file.originalName;
  if (!window.confirm('Remove "' + label + '" from AskForkie?')) {
    return;
  }
  error.value = "";
  try {
    await api("/api/admin/assistant/files/" + file.id, { method: "DELETE" });
    files.value = files.value.filter((item) => item.id !== file.id);
    if (file.kind === "page") {
      choices.value = choices.value.map((choice) => (choice.name === file.name && choice.state === "added" ? { ...choice, state: "available" } : choice));
    }
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The source could not be removed.";
  }
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return Math.max(1, Math.round(bytes / 1024)) + " KB";
  }
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}
</script>

<template>
  <section class="px-5 py-6 sm:px-8">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-3xl font-semibold">
        AskForkie
      </h1>
      <button
        class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
        type="button"
        :disabled="pending"
        @click="dialogOpen = true"
      >
        Add source
      </button>
      <input
        ref="picker"
        class="hidden"
        type="file"
        aria-label="Upload a file"
        @change="upload"
      >
    </div>
    <p class="mt-3 max-w-2xl text-sm leading-6 text-zinc-600">
      AskForkie answers from the published guideline pages. You can also add another page from this site, or upload a file of any type that contains text.
    </p>
    <p
      v-if="error"
      class="mt-4 text-sm text-red-700"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="!ready"
      class="mt-6 text-sm text-zinc-500"
    >
      Opening AskForkie…
    </p>
    <template v-else>
      <h2 class="mt-8 text-xl font-semibold">
        Published pages
      </h2>
      <p
        v-if="pages.length === 0"
        class="mt-3 text-sm text-zinc-500"
      >
        No published page text yet.
      </p>
      <ul
        v-else
        class="mt-3 space-y-3"
      >
        <li
          v-for="page in pages"
          :key="page.categoryId"
          class="rounded-2xl border border-zinc-200 bg-white p-4"
        >
          <p class="font-semibold">
            {{ page.name }}
          </p>
          <p class="mt-1 text-sm text-zinc-600">
            {{ page.sections.map((section) => section.title).join(" · ") }}
          </p>
        </li>
      </ul>
      <h2 class="mt-8 text-xl font-semibold">
        Added sources
      </h2>
      <p
        v-if="files.length === 0"
        class="mt-3 text-sm text-zinc-500"
      >
        No extra sources yet. Add a page from this site or upload a file.
      </p>
      <ul
        v-else
        class="mt-3 space-y-2"
      >
        <li
          v-for="file in files"
          :key="file.id"
          class="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3"
        >
          <div class="min-w-0">
            <p class="truncate text-sm font-medium">
              {{ file.kind === "page" ? file.name : file.originalName }}
            </p>
            <p class="text-xs text-zinc-500">
              {{ file.kind === "page" ? "Page on this site" : formatSize(file.sizeBytes) }}
            </p>
          </div>
          <button
            class="shrink-0 rounded-lg px-3 py-1.5 text-sm text-red-700 hover:bg-zinc-100"
            type="button"
            @click="remove(file)"
          >
            Remove
          </button>
        </li>
      </ul>
    </template>
    <div
      v-if="dialogOpen"
      class="fixed inset-0 z-50 flex items-end justify-center bg-squid/40 p-4 sm:items-center"
      @click.self="dialogOpen = false"
    >
      <div
        class="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-label="Add a source"
      >
        <h2 class="text-lg font-semibold">
          Add a source
        </h2>
        <p class="mt-2 text-sm leading-6 text-zinc-600">
          Choose a page from this site, or upload a file. Text, PDF, Word, PowerPoint and Excel files can be read.
        </p>
        <label class="mt-5 block text-sm font-medium">
          Page on this site
          <select
            v-model="pageId"
            class="mt-2 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 font-normal"
            :disabled="availablePages.length === 0"
          >
            <option
              v-if="availablePages.length === 0"
              value=""
            >
              Every page with published text is already included
            </option>
            <option
              v-for="choice in availablePages"
              :key="choice.categoryId"
              :value="choice.categoryId"
            >
              {{ choice.name }}
            </option>
          </select>
        </label>
        <div class="mt-4 flex flex-wrap gap-2">
          <button
            class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
            type="button"
            :disabled="pending || !pageId"
            @click="addPage"
          >
            Add page
          </button>
          <button
            class="rounded-full border border-zinc-300 px-4 py-2 text-sm font-medium disabled:opacity-50"
            type="button"
            :disabled="pending"
            @click="picker?.click()"
          >
            Upload a file
          </button>
          <button
            class="rounded-full px-4 py-2 text-sm font-medium text-zinc-600"
            type="button"
            @click="dialogOpen = false"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
