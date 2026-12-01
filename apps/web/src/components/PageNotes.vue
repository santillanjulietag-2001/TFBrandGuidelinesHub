<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { api } from "../api";
import type { CollaborationNote } from "../collaboration";
import NoteThread from "./NoteThread.vue";

const props = defineProps<{
  folderId: string;
  folderName: string;
  sections: { id: string; title: string; parentId?: string; assetIds?: string[]; noteLabel?: string }[];
  sectionId: string;
  highlightId: string;
  pageNoteLabel?: string;
}>();

const emit = defineEmits<{ close: [] }>();

const touched = ref(false);
const choice = ref(initialChoice());
const assetNotes = ref<CollaborationNote[]>([]);
let assetLoad = 0;

const assetIds = computed(() => {
  if (choice.value === "page") {
    return [...new Set(props.sections.flatMap((section) => section.assetIds ?? []))];
  }
  return props.sections.find((section) => section.id === choice.value)?.assetIds ?? [];
});

async function loadAssetNotes(): Promise<void> {
  const ids = assetIds.value;
  const ticket = ++assetLoad;
  if (ids.length === 0) {
    assetNotes.value = [];
    return;
  }
  try {
    const rows = await api<CollaborationNote[]>("/api/admin/notes/assets/list", {
      method: "POST",
      body: JSON.stringify({ assetIds: ids }),
    });
    if (ticket !== assetLoad) {
      return;
    }
    assetNotes.value = rows;
  } catch {
    if (ticket === assetLoad) {
      assetNotes.value = [];
    }
  }
}

const selected = computed(() => {
  if (choice.value === "page") {
    return { type: "category" as const, id: props.folderId, label: props.folderName + " page" };
  }
  const section = props.sections.find((item) => item.id === choice.value);
  return {
    type: "section" as const,
    id: choice.value,
    label: section?.title.trim() || "Untitled section",
  };
});

function initialChoice(): string {
  if (props.sectionId && props.sections.some((section) => section.id === props.sectionId)) {
    return props.sectionId;
  }
  return "page";
}

function pick(value: string): void {
  touched.value = true;
  choice.value = value;
}

function onKey(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    emit("close");
  }
}

watch(assetIds, () => {
  void loadAssetNotes();
}, { immediate: true });

watch(
  () => [props.sectionId, props.sections.map((section) => section.id).join("|")],
  () => {
    if (touched.value) {
      if (choice.value !== "page" && !props.sections.some((section) => section.id === choice.value)) {
        choice.value = "page";
      }
      return;
    }
    choice.value = initialChoice();
  },
);

onMounted(() => {
  window.addEventListener("keydown", onKey);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKey);
});
</script>

<template>
  <Teleport to="body">
    <div
      class="fixed inset-0 z-50 flex justify-end bg-squid/40"
      @click.self="emit('close')"
    >
      <aside
        class="flex h-full w-full max-w-md flex-col bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="page-notes-title"
      >
        <div class="flex items-start justify-between gap-3 border-b border-zinc-200 px-5 py-4">
          <div class="min-w-0">
            <h2
              id="page-notes-title"
              class="text-lg font-semibold"
            >
              Tasks & Comments
            </h2>
            <label class="mt-3 block text-sm">
              <span class="text-zinc-500">About</span>
              <select
                class="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2"
                :value="choice"
                @change="pick(($event.target as HTMLSelectElement).value)"
              >
                <option value="page">
                  {{ folderName }} page{{ pageNoteLabel ? " · " + pageNoteLabel : "" }}
                </option>
                <option
                  v-for="section in sections"
                  :key="section.id"
                  :value="section.id"
                >
                  {{ section.parentId ? "– " : "" }}{{ section.title.trim() || "Untitled section" }}{{ section.noteLabel ? " · " + section.noteLabel : "" }}
                </option>
              </select>
            </label>
          </div>
          <button
            class="rounded-lg px-3 py-2 text-sm"
            type="button"
            @click="emit('close')"
          >
            Close
          </button>
        </div>
        <div
          v-if="assetNotes.length"
          class="border-b border-zinc-200 px-5 py-4"
        >
          <p class="text-xs font-semibold uppercase tracking-wide text-zinc-400">
            {{ choice === "page" ? "On assets on this page" : "On assets in this section" }}
          </p>
          <ul class="mt-2 space-y-1">
            <li
              v-for="note in assetNotes"
              :key="note.id"
            >
              <router-link
                class="block rounded-lg px-2 py-1.5 hover:bg-parsnip"
                :to="note.place.href"
                @click="emit('close')"
              >
                <span class="block text-[11px] font-semibold text-squid">{{ note.place.label }}</span>
                <span class="mt-0.5 line-clamp-3 block text-sm leading-5 text-zinc-800">{{ note.body }}</span>
              </router-link>
            </li>
          </ul>
        </div>
        <NoteThread
          :key="selected.type + ':' + selected.id"
          class="min-h-0 flex-1 px-5 py-4"
          fill
          :heading="false"
          :target-type="selected.type"
          :target-id="selected.id"
          :category-id="folderId"
          :highlight-id="highlightId"
        />
      </aside>
    </div>
  </Teleport>
</template>
