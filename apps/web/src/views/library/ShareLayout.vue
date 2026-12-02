<script setup lang="ts">
import { computed, onBeforeUnmount, provide, reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { api } from "../../api";
import BrandMark from "../../components/BrandMark.vue";
import LoadingSpinner from "../../components/LoadingSpinner.vue";
import { keepRequestFormForTesting } from "../../hub-access";
import { useSessionStore } from "../../stores/session";
import type { PublicAsset, PublicCatalog } from "./LibraryLayout.vue";

type Category = PublicCatalog["categories"][number];

const route = useRoute();
const session = useSessionStore();
const token = computed(() => (typeof route.params.token === "string" ? route.params.token : ""));
const hubOpen = ref(false);
const catalog = reactive<PublicCatalog>({
  categories: [],
  assets: [],
  outlines: [],
  share: null,
  error: "",
  ready: false,
});
let pollTimer = 0;

provide("publicCatalog", catalog);
provide("hubOpen", hubOpen);
provide("refreshHubAccess", refreshHubAccess);

watch(token, () => {
  void load();
}, { immediate: true });

watch(() => route.fullPath, () => {
  void refreshHubAccess();
}, { immediate: true });

onBeforeUnmount(() => {
  window.clearInterval(pollTimer);
});

async function refreshHubAccess(): Promise<void> {
  if (keepRequestFormForTesting) {
    hubOpen.value = false;
    window.clearInterval(pollTimer);
    pollTimer = 0;
    return;
  }
  if (session.status === "unknown") {
    await session.load();
  }
  if (session.user) {
    hubOpen.value = true;
    window.clearInterval(pollTimer);
    pollTimer = 0;
    return;
  }
  try {
    const current = await api<{ status: string }>("/api/access");
    hubOpen.value = current.status === "approved";
    if (current.status === "pending" && pollTimer === 0) {
      pollTimer = window.setInterval(() => {
        void refreshHubAccess();
      }, 4000);
    }
    if (current.status !== "pending") {
      window.clearInterval(pollTimer);
      pollTimer = 0;
    }
  } catch {
    hubOpen.value = false;
  }
}

async function load(): Promise<void> {
  catalog.ready = false;
  catalog.error = "";
  catalog.assets = [];
  catalog.categories = [];
  catalog.outlines = [];
  catalog.share = null;
  try {
    const loaded = await api<{ categories: Category[]; assets: PublicAsset[]; share?: PublicCatalog["share"] }>(
      "/api/share/" + encodeURIComponent(token.value),
    );
    catalog.categories = loaded.categories;
    catalog.assets = loaded.assets;
    catalog.share = loaded.share ?? null;
  } catch (caught) {
    catalog.error = caught instanceof Error ? caught.message : "This link is not available.";
  } finally {
    catalog.ready = true;
  }
}
</script>

<template>
  <div class="min-h-screen bg-white text-squid">
    <header class="border-b border-zinc-200 bg-white">
      <div class="px-5 py-4 sm:px-8">
        <router-link
          v-if="hubOpen"
          class="inline-flex min-w-0 rounded-lg"
          to="/library"
          title="Open the Brand Hub"
        >
          <BrandMark row />
        </router-link>
        <BrandMark
          v-else
          row
        />
      </div>
    </header>
    <LoadingSpinner
      v-if="!catalog.ready"
      class="min-h-[50vh] justify-center"
      label="Opening"
    />
    <section
      v-else-if="catalog.error"
      class="px-5 py-8 sm:px-8"
    >
      <h1 class="text-3xl font-semibold text-mint">
        Simplified
      </h1>
      <p class="mt-3 text-sm text-zinc-600">
        {{ catalog.error }}
      </p>
    </section>
    <router-view v-else />
  </div>
</template>
