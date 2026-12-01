<script setup lang="ts">
import { sectionRows } from "@tfhub/shared";
import { computed, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { api } from "../../api";
import AssistantPanel from "../../components/AssistantPanel.vue";
import BackButton from "../../components/BackButton.vue";
import BrandMark from "../../components/BrandMark.vue";
import DownloadPrompt from "../../components/DownloadPrompt.vue";
import GlobalSearch from "../../components/GlobalSearch.vue";
import { useSessionStore } from "../../stores/session";
import LibraryGate from "./LibraryGate.vue";

type Category = {
  id: string;
  parentId: string | null;
  name: string;
  description: string;
  sortOrder: number;
  cover?: "" | "image" | "svg" | "palette";
  coverAssetId?: string;
};

type AssetFile = { originalName: string; contentType: string; sizeBytes: number } | null;

export type PublicAsset = {
  id: string;
  name: string;
  description: string;
  createdAt?: string;
  categoryId: string | null;
  featured: boolean;
  includeInSimplified?: boolean;
  tags: string[];
  colors: { label: string; value: string }[];
  fonts: { id: string; style: string; file: AssetFile }[];
  downloads?: { id: string; name: string; href?: string | null; file: AssetFile }[];
  pack?: boolean;
  file: AssetFile;
  palette: { role: "group"; memberIds: string[] } | { role: "member"; groupId: string } | null;
  link?: string | null;
  combination?: { categoryId: string; id: string; label: string; note: string; colorIds: string[] } | null;
};

export type PublicSection = { id: string; title: string; parentId?: string };

export type PublicShare = {
  name: string;
  expiresOn: string;
};

export type PublicCatalog = {
  categories: Category[];
  assets: PublicAsset[];
  outlines: { categoryId: string; sections: PublicSection[] }[];
  share: PublicShare | null;
  error: string;
  ready: boolean;
};

const catalog = reactive<PublicCatalog>({
  categories: [],
  assets: [],
  outlines: [],
  share: null,
  error: "",
  ready: false,
});

const route = useRoute();
const session = useSessionStore();
const access = ref<"checking" | "none" | "pending" | "approved" | "declined">("checking");
const accessName = ref("");
const accessDeclineReason = ref("");
const menuOpen = ref(false);
const openIds = ref<string[]>([]);
const backFallback = computed(() => (
  route.name === "public-folder" || route.name === "public-assets" ? "/library" : "/"
));
const assetsActive = computed(() => route.name === "public-assets");
const folderId = computed(() => (typeof route.params.folderId === "string" ? route.params.folderId : ""));
const sectionId = computed(() => (typeof route.query.section === "string" ? route.query.section : ""));
const roots = computed(() =>
  catalog.categories
    .filter((category) => category.parentId === null)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name)),
);

provide("publicCatalog", catalog);

watch(() => route.fullPath, () => {
  if (window.matchMedia("(max-width: 767px)").matches) {
    menuOpen.value = false;
  }
});

function childrenOf(id: string): Category[] {
  return catalog.categories
    .filter((category) => category.parentId === id)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
}

function sectionsOf(id: string): PublicSection[] {
  return catalog.outlines.find((outline) => outline.categoryId === id)?.sections ?? [];
}

function canExpand(id: string): boolean {
  return childrenOf(id).length > 0 || sectionsOf(id).length > 0;
}

function toggleFolder(id: string): void {
  openIds.value = openIds.value.includes(id)
    ? openIds.value.filter((item) => item !== id)
    : [...openIds.value, id];
}

function toggleMenu(): void {
  menuOpen.value = !menuOpen.value;
  if (menuOpen.value && folderId.value && !openIds.value.includes(folderId.value)) {
    openIds.value = [...openIds.value, folderId.value];
  }
}

function onKey(event: KeyboardEvent): void {
  if (event.key === "Escape" && menuOpen.value) {
    menuOpen.value = false;
  }
}

