<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from "vue";
import { api, uploadFile } from "../../api";
import LoadingSpinner from "../../components/LoadingSpinner.vue";
import RichText from "../../components/RichText.vue";
import RichTextEditor from "../../components/RichTextEditor.vue";

type PageSource = { categoryId: string; name: string; sections: { title: string }[]; included: boolean };
type PageChoice = { categoryId: string; name: string; state: "included" | "added" | "available" };
type SourceFile = { id: string; name: string; originalName: string; sizeBytes: number; createdAt: number; kind?: "file" | "page" };
type RestoredPage = { categoryId: string; name: string; sections?: { title: string }[]; included: true; kind: "published" };
type FrequentQuestion = { id: string; question: string };
type TypedQuestion = { question: string; count: number };
type AskedQuestion = {
  question: string;
  count: number;
  fromList: number;
  typed: number;
  typedQuestions: TypedQuestion[];
  lastAskedAt: number;
};

const pages = ref<PageSource[]>([]);
const choices = ref<PageChoice[]>([]);
const files = ref<SourceFile[]>([]);
const faqs = ref<FrequentQuestion[]>([]);
const questions = ref<AskedQuestion[]>([]);
const refreshing = ref(false);
const reportNote = ref("");
const reportError = ref("");
const openTyped = ref<number | null>(null);
const greeting = ref("");
const draft = ref("");
const error = ref("");
const pending = ref(false);
const ready = ref(false);
const pageId = ref("");
const pageError = ref("");
const picker = ref<HTMLInputElement | null>(null);
const shownOff = ref<string[]>([]);
const listedPages = computed(() => pages.value.filter((page) => page.included || shownOff.value.includes(page.categoryId)));
const availablePages = computed(() =>
  choices.value.filter((choice) => choice.state === "available" && !listedPages.value.some((page) => page.categoryId === choice.categoryId)),
);
const uploadedFiles = computed(() => files.value.filter((file) => file.kind !== "page"));
const rankedQuestions = computed(() => questions.value.slice(0, 5));
const totalAsks = computed(() => rankedQuestions.value.reduce((sum, item) => sum + item.count, 0));

onMounted(async () => {
  await load();
});

