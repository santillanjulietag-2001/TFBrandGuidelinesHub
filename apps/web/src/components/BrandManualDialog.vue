<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { api, uploadFile } from "../api";

type Swatch = { name: string; hex: string; rgb: string; cmyk: string; pantone?: string };
type Section = { id: string; title: string; kind: string; body: string };
type ProposedPage = {
  name: string;
  description: string;
  document: { intro: string; sections: Section[] };
  swatches: Swatch[];
};
type AppliedPage = { id: string; name: string; palette: "created" | "existing" | "none" };

const props = withDefaults(defineProps<{ open?: boolean; embedded?: boolean }>(), {
  open: false,
  embedded: false,
});
const emit = defineEmits<{ close: []; applied: [] }>();

const dragging = ref(false);
const reading = ref(false);
const applying = ref(false);
const error = ref("");
const pages = ref<ProposedPage[]>([]);
const applied = ref<AppliedPage[]>([]);
const busy = computed(() => reading.value || applying.value);
const ready = computed(() => pages.value.length > 0 && applied.value.length === 0);

watch(() => props.open, (open) => {
  if (!open) {
    return;
  }
  dragging.value = false;
  error.value = "";
  pages.value = [];
  applied.value = [];
});

function requestClose(): void {
  if (busy.value) {
    return;
  }
  emit("close");
}

function finish(): void {
  if (props.embedded) {
    pages.value = [];
    applied.value = [];
    error.value = "";
    return;
  }
  requestClose();
}

async function takeFile(file: File | null): Promise<void> {
  if (!file || reading.value) {
    return;
  }
  reading.value = true;
  error.value = "";
  pages.value = [];
  applied.value = [];
  try {
    const preview = await uploadFile<{ pages: ProposedPage[] }>("/api/admin/brand-manual", file);
    pages.value = preview.pages;
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The manual could not be read.";
  } finally {
    reading.value = false;
  }
}

function onPick(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  input.value = "";
  void takeFile(file);
}

function onDrop(event: { dataTransfer: { files: ArrayLike<File> } | null }): void {
  dragging.value = false;
  void takeFile(event.dataTransfer?.files?.[0] ?? null);
}

async function applyPages(): Promise<void> {
  if (applying.value || pages.value.length === 0) {
    return;
  }
  applying.value = true;
  error.value = "";
  try {
    const result = await api<{ pages: AppliedPage[] }>("/api/admin/brand-manual/apply", {
      method: "POST",
      body: JSON.stringify({ pages: pages.value }),
    });
    applied.value = result.pages;
    emit("applied");
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The pages could not be updated.";
  } finally {
    applying.value = false;
  }
}

function sectionCount(page: ProposedPage): number {
  return page.document.sections.length;
}
</script>

<template>
  <Teleport
    to="body"
    :disabled="embedded"
  >
    <div
      v-if="embedded || open"
      :class="embedded ? '' : 'fixed inset-0 z-50 flex items-end justify-center bg-squid/40 p-4 sm:items-center'"
      @click.self="requestClose"
    >
      <div
        class="flex max-h-[85vh] w-full flex-col bg-white p-5"
        :class="embedded ? 'rounded-2xl border border-zinc-200' : 'max-w-lg rounded-2xl shadow-xl'"
        :role="embedded ? 'region' : 'dialog'"
        :aria-modal="embedded ? undefined : true"
        :aria-labelledby="embedded ? undefined : 'brand-manual-title'"
        :aria-label="embedded ? 'Upload the manual' : undefined"
      >
        <h3
          v-if="!embedded || applied.length"
          id="brand-manual-title"
          class="text-lg font-semibold"
        >
          {{ applied.length ? "Pages updated" : "Import a brand manual" }}
        </h3>

        <div
          v-if="applied.length"
          class="mt-3 space-y-3"
        >
          <p class="text-sm leading-6 text-zinc-600">
            The written guidelines now come from the manual. Open a folder to review the page.
          </p>
          <ul class="max-h-64 space-y-2 overflow-y-auto">
            <li
              v-for="page in applied"
              :key="page.id"
              class="rounded-xl border border-zinc-200 px-3 py-2 text-sm"
            >
              <span class="font-medium">{{ page.name }}</span>
              <span
                v-if="page.palette === 'created'"
                class="mt-1 block text-zinc-500"
              >A colour palette was added.</span>
              <span
                v-else-if="page.palette === 'existing'"
                class="mt-1 block text-zinc-500"
              >The existing Brand palette was kept.</span>
            </li>
          </ul>
          <button
            class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid"
            type="button"
            @click="finish"
          >
            Close
          </button>
        </div>

        <div
          v-else-if="ready"
          class="mt-3 flex min-h-0 flex-col"
        >
          <p class="text-sm leading-6 text-zinc-600">
            These pages will replace the current text. Files already in each folder stay. Colour combinations on the old pages are removed.
          </p>
          <ul class="mt-3 max-h-64 space-y-2 overflow-y-auto">
            <li
              v-for="page in pages"
              :key="page.name"
              class="rounded-xl border border-zinc-200 px-3 py-2"
            >
              <p class="text-sm font-medium">
                {{ page.name }}
              </p>
              <p class="mt-1 text-xs leading-5 text-zinc-500">
                {{ sectionCount(page) }} {{ sectionCount(page) === 1 ? "section" : "sections" }}
                <template v-if="page.swatches.length">
                  · {{ page.swatches.length }} colours
                </template>
              </p>
              <p
                v-if="page.document.sections.length"
                class="mt-1 truncate text-xs text-zinc-400"
              >
                {{ page.document.sections.map((section) => section.title).join(", ") }}
              </p>
            </li>
          </ul>
          <p
            v-if="error"
            class="mt-3 text-sm text-red-700"
            role="alert"
          >
            {{ error }}
          </p>
          <div class="mt-4 flex flex-wrap gap-2">
            <button
              class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-60"
              type="button"
              :disabled="applying"
              @click="applyPages"
            >
              {{ applying ? "Updating…" : "Update pages" }}
            </button>
            <button
              class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
              type="button"
              :disabled="applying"
              @click="pages = []"
            >
              Back
            </button>
          </div>
        </div>

        <div v-else>
          <p class="mt-2 text-sm leading-6 text-zinc-600">
            Upload a PDF or Word file with selectable text. The hub reads the chapters, including logo, colour, type and voice, and prepares each page for review.
          </p>
          <div
            class="mt-4 rounded-2xl border-2 border-dashed px-4 py-8 text-center"
            :class="dragging ? 'border-mint bg-pea/30' : 'border-zinc-300'"
            @dragover.prevent="dragging = true"
            @dragleave.prevent="dragging = false"
            @drop.prevent="onDrop"
          >
            <p class="text-sm font-medium">
              Drop the brand manual here
            </p>
            <p class="mt-1 text-sm text-zinc-500">
              PDF, DOCX or TXT, up to 40 MB.
            </p>
            <label class="mt-4 inline-flex cursor-pointer rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid">
              {{ reading ? "Reading…" : "Choose a manual" }}
              <input
                class="sr-only"
                type="file"
                accept=".pdf,.docx,.txt,.md,.rtf,application/pdf,text/plain"
                :disabled="reading"
                aria-label="Choose a brand manual"
                @change="onPick"
              >
            </label>
          </div>
          <p
            v-if="error"
            class="mt-3 text-sm text-red-700"
            role="alert"
          >
            {{ error }}
          </p>
        </div>
      </div>
    </div>
  </Teleport>
</template>