async function loadCatalog(): Promise<void> {
  catalog.error = "";
  try {
    const loaded = await api<Pick<PublicCatalog, "categories" | "assets" | "outlines">>("/api/library");
    catalog.categories = loaded.categories;
    catalog.assets = loaded.assets;
    catalog.outlines = loaded.outlines;
    access.value = "approved";
  } catch (caught) {
    catalog.error = caught instanceof Error ? caught.message : "The library could not be opened.";
  } finally {
    catalog.ready = true;
  }
}

async function onResolved(status: "pending" | "approved" | "declined", declineReason = ""): Promise<void> {
  accessDeclineReason.value = status === "declined" ? declineReason : "";
  if (status === "approved") {
    await loadCatalog();
    return;
  }
  access.value = status;
}

onMounted(async () => {
  window.addEventListener("keydown", onKey);
  if (session.status === "unknown") {
    await session.load();
  }
  if (session.user) {
    await loadCatalog();
    return;
  }
  try {
    const current = await api<{ status: "none" | "pending" | "approved" | "declined"; name: string; declineReason?: string }>("/api/access");
    accessName.value = current.name;
    accessDeclineReason.value = current.status === "declined" ? (current.declineReason ?? "") : "";
    if (current.status === "approved") {
      await loadCatalog();
      return;
    }
    access.value = current.status;
  } catch {
    access.value = "none";
  }
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKey);
});
</script>

