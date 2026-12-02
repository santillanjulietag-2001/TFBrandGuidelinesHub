<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { api } from "../api";
import AssetDate from "./AssetDate.vue";
import LoadingSpinner from "./LoadingSpinner.vue";

type SearchRecord = {
  kind: "asset" | "guide";
  id: string;
  title: string;
  detail: string;
  text: string;
  categoryId: string | null;
  sectionId: string | null;
  assetId: string | null;
  paletteId: string | null;
  status: string;
  createdAt?: string;
};

const props = defineProps<{ scope: "admin" | "library" }>();

const router = useRouter();
const root = ref<HTMLElement | null>(null);
const query = ref("");
const open = ref(false);
const active = ref(0);
const records = ref<SearchRecord[]>([]);
const loading = ref(false);
const failed = ref("");
let loadedAt = 0;
let request = 0;

const needle = computed(() => query.value.trim().toLowerCase());
const visible = computed(() => open.value && needle.value.length >= 2);

const ranked = computed(() => {
  const term = needle.value;
  if (term.length < 2) {
    return [];
  }
  return records.value
    .filter((record) => matches(record, term))
    .sort((left, right) => rank(left, term) - rank(right, term) || left.title.localeCompare(right.title));
});

const assetHits = computed(() => ranked.value.filter((record) => record.kind === "asset").slice(0, 8));
const guideHits = computed(() => ranked.value.filter((record) => record.kind === "guide").slice(0, 8));
const flat = computed(() => [...assetHits.value, ...guideHits.value]);

watch(flat, () => {
  active.value = 0;
});

watch(needle, (term) => {
  if (term.length >= 2) {
    open.value = true;
    void load();
  }
});

function matches(record: SearchRecord, term: string): boolean {
  return matchAt(record.title + " " + record.text, term) >= 0;
}

function matchAt(source: string, term: string): number {
  const lower = source.toLowerCase();
  if (term.includes(" ")) {
    return lower.indexOf(term);
  }
  const found = new RegExp("(?:^|[^a-z0-9])(" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "i").exec(lower);
  if (!found || !found[1]) {
    return -1;
  }
  return found.index + found[0].length - found[1].length;
}

function rank(record: SearchRecord, term: string): number {
  const title = record.title.toLowerCase();
  if (title === term) {
    return 0;
  }
  if (title.startsWith(term)) {
    return 1;
  }
  if (matchAt(title, term) >= 0) {
    return 2;
  }
  return 3;
}

function snippet(record: SearchRecord): { before: string; match: string; after: string } {
  const source = record.text || record.title;
  const term = needle.value;
  const at = matchAt(source, term);
  if (at < 0) {
    return { before: source.slice(0, 140), match: "", after: "" };
  }
  const start = Math.max(0, at - 48);
  const end = Math.min(source.length, at + term.length + 72);
  return {
    before: (start > 0 ? "…" : "") + source.slice(start, at),
    match: source.slice(at, at + term.length),
    after: source.slice(at + term.length, end) + (end < source.length ? "…" : ""),
  };
}

async function load(): Promise<void> {
  if (records.value.length > 0 && Date.now() - loadedAt < 20000) {
    return;
  }
  const ticket = ++request;
  loading.value = records.value.length === 0;
  failed.value = "";
  try {
    const path = props.scope === "admin" ? "/api/admin/search" : "/api/library/search";
    const body = await api<{ records: SearchRecord[] }>(path);
    if (ticket !== request) {
      return;
    }
    records.value = body.records;
    loadedAt = Date.now();
  } catch (caught) {
    if (ticket !== request) {
      return;
    }
    failed.value = caught instanceof Error ? caught.message : "Search could not be loaded.";
  } finally {
    if (ticket === request) {
      loading.value = false;
    }
  }
}

function onFocus(): void {
  open.value = true;
  void load();
}

function onKey(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    query.value = "";
    open.value = false;
    return;
  }
  if (!visible.value || flat.value.length === 0) {
    return;
  }
  if (event.key === "ArrowDown") {
    event.preventDefault();
    active.value = (active.value + 1) % flat.value.length;
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    active.value = (active.value - 1 + flat.value.length) % flat.value.length;
  } else if (event.key === "Enter") {
    event.preventDefault();
    const record = flat.value[active.value];
    if (record) {
      choose(record);
    }
  }
}

