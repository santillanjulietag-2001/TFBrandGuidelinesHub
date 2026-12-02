<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api";
import AssetDate from "../../components/AssetDate.vue";
import LoadingSpinner from "../../components/LoadingSpinner.vue";
import PeoplePicker from "../../components/PeoplePicker.vue";
import RichTextEditor from "../../components/RichTextEditor.vue";
import SimplifiedToggle from "../../components/SimplifiedToggle.vue";
import { type WorkspaceMember } from "../../members";
import { useSessionStore } from "../../stores/session";

type ColorValue = { label: string; value: string };
type PaletteLink = { role: "group"; memberIds: string[] } | { role: "member"; groupId: string } | null;
type Asset = {
  id: string;
  name: string;
  createdAt?: string;
  description: string;
  usageInstructions: string;
  categoryId: string | null;
  subBrandId: string | null;
  status: "draft" | "published" | "archived";
  includeInSimplified: boolean;
  featured: boolean;
  creator?: string;
  tags: string[];
  colors: ColorValue[];
  fonts: { id: string; style: string }[];
  file: { originalName: string } | null;
  palette: PaletteLink;
};
type Draft = {
  asset: Asset;
  name: string;
  description: string;
  hex: string;
  rgb: string;
  cmyk: string;
  pantone: string;
  ral: string;
};

const route = useRoute();
const router = useRouter();
const session = useSessionStore();
const palette = ref<Asset | null>(null);
const drafts = ref<Draft[]>([]);
const members = ref<WorkspaceMember[]>([]);
const error = ref("");
const loading = ref(true);
const saving = ref(false);

const paletteId = computed(() => (typeof route.params.id === "string" ? route.params.id : ""));

function valueOf(colors: ColorValue[], label: string): string {
  return colors.find((color) => color.label.toLowerCase() === label.toLowerCase())?.value ?? "";
}

function swatchHex(hex: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(hex.trim()) ? hex.trim() : "#e4e4e7";
}

function toDraft(asset: Asset): Draft {
  return {
    asset,
    name: asset.name,
    description: asset.description,
    hex: valueOf(asset.colors, "HEX"),
    rgb: valueOf(asset.colors, "RGB"),
    cmyk: valueOf(asset.colors, "CMYK"),
    pantone: valueOf(asset.colors, "Pantone"),
    ral: valueOf(asset.colors, "RAL"),
  };
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = "";
  try {
    const [rows, memberRows] = await Promise.all([
      api<Asset[]>("/api/admin/assets"),
      api<WorkspaceMember[]>("/api/admin/members").catch(() => [] as WorkspaceMember[]),
    ]);
    members.value = memberRows;
    const group = rows.find((asset) => asset.id === paletteId.value && asset.palette?.role === "group");
    if (!group || group.palette?.role !== "group") {
      palette.value = null;
      drafts.value = [];
      error.value = "This palette could not be found.";
      return;
    }
    palette.value = group;
    const byId = new Map(rows.map((asset) => [asset.id, asset]));
    drafts.value = group.palette.memberIds.flatMap((id) => {
      const member = byId.get(id);
      return member ? [toDraft(member)] : [];
    });
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The palette could not be loaded.";
  } finally {
    loading.value = false;
  }
}

function colorRows(draft: Draft): ColorValue[] {
  const standard = [
    { label: "HEX", value: draft.hex.trim() },
    { label: "RGB", value: draft.rgb.trim() },
    { label: "CMYK", value: draft.cmyk.trim() },
    { label: "Pantone", value: draft.pantone.trim() },
    { label: "RAL", value: draft.ral.trim() },
  ].filter((row) => row.value);
  const extras = draft.asset.colors.filter((row) => !["hex", "rgb", "cmyk", "pantone", "ral"].includes(row.label.toLowerCase()));
  return [...standard, ...extras];
}

