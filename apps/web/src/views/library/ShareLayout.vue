<script setup lang="ts">
import { computed, provide, reactive, watch } from "vue";
import { useRoute } from "vue-router";
import { api } from "../../api";
import BrandMark from "../../components/BrandMark.vue";
import type { PublicAsset, PublicCatalog } from "./LibraryLayout.vue";

type Category = PublicCatalog["categories"][number];

const route = useRoute();
const token = computed(() => (typeof route.params.token === "string" ? route.params.token : ""));
const catalog = reactive<PublicCatalog>({
  categories: [],
  assets: [],
  outlines: [],
  error: "",
  ready: false,
});

provide("publicCatalog", catalog);

watch(token, () => {
  void load();
}, { immediate: true });

async function load(): Promise<void> {
  catalog.ready = false;
  catalog.error = "";
  catalog.assets = [];
  catalog.categories = [];
  catalog.outlines = [];
  try {
    const loaded = await api<{ categories: Category[]; assets: PublicAsset[] }>(
      "/api/share/" + encodeURIComponent(token.value),
    );
    catalog.categories = loaded.categories;
    catalog.assets = loaded.assets;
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
        <BrandMark row />
      </div>
    </header>
    <p
      v-if="!catalog.ready"
      class="px-5 py-8 text-sm text-zinc-500 sm:px-8"
    >
      Opening…
    </p>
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