function choose(record: SearchRecord): void {
  query.value = "";
  open.value = false;
  if (props.scope === "library") {
    if (record.kind === "asset") {
      const folder = record.categoryId ? "/library/" + record.categoryId : "/library/assets";
      void router.push(record.assetId ? folder + "#asset-" + record.assetId : folder);
      return;
    }
    void router.push({
      path: "/library/" + record.categoryId,
      query: record.sectionId ? { section: record.sectionId } : {},
    });
    return;
  }
  if (record.kind === "asset" && record.paletteId && record.id === record.paletteId) {
    void router.push({ path: "/admin/palettes/" + record.paletteId });
    return;
  }
  if (record.kind === "asset" && record.status === "draft") {
    void router.push({ path: "/admin/drafts", query: { find: record.id } });
    return;
  }
  if (record.kind === "asset") {
    void router.push({
      path: "/admin",
      query: { ...(record.categoryId ? { folder: record.categoryId } : {}), ...(record.assetId ? { find: record.assetId } : {}) },
    });
    return;
  }
  void router.push({
    path: "/admin",
    query: {
      ...(record.categoryId ? { folder: record.categoryId } : {}),
      ...(record.sectionId ? { section: record.sectionId } : {}),
    },
  });
}

function onPointerDown(event: PointerEvent): void {
  const target = event.target;
  if (root.value && target instanceof Node && root.value.contains(target)) {
    return;
  }
  open.value = false;
}

onMounted(() => {
  document.addEventListener("pointerdown", onPointerDown);
});

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", onPointerDown);
});
</script>

<template>
  <div
    ref="root"
    class="relative"
  >
    <label class="relative block">
      <span class="sr-only">Search assets and guidelines</span>
      <svg
        class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        <circle
          cx="7"
          cy="7"
          r="4.25"
          stroke="currentColor"
          stroke-width="1.5"
        />
        <path
          d="M10.4 10.4 13.5 13.5"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        />
      </svg>
      <input
        v-model="query"
        class="h-10 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-3 text-sm text-squid outline-none placeholder:text-zinc-400 focus:border-mint"
        type="search"
        placeholder="Search assets and guidelines"
        autocomplete="off"
        spellcheck="false"
        role="combobox"
        aria-autocomplete="list"
        aria-controls="global-search-results"
        :aria-expanded="visible"
        @focus="onFocus"
        @keydown="onKey"
      >
    </label>
    <div
      v-if="visible"
      id="global-search-results"
      class="absolute left-0 right-0 top-full z-40 mt-2 max-h-[min(28rem,70vh)] overflow-y-auto rounded-xl border border-zinc-200 bg-white p-2 shadow-lg"
      role="listbox"
    >
      <LoadingSpinner
        v-if="loading"
        class="px-3 py-3"
        label="Looking through the library"
      />
      <p
        v-else-if="failed"
        class="px-3 py-2 text-sm text-red-700"
        role="alert"
      >
        {{ failed }}
      </p>
      <p
        v-else-if="flat.length === 0"
        class="px-3 py-2 text-sm text-zinc-500"
      >
        Nothing matches that search.
      </p>
      <template v-else>
        <section v-if="assetHits.length">
          <h2 class="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
            Assets
          </h2>
          <button
            v-for="record in assetHits"
            :id="'search-' + record.id"
            :key="record.id"
            class="block w-full rounded-lg px-3 py-2 text-left"
            :class="flat[active]?.id === record.id ? 'bg-parsnip' : 'hover:bg-zinc-50'"
            type="button"
            role="option"
            :aria-selected="flat[active]?.id === record.id"
            @mouseenter="active = flat.findIndex((item) => item.id === record.id)"
            @click="choose(record)"
          >
            <span class="block truncate text-sm font-medium text-squid">{{ record.title }}</span>
            <span class="block truncate text-xs text-zinc-500">{{ record.detail }}</span>
            <AssetDate :value="record.createdAt" />
          </button>
        </section>
        <section v-if="guideHits.length">
          <h2 class="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
            Guidelines
          </h2>
          <button
            v-for="record in guideHits"
            :id="'search-' + record.id"
            :key="record.id"
            class="block w-full rounded-lg px-3 py-2 text-left"
            :class="flat[active]?.id === record.id ? 'bg-parsnip' : 'hover:bg-zinc-50'"
            type="button"
            role="option"
            :aria-selected="flat[active]?.id === record.id"
            @mouseenter="active = flat.findIndex((item) => item.id === record.id)"
            @click="choose(record)"
          >
            <span class="block truncate text-sm font-medium text-squid">{{ record.title }}</span>
            <span class="block truncate text-xs text-zinc-500">{{ record.detail }}</span>
            <span class="mt-0.5 block truncate text-xs text-zinc-600">
              {{ snippet(record).before }}<mark class="bg-transparent font-semibold text-mint">{{ snippet(record).match }}</mark>{{ snippet(record).after }}
            </span>
          </button>
        </section>
      </template>
    </div>
  </div>
</template>