function paletteListLocation(): { name: "drafts"; query: { saved: string } } | { path: "/admin"; query: { saved: string; folder?: string } } {
  if (palette.value?.status === "draft") {
    return { name: "drafts", query: { saved: "palette" } };
  }
  const folder = palette.value?.categoryId ?? (typeof route.query.folder === "string" ? route.query.folder : "");
  return folder
    ? { path: "/admin", query: { folder, saved: "palette" } }
    : { path: "/admin", query: { saved: "palette" } };
}

async function setCreator(asset: Asset, creator: string): Promise<void> {
  const previous = asset.creator ?? "";
  asset.creator = creator;
  try {
    const saved = await api<Asset>("/api/admin/assets/" + asset.id + "/creator", {
      method: "PATCH",
      body: JSON.stringify({ creator }),
    });
    asset.creator = saved.creator ?? "";
  } catch (caught) {
    asset.creator = previous;
    error.value = caught instanceof Error ? caught.message : "The creator could not be saved.";
  }
}

async function toggleSimplified(asset: Asset, includeInSimplified: boolean): Promise<void> {
  const previous = asset.includeInSimplified;
  asset.includeInSimplified = includeInSimplified;
  try {
    const saved = await api<Asset>("/api/admin/assets/" + asset.id + "/simplified", {
      method: "PATCH",
      body: JSON.stringify({ includeInSimplified }),
    });
    asset.includeInSimplified = saved.includeInSimplified;
  } catch (caught) {
    asset.includeInSimplified = previous;
    error.value = caught instanceof Error ? caught.message : "The simplified version could not be updated.";
  }
}

async function save(): Promise<void> {
  error.value = "";
  if (drafts.value.some((draft) => !draft.name.trim())) {
    error.value = "Each color needs a name.";
    return;
  }
  saving.value = true;
  try {
    for (const draft of drafts.value) {
      const saved = await api<Asset>("/api/admin/assets/" + draft.asset.id, {
        method: "PATCH",
        body: JSON.stringify({
          name: draft.name.trim(),
          description: draft.description,
          usageInstructions: draft.asset.usageInstructions,
          categoryId: draft.asset.categoryId,
          subBrandId: draft.asset.subBrandId,
          status: draft.asset.status,
          includeInSimplified: draft.asset.includeInSimplified,
          featured: draft.asset.featured,
          tags: draft.asset.tags,
          colors: colorRows(draft),
          fonts: draft.asset.fonts.map((font) => ({ id: font.id, style: font.style })),
        }),
      });
      draft.asset = saved;
      draft.name = saved.name;
      draft.description = saved.description;
    }
    await router.push(paletteListLocation());
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The colors could not be saved.";
  } finally {
    saving.value = false;
  }
}

async function removeColor(draft: Draft): Promise<void> {
  if (!window.confirm('Delete "' + draft.name.trim() + '"? It leaves the library and stays in Deleted assets, where you can restore it.')) {
    return;
  }
  error.value = "";
  try {
    await api("/api/admin/assets/" + draft.asset.id, { method: "DELETE" });
    drafts.value = drafts.value.filter((item) => item.asset.id !== draft.asset.id);
    if (palette.value?.palette?.role === "group") {
      palette.value = {
        ...palette.value,
        palette: {
          role: "group",
          memberIds: palette.value.palette.memberIds.filter((id) => id !== draft.asset.id),
        },
      };
    }
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "That color could not be removed.";
  }
}

onMounted(() => {
  void load();
});
</script>