async function load(): Promise<void> {
  error.value = "";
  try {
    const loaded = await api<{
      pages: PageSource[];
      pageChoices: PageChoice[];
      files: SourceFile[];
      faqs: FrequentQuestion[];
      questions: AskedQuestion[];
      greeting: string;
    }>("/api/admin/assistant", { cache: "no-store" });
    pages.value = loaded.pages;
    choices.value = loaded.pageChoices;
    files.value = loaded.files;
    faqs.value = loaded.faqs;
    questions.value = loaded.questions;
    openTyped.value = null;
    greeting.value = loaded.greeting;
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
  if (!(input instanceof HTMLInputElement) || !input.files?.length) {
    return;
  }
  const selected = [...input.files];
  input.value = "";
  pending.value = true;
  error.value = "";
  const failures: string[] = [];
  for (const file of selected) {
    try {
      const created = await uploadFile<SourceFile>("/api/admin/assistant/files", file);
      files.value = [...files.value, created];
    } catch (caught) {
      failures.push(file.name + ": " + (caught instanceof Error ? caught.message : "The file could not be added."));
    }
  }
  if (failures.length > 0) {
    error.value = failures.join(" ");
  }
  pending.value = false;
}

async function addPage(): Promise<void> {
  if (!pageId.value) {
    return;
  }
  pending.value = true;
  error.value = "";
  pageError.value = "";
  try {
    const created = await api<SourceFile | RestoredPage>("/api/admin/assistant/pages", {
      method: "POST",
      body: JSON.stringify({ categoryId: pageId.value }),
    });
    if (created.kind === "published") {
      const categoryId = created.categoryId;
      const sections = created.sections ?? [];
      if (pages.value.some((item) => item.categoryId === categoryId)) {
        pages.value = pages.value.map((item) => (
          item.categoryId === categoryId
            ? { ...item, included: true, sections: item.sections.length > 0 ? item.sections : sections }
            : item
        ));
      } else {
        pages.value = [...pages.value, { categoryId, name: created.name, sections, included: true }];
      }
      choices.value = choices.value.map((choice) => (choice.categoryId === categoryId ? { ...choice, state: "included" } : choice));
      await nextTick();
      document.getElementById("assistant-page-" + categoryId)?.scrollIntoView({ block: "center" });
    }
    pageId.value = availablePages.value[0]?.categoryId ?? "";
  } catch (caught) {
    pageError.value = caught instanceof Error ? caught.message : "The page could not be added.";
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

async function setIncluded(page: PageSource, event: Event): Promise<void> {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) {
    return;
  }
  const included = input.checked;
  const previous = page.included;
  pages.value = pages.value.map((item) => (item.categoryId === page.categoryId ? { ...item, included } : item));
  if (!included && !shownOff.value.includes(page.categoryId)) {
    shownOff.value = [...shownOff.value, page.categoryId];
  }
  error.value = "";
  try {
    await api<{ categoryId: string; included: boolean }>("/api/admin/assistant/pages/" + page.categoryId, {
      method: "PATCH",
      body: JSON.stringify({ included }),
    });
  } catch (caught) {
    pages.value = pages.value.map((item) => (item.categoryId === page.categoryId ? { ...item, included: previous } : item));
    if (previous && !included) {
      shownOff.value = shownOff.value.filter((id) => id !== page.categoryId);
    }
    error.value = caught instanceof Error ? caught.message : "The page could not be updated.";
  }
}

async function saveGreeting(): Promise<void> {
  const message = greeting.value.trim();
  if (!message || pending.value) {
    return;
  }
  pending.value = true;
  error.value = "";
  try {
    const saved = await api<{ greeting: string }>("/api/admin/assistant/greeting", {
      method: "PUT",
      body: JSON.stringify({ greeting: message }),
    });
    greeting.value = saved.greeting;
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The opening message could not be saved.";
  } finally {
    pending.value = false;
  }
}

async function addFaq(): Promise<void> {
  const question = draft.value.trim();
  if (!question || pending.value) {
    return;
  }
  pending.value = true;
  error.value = "";
  try {
    const created = await api<FrequentQuestion>("/api/admin/assistant/faqs", {
      method: "POST",
      body: JSON.stringify({ question }),
    });
    faqs.value = [...faqs.value, created];
    draft.value = "";
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The question could not be added.";
  } finally {
    pending.value = false;
  }
}

async function renameFaq(faq: FrequentQuestion, event: Event): Promise<void> {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) {
    return;
  }
  const question = input.value.trim();
  if (!question || question === faq.question) {
    input.value = faq.question;
    return;
  }
  pending.value = true;
  error.value = "";
  try {
    const updated = await api<FrequentQuestion>("/api/admin/assistant/faqs/" + faq.id, {
      method: "PATCH",
      body: JSON.stringify({ question }),
    });
    faqs.value = faqs.value.map((item) => (item.id === faq.id ? updated : item));
  } catch (caught) {
    input.value = faq.question;
    error.value = caught instanceof Error ? caught.message : "The question could not be saved.";
  } finally {
    pending.value = false;
  }
}

async function removeFaq(faq: FrequentQuestion): Promise<void> {
  if (!window.confirm('Remove "' + faq.question + '" from the frequent questions?')) {
    return;
  }
  error.value = "";
  try {
    await api("/api/admin/assistant/faqs/" + faq.id, { method: "DELETE" });
    faqs.value = faqs.value.filter((item) => item.id !== faq.id);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The question could not be removed.";
  }
}

async function refreshReport(): Promise<void> {
  if (refreshing.value) {
    return;
  }
  refreshing.value = true;
  reportError.value = "";
  reportNote.value = "";
  try {
    const loaded = await api<{ questions: AskedQuestion[] }>("/api/admin/assistant", { cache: "no-store" });
    questions.value = loaded.questions;
    openTyped.value = null;
    reportNote.value = "Updated " + formatClock(Date.now());
  } catch (caught) {
    reportError.value = caught instanceof Error ? caught.message : "The report could not be refreshed.";
  } finally {
    refreshing.value = false;
  }
}

function formatClock(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function toggleTyped(index: number): void {
  openTyped.value = openTyped.value === index ? null : index;
}

function timesLabel(count: number): string {
  return count === 1 ? "1 time" : count + " times";
}

function barShare(count: number): number {
  const total = totalAsks.value || 1;
  return Math.max(6, Math.round((count / total) * 100));
}

function formatWhen(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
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
    <h1 class="text-3xl font-semibold">
      AskForkie
    </h1>
    <p class="mt-3 max-w-2xl text-sm leading-6 text-zinc-600">
      AskForkie answers from the published pages you turn on, and from the files you upload as extra resources. Add frequent questions people can open in one click, and read which questions come up most.
    </p>
    <p
      v-if="error"
      class="mt-4 text-sm text-red-700"
      role="alert"
    >
      {{ error }}
    </p>
    <LoadingSpinner
      v-if="!ready"
      class="mt-10 min-h-40 justify-center"
      label="Opening AskForkie"
    />
    <template v-else>
      <h2 class="mt-8 text-xl font-semibold">
        Opening message
      </h2>
      <p class="mt-2 max-w-2xl text-sm leading-6 text-zinc-600">
        People read this when they open AskForkie, before they choose a frequent question or write one.
      </p>
      <div class="mt-4 flex flex-col items-start gap-6 lg:flex-row">
        <form
          class="w-full max-w-2xl"
          @submit.prevent="saveGreeting"
        >
          <div>
            <span class="sr-only">Opening message</span>
            <RichTextEditor
              v-model="greeting"
              :rows="4"
              placeholder="Write the opening message"
            />
          </div>
          <button
            class="mt-3 rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
            type="submit"
            :disabled="pending || greeting.trim().length === 0"
          >
            Save message
          </button>
        </form>
        <div class="w-full max-w-sm shrink-0">
          <p class="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Preview
          </p>
          <div class="mt-2 overflow-hidden rounded-2xl border border-zinc-200 bg-white">
            <div class="border-b border-zinc-200 px-4 py-3">
              <p class="text-sm font-semibold text-mint">
                AskForkie
              </p>
            </div>
            <div class="px-4 py-4">
              <div class="mr-6 rounded-2xl bg-zinc-100 px-3 py-2 text-sm leading-6 text-squid">
                <RichText
                  v-if="greeting.trim()"
                  :text="greeting"
                />
                <p
                  v-else
                  class="text-zinc-500"
                >
                  The opening message appears here.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
      <h2 class="mt-8 text-xl font-semibold">
        Frequent questions
      </h2>
      <p class="mt-2 max-w-2xl text-sm leading-6 text-zinc-600">
        People see these in AskForkie and can ask them in one click. Each click is counted in the report below.
      </p>
      <form
        class="mt-4 flex flex-wrap items-center gap-2"
        @submit.prevent="addFaq"
      >
        <label class="min-w-0 flex-1">
          <span class="sr-only">Frequent question</span>
          <input
            v-model="draft"
            class="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm"
            type="text"
            maxlength="500"
            placeholder="What is the hero colour?"
            :disabled="pending"
          >
        </label>
        <button
          class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
          type="submit"
          :disabled="pending || draft.trim().length === 0"
        >
          Add question
        </button>
      </form>
      <p
        v-if="faqs.length === 0"
        class="mt-3 text-sm text-zinc-500"
      >
        No frequent questions yet.
      </p>
      <ul
        v-else
        class="mt-3 space-y-2"
      >
        <li
          v-for="faq in faqs"
          :key="faq.id"
          class="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3"
        >
          <input
            class="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1 py-1 text-sm font-medium hover:border-zinc-300 focus:border-zinc-300 focus:outline-none"
            type="text"
            maxlength="500"
            :value="faq.question"
            :disabled="pending"
            :aria-label="'Edit ' + faq.question"
            @change="renameFaq(faq, $event)"
          >
          <button
            class="shrink-0 rounded-lg px-3 py-1.5 text-sm text-red-700 hover:bg-zinc-100"
            type="button"
            @click="removeFaq(faq)"
          >
            Remove
          </button>
        </li>
      </ul>
      <section class="mt-14">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <h2 class="text-xl font-semibold">
            Top 5 questions
          </h2>
          <div class="flex items-center gap-3">
            <p
              v-if="reportNote"
              class="text-xs text-stone-500"
            >
              {{ reportNote }}
            </p>
            <button
              class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50"
              type="button"
              :disabled="refreshing"
              @click="refreshReport"
            >
              {{ refreshing ? "Refreshing…" : "Refresh report" }}
            </button>
          </div>
        </div>
        <p class="mt-2 max-w-2xl text-sm leading-6 text-zinc-600">
          The five questions asked most. Each bar is that question’s share of the asks shown here. Longer bars are what people understand least.
        </p>
        <p
          v-if="reportError"
          class="mt-4 text-sm text-red-700"
          role="alert"
        >
          {{ reportError }}
        </p>
        <p
          v-if="rankedQuestions.length === 0"
          class="mt-6 text-sm text-zinc-500"
        >
          No questions yet. Counts appear after someone asks AskForkie.
        </p>
        <div
          v-else
          class="mt-6 rounded-3xl bg-zinc-100 px-5 py-6 transition-opacity sm:px-7 sm:py-8"
          :class="refreshing ? 'opacity-60' : ''"
        >
          <div class="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-stone-600">
            <span>{{ rankedQuestions.length === 1 ? "1 question" : rankedQuestions.length + " questions" }}</span>
            <span>{{ totalAsks === 1 ? "1 ask" : totalAsks + " asks" }}</span>
            <span class="inline-flex items-center gap-2">
              <span
                class="h-2.5 w-2.5 rounded-sm bg-mint"
                aria-hidden="true"
              />
              From the list
            </span>
            <span class="inline-flex items-center gap-2">
              <span
                class="h-2.5 w-2.5 rounded-sm bg-pea"
                aria-hidden="true"
              />
              Typed
            </span>
          </div>
          <ol class="mt-8 space-y-8">
            <li
              v-for="(item, index) in rankedQuestions"
              :key="item.question + index"
            >
              <div class="flex items-baseline justify-between gap-6">
                <p class="min-w-0 text-base font-semibold leading-7">
                  <span class="mr-3 text-sm tabular-nums text-mint">{{ index + 1 }}</span>{{ item.question }}
                </p>
                <p class="shrink-0 text-lg font-semibold tabular-nums text-mint">
                  {{ item.count }}
                </p>
              </div>
              <div
                class="mt-3 h-3 overflow-hidden rounded-full bg-white"
                role="img"
                :aria-label="item.question + ', ' + timesLabel(item.count)"
              >
                <div
                  class="flex h-full overflow-hidden rounded-full"
                  :style="{ width: barShare(item.count) + '%' }"
                >
                  <div
                    v-if="item.fromList > 0"
                    class="h-full bg-mint"
                    :style="{ flex: item.fromList + ' 1 0%' }"
                  />
                  <div
                    v-if="item.typed > 0"
                    class="h-full bg-pea"
                    :style="{ flex: item.typed + ' 1 0%' }"
                  />
                </div>
              </div>
              <div class="mt-3">
                <div class="flex flex-wrap items-center gap-2">
                  <span
                    v-if="item.fromList > 0"
                    class="rounded-full bg-white px-3 py-1 text-xs text-stone-600"
                  >
                    {{ item.fromList === 1 ? "1 from the list" : item.fromList + " from the list" }}
                  </span>
                  <button
                    v-if="item.typed > 0"
                    class="cursor-pointer rounded-full px-3 py-1 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
                    :class="openTyped === index ? 'bg-pea font-semibold text-squid' : 'bg-white text-stone-600 hover:bg-zinc-50'"
                    type="button"
                    :aria-expanded="openTyped === index"
                    :aria-controls="'typed-list-' + index"
                    @click="toggleTyped(index)"
                  >
                    {{ item.typed === 1 ? "1 typed" : item.typed + " typed" }}
                  </button>
                  <span class="text-xs text-stone-500">
                    Last asked {{ formatWhen(item.lastAskedAt) }}
                  </span>
                </div>
                <ol
                  v-if="openTyped === index"
                  :id="'typed-list-' + index"
                  class="mt-3 max-h-48 list-disc space-y-2 overflow-y-auto rounded-2xl bg-white py-3 pl-8 pr-4"
                >
                  <li
                    v-for="typed in item.typedQuestions"
                    :key="typed.question"
                    class="text-sm leading-6 text-squid"
                  >
                    {{ typed.question }}
                    <span
                      v-if="typed.count > 1"
                      class="ml-2 text-xs text-stone-500"
                    >
                      {{ timesLabel(typed.count) }}
                    </span>
                  </li>
                </ol>
              </div>
            </li>
          </ol>
        </div>
      </section>
      <section class="mt-14">
        <h2 class="text-xl font-semibold">
          Published pages
        </h2>
        <p class="mt-2 max-w-2xl text-sm leading-6 text-zinc-600">
          Turn a page on when AskForkie should answer from it. A page that is off stays published for people, and AskForkie leaves it out. It stays in this list until you leave this screen. The next time you open AskForkie, it is under Other pages on this site so you can add it again.
        </p>
        <p
          v-if="pages.length === 0"
          class="mt-6 text-sm text-zinc-500"
        >
          No published page text yet.
        </p>
        <p
          v-else-if="listedPages.length === 0"
          class="mt-6 text-sm text-zinc-500"
        >
          Pages you turned off are under Other pages on this site.
        </p>
        <ul
          v-else
          class="mt-6 grid gap-5 lg:grid-cols-2"
        >
          <li
            v-for="page in listedPages"
            :key="page.categoryId"
            :id="'assistant-page-' + page.categoryId"
            class="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6"
            :class="page.included ? '' : 'opacity-60'"
          >
            <div class="flex items-start justify-between gap-4">
              <div class="min-w-0">
                <p class="text-lg font-semibold">
                  {{ page.name }}
                </p>
                <p class="mt-1 text-xs text-stone-500">
                  {{ page.sections.length === 1 ? "1 section" : page.sections.length + " sections" }}
                </p>
              </div>
              <label class="flex shrink-0 cursor-pointer items-center gap-2 text-sm font-medium text-zinc-700">
                <span>{{ page.included ? "Source" : "Off" }}</span>
                <span class="relative inline-flex h-6 w-11 items-center">
                  <input
                    class="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer appearance-none"
                    type="checkbox"
                    :checked="page.included"
                    :disabled="pending"
                    :aria-label="'Use ' + page.name + ' as a source'"
                    @change="setIncluded(page, $event)"
                  >
                  <span class="h-6 w-11 rounded-full bg-zinc-300 peer-checked:bg-mint peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-mint" />
                  <span class="pointer-events-none absolute left-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
                </span>
              </label>
            </div>
            <ul class="mt-4 flex flex-wrap gap-2">
              <li
                v-for="(section, sectionIndex) in page.sections"
                :key="page.categoryId + '-' + sectionIndex"
                class="rounded-full bg-zinc-100 px-3 py-1.5 text-xs leading-5 text-squid"
              >
                {{ section.title }}
              </li>
            </ul>
          </li>
        </ul>
      </section>
      <section class="mt-14">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="text-xl font-semibold">
            Extra resources
          </h2>
          <button
            class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
            type="button"
            :disabled="pending"
            @click="picker?.click()"
          >
            Upload files
          </button>
          <input
            ref="picker"
            class="hidden"
            type="file"
            multiple
            aria-label="Upload files for AskForkie"
            @change="upload"
          >
        </div>
        <p class="mt-2 max-w-2xl text-sm leading-6 text-zinc-600">
          Files uploaded here are read by AskForkie. Text, PDF, Word, PowerPoint and Excel files can be used.
        </p>
        <p
          v-if="uploadedFiles.length === 0"
          class="mt-6 text-sm text-zinc-500"
        >
          No files yet. Upload one so AskForkie can answer from it.
        </p>
        <ul
          v-else
          class="mt-6 space-y-2"
        >
          <li
            v-for="file in uploadedFiles"
            :key="file.id"
            class="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3"
          >
            <div class="min-w-0">
              <p class="truncate text-sm font-medium">
                {{ file.originalName }}
              </p>
              <p class="text-xs text-zinc-500">
                {{ formatSize(file.sizeBytes) }}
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
        <div
          v-if="availablePages.length > 0"
          class="mt-8"
        >
          <h3 class="text-sm font-semibold">
            Other pages on this site
          </h3>
          <p class="mt-1 max-w-2xl text-sm leading-6 text-zinc-600">
            Hidden pages, and published pages you left off, are not in the list above. Add one when AskForkie should read it too.
          </p>
          <div
            v-if="availablePages.length > 0"
            class="mt-3 flex flex-wrap items-center gap-2"
          >
            <label class="min-w-0 flex-1 text-sm font-medium">
              <span class="sr-only">Page on this site</span>
              <select
                v-model="pageId"
                class="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 font-normal"
              >
                <option
                  v-for="choice in availablePages"
                  :key="choice.categoryId"
                  :value="choice.categoryId"
                >
                  {{ choice.name }}
                </option>
              </select>
            </label>
            <button
              class="rounded-full border border-zinc-300 px-4 py-2 text-sm font-medium disabled:opacity-50"
              type="button"
              :disabled="pending || !pageId"
              @click="addPage"
            >
              Add page
            </button>
            <p
              v-if="pageError"
              class="basis-full text-sm text-red-700"
              role="alert"
            >
              {{ pageError }}
            </p>
          </div>
        </div>
      </section>
    </template>
  </section>
</template>
