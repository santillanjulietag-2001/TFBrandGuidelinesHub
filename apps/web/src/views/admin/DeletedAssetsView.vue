<script setup lang="ts">
import { onMounted, ref } from "vue";
import { api } from "../../api";
import AssetDate from "../../components/AssetDate.vue";
import LoadingSpinner from "../../components/LoadingSpinner.vue";

type DeletedAsset = {
  id: string;
  name: string;
  deletedAt: number;
  categoryName: string | null;
  palette: { role: string; memberIds?: string[] } | null;
};

const assets = ref<DeletedAsset[]>([]);
const error = ref("");
const ready = ref(false);
const restoring = ref("");

onMounted(() => {
  void load();
});

async function load(): Promise<void> {
  error.value = "";
  try {
    assets.value = await api<DeletedAsset[]>("/api/admin/deleted-assets");
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "Deleted assets could not be opened.";
  } finally {
    ready.value = true;
  }
}

async function restore(asset: DeletedAsset): Promise<void> {
  if (restoring.value) {
    return;
  }
  restoring.value = asset.id;
  error.value = "";
  try {
    await api("/api/admin/deleted-assets/" + asset.id + "/restore", { method: "POST" });
    assets.value = assets.value.filter((item) => item.id !== asset.id);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "That asset could not be restored.";
  } finally {
    restoring.value = "";
  }
}
</script>

<template>
  <section class="px-5 py-6 sm:px-8">
    <h1 class="text-3xl font-semibold">
      Deleted assets
    </h1>
    <p class="mt-3 max-w-2xl text-sm leading-6 text-zinc-600">
      Assets removed from the library stay here. Restoring one puts it back in its folder. Text removed from a page stays removed.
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
      label="Opening deleted assets"
    />
    <p
      v-else-if="assets.length === 0"
      class="mt-8 text-sm text-zinc-500"
    >
      Nothing has been deleted.
    </p>
    <ul
      v-else
      class="mt-6 divide-y divide-zinc-200 overflow-hidden rounded-2xl border border-zinc-200 bg-white"
    >
      <li
        v-for="asset in assets"
        :key="asset.id"
        class="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
      >
        <div class="min-w-0">
          <p class="truncate font-medium">
            {{ asset.name }}
          </p>
          <p class="text-sm text-zinc-500">
            {{ asset.categoryName || "No folder" }}
            <template v-if="asset.palette?.role === 'group'">
              · Includes its colors
            </template>
          </p>
          <AssetDate :value="asset.deletedAt" />
        </div>
        <button
          class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
          type="button"
          :disabled="restoring === asset.id"
          @click="restore(asset)"
        >
          {{ restoring === asset.id ? "Restoring…" : "Restore" }}
        </button>
      </li>
    </ul>
  </section>
</template>