<template>
  <p
    v-if="access === 'checking'"
    class="px-5 py-8 text-sm text-zinc-500"
  >
    Opening…
  </p>
  <LibraryGate
    v-else-if="access !== 'approved'"
    :status="access"
    :visitor="accessName"
    :decline-reason="accessDeclineReason"
    @resolved="onResolved"
  />
  <div
    v-else
    class="min-h-screen bg-white text-squid md:flex"
  >
    <button
      v-if="menuOpen"
      class="fixed inset-0 z-30 bg-squid/40 md:hidden"
      type="button"
      aria-label="Close menu"
      @click="menuOpen = false"
    />
    <aside
      v-if="menuOpen"
      class="fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-zinc-200 bg-white md:sticky md:top-0 md:z-0 md:h-screen"
    >
      <div class="flex items-center justify-between px-4 py-4">
        <p class="min-w-0 truncate text-sm font-semibold text-mint">
          TheFork Brand Guidelines Hub
        </p>
        <button
          class="grid h-8 w-8 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-100"
          type="button"
          aria-label="Close menu"
          @click="menuOpen = false"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4 4l8 8M12 4l-8 8"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>
      <nav
        class="min-h-0 flex-1 overflow-y-auto px-3 pb-6 text-sm"
        aria-label="Library"
      >
        <router-link
          class="block rounded-lg px-3 py-2"
          :class="route.name === 'public-library' ? 'bg-pea font-semibold text-squid' : 'text-squid hover:bg-parsnip'"
          to="/library"
        >
          Home
        </router-link>
        <router-link
          class="mt-0.5 block rounded-lg px-3 py-2"
          :class="assetsActive ? 'bg-pea font-semibold text-squid' : 'text-squid hover:bg-parsnip'"
          to="/library/assets"
        >
          All assets
        </router-link>
        <div
          v-for="category in roots"
          :key="category.id"
          class="mt-0.5"
        >
          <div class="flex items-center">
            <button
              v-if="canExpand(category.id)"
              class="grid h-7 w-7 shrink-0 place-items-center text-zinc-400"
              type="button"
              :aria-label="(openIds.includes(category.id) ? 'Collapse ' : 'Expand ') + category.name"
              @click="toggleFolder(category.id)"
            >
              {{ openIds.includes(category.id) ? "▾" : "▸" }}
            </button>
            <router-link
              class="min-w-0 flex-1 truncate rounded-lg px-3 py-1.5"
              :class="folderId === category.id ? 'bg-pea font-semibold text-squid' : 'text-squid hover:bg-parsnip'"
              :to="'/library/' + category.id"
            >
              {{ category.name }}
            </router-link>
          </div>
          <div v-if="openIds.includes(category.id)">
            <div
              v-for="child in childrenOf(category.id)"
              :key="child.id"
              class="ml-7"
            >
              <div class="flex items-center">
                <button
                  v-if="canExpand(child.id)"
                  class="grid h-7 w-7 shrink-0 place-items-center text-zinc-400"
                  type="button"
                  :aria-label="(openIds.includes(child.id) ? 'Collapse ' : 'Expand ') + child.name"
                  @click="toggleFolder(child.id)"
                >
                  {{ openIds.includes(child.id) ? "▾" : "▸" }}
                </button>
                <router-link
                  class="min-w-0 flex-1 truncate rounded-lg px-3 py-1.5"
                  :class="folderId === child.id ? 'bg-pea font-semibold text-squid' : 'text-squid hover:bg-parsnip'"
                  :to="'/library/' + child.id"
                >
                  {{ child.name }}
                </router-link>
              </div>
              <ul
                v-if="openIds.includes(child.id) && sectionsOf(child.id).length"
                class="mb-1 ml-9"
              >
                <li
                  v-for="entry in sectionRows(sectionsOf(child.id))"
                  :key="entry.section.id"
                  :class="entry.depth ? 'ml-4' : ''"
                >
                  <router-link
                    class="block truncate rounded-lg px-3 py-1"
                    :class="folderId === child.id && sectionId === entry.section.id ? 'bg-pea font-semibold text-squid' : 'text-squid/80 hover:bg-parsnip'"
                    :title="entry.section.title"
                    :to="{ path: '/library/' + child.id, query: { section: entry.section.id } }"
                  >
                    {{ entry.section.title }}
                  </router-link>
                </li>
              </ul>
            </div>
            <ul
              v-if="sectionsOf(category.id).length"
              class="mb-1 ml-9"
            >
              <li
                v-for="entry in sectionRows(sectionsOf(category.id))"
                :key="entry.section.id"
                :class="entry.depth ? 'ml-4' : ''"
              >
                <router-link
                  class="block truncate rounded-lg px-3 py-1"
                  :class="folderId === category.id && sectionId === entry.section.id ? 'bg-pea font-semibold text-squid' : 'text-squid/80 hover:bg-parsnip'"
                  :title="entry.section.title"
                  :to="{ path: '/library/' + category.id, query: { section: entry.section.id } }"
                >
                  {{ entry.section.title }}
                </router-link>
              </li>
            </ul>
          </div>
        </div>
      </nav>
    </aside>
    <div class="min-w-0 flex-1">
      <header class="sticky top-0 z-20 border-b border-zinc-200 bg-white">
        <div class="flex items-center justify-between gap-4 px-5 py-3 sm:px-8">
          <div class="flex min-w-0 items-center gap-3">
            <button
              class="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-zinc-200 text-squid hover:bg-parsnip"
              type="button"
              :aria-expanded="menuOpen"
              :aria-label="menuOpen ? 'Close menu' : 'Open menu'"
              @click="toggleMenu"
            >
              <svg
                class="h-4 w-4"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M2.5 4h11M2.5 8h11M2.5 12h11"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                />
              </svg>
            </button>
            <BackButton :fallback="backFallback" />
            <router-link
              class="min-w-0"
              to="/library"
            >
              <BrandMark row />
            </router-link>
          </div>
          <div class="flex shrink-0 items-center gap-4">
            <router-link
              class="text-sm font-semibold text-mint"
              to="/"
            >
              Hub
            </router-link>
            <router-link
              class="text-sm font-semibold text-mint"
              to="/admin"
            >
              Admin
            </router-link>
          </div>
        </div>
        <div class="px-5 pb-3 sm:px-8">
          <GlobalSearch scope="library" />
        </div>
      </header>
      <main>
        <p
          v-if="catalog.error"
          class="px-5 py-6 text-sm text-red-700"
          role="alert"
        >
          {{ catalog.error }}
        </p>
        <p
          v-else-if="!catalog.ready"
          class="px-5 py-6 text-sm text-zinc-500"
        >
          Opening the library…
        </p>
        <router-view v-else />
      </main>
    </div>
    <AssistantPanel />
    <DownloadPrompt />
  </div>
</template>