<template>
  <section class="px-5 py-6 sm:px-8">
    <h1 class="text-3xl font-medium tracking-tight">
      {{ palette?.name ?? "Palette" }}
    </h1>
    <SimplifiedToggle
      v-if="palette"
      class="mt-4"
      :checked="palette.includeInSimplified"
      @change="toggleSimplified(palette, $event)"
    />
    <PeoplePicker
      v-if="palette"
      class="mt-3 max-w-xs"
      compact
      :model-value="palette.creator ?? ''"
      :members="members"
      :current-user-id="session.user?.id ?? ''"
      @update:model-value="setCreator(palette, $event)"
    />
    <p class="mt-3 max-w-2xl text-sm leading-6 text-zinc-600">
      These colors were split from one file. Each color is its own asset in the library. Fill in the values for every color here.
    </p>
    <p
      v-if="palette?.file"
      class="mt-2 text-sm text-zinc-500"
    >
      Source file: {{ palette.file.originalName }}
    </p>
    <LoadingSpinner
      v-if="loading"
      class="mt-10 min-h-40 justify-center"
      label="Loading the palette"
    />
    <p
      v-if="error"
      class="mt-6 text-sm text-red-700"
      role="alert"
    >
      {{ error }}
    </p>
    <div
      v-if="!loading && palette && drafts.length === 0"
      class="mt-8 text-sm text-zinc-500"
    >
      This palette has no colors left.
    </div>
    <article
      v-for="draft in drafts"
      :key="draft.asset.id"
      class="mt-5 max-w-2xl rounded-2xl border border-zinc-200 bg-white p-5"
    >
      <div class="flex items-start gap-4">
        <span
          class="h-16 w-16 shrink-0 rounded-xl border border-zinc-200"
          :style="{ backgroundColor: swatchHex(draft.hex) }"
        />
        <label class="block min-w-0 flex-1 text-sm font-medium">
          Name
          <input
            v-model="draft.name"
            class="mt-2 w-full rounded-xl border border-zinc-300 px-3 py-2 font-normal"
            maxlength="180"
            required
          >
          <AssetDate
            class="mt-2 font-normal"
            :value="draft.asset.createdAt"
          />
          <SimplifiedToggle
            class="mt-2 font-normal"
            :checked="draft.asset.includeInSimplified"
            @change="toggleSimplified(draft.asset, $event)"
          />
          <PeoplePicker
            class="mt-2 font-normal"
            compact
            :model-value="draft.asset.creator ?? ''"
            :members="members"
            :current-user-id="session.user?.id ?? ''"
            @update:model-value="setCreator(draft.asset, $event)"
          />
        </label>
      </div>
      <div class="mt-4 block text-sm font-medium">
        Description
        <RichTextEditor
          v-model="draft.description"
          class="mt-2"
          :rows="2"
        />
      </div>
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <label class="block text-sm font-medium">
          HEX
          <input
            v-model="draft.hex"
            class="mt-2 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono font-normal"
            maxlength="80"
            placeholder="#00665E"
          >
        </label>
        <label class="block text-sm font-medium">
          RGB
          <input
            v-model="draft.rgb"
            class="mt-2 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono font-normal"
            maxlength="80"
            placeholder="0, 102, 94"
          >
        </label>
        <label class="block text-sm font-medium">
          CMYK
          <input
            v-model="draft.cmyk"
            class="mt-2 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono font-normal"
            maxlength="80"
            placeholder="100, 0, 50, 40"
          >
        </label>
        <label class="block text-sm font-medium">
          Pantone
          <input
            v-model="draft.pantone"
            class="mt-2 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono font-normal"
            maxlength="80"
            placeholder="3292 C"
          >
        </label>
        <label class="block text-sm font-medium">
          RAL
          <input
            v-model="draft.ral"
            class="mt-2 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono font-normal"
            maxlength="80"
            placeholder="RAL 6026"
          >
        </label>
      </div>
      <div class="mt-4 flex flex-wrap gap-3">
        <router-link
          class="text-sm font-medium"
          :to="'/admin/assets/' + draft.asset.id"
        >
          More details
        </router-link>
        <button
          class="text-sm text-red-700"
          type="button"
          @click="removeColor(draft)"
        >
          Remove from palette
        </button>
      </div>
    </article>
    <button
      v-if="drafts.length"
      class="mt-6 rounded-full bg-pea px-5 py-2.5 text-sm font-bold tracking-tight text-squid disabled:opacity-60"
      type="button"
      :disabled="saving"
      @click="save"
    >
      {{ saving ? "Saving…" : "Save colors" }}
    </button>
  </section>
</template>
