<script setup lang="ts">
import { normalizeAssetLink } from "@tfhub/shared";
import { computed, ref, watch } from "vue";
import { api } from "../api";
import { createAssetFromFile, type UploadedAsset } from "../upload-asset";

const props = defineProps<{
  open: boolean;
  categoryId: string | null;
  status: "draft" | "published";
  allowPalette?: boolean;
}>();

const emit = defineEmits<{
  close: [];
  busy: [value: boolean];
  created: [asset: UploadedAsset];
  uploaded: [assets: UploadedAsset[]];
  palette: [];
  pack: [];
}>();

const dragging = ref(false);
const uploading = ref(false);
const uploadError = ref("");
const addingLink = ref(false);
const linkDraft = ref("https://");
const linkName = ref("");
const linkError = ref("");
const savingLink = ref(false);
const busy = computed(() => uploading.value || savingLink.value);

watch(busy, (value) => {
  emit("busy", value);
});

watch(() => props.open, (open) => {
  if (!open) {
    return;
  }
  dragging.value = false;
  uploadError.value = "";
  addingLink.value = false;
  linkDraft.value = "https://";
  linkName.value = "";
  linkError.value = "";
});

function requestClose(): void {
  if (busy.value) {
    return;
  }
  emit("close");
}

async function takeFiles(list: ArrayLike<File>): Promise<void> {
  const files = Array.from(list);
  if (files.length === 0 || uploading.value) {
    return;
  }
  uploading.value = true;
  uploadError.value = "";
  const savedAssets: UploadedAsset[] = [];
  try {
    for (const file of files) {
      const saved = await createAssetFromFile(file, {
        categoryId: props.categoryId,
        status: props.status,
      });
      savedAssets.push(saved);
      emit("created", saved);
    }
    emit("uploaded", savedAssets);
    emit("close");
  } catch (caught) {
    uploadError.value = caught instanceof Error ? caught.message : "The file could not be uploaded.";
  } finally {
    uploading.value = false;
  }
}

function onPick(event: Event): void {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = "";
  void takeFiles(files);
}

function onDrop(event: { dataTransfer: { files: ArrayLike<File> } | null }): void {
  dragging.value = false;
  void takeFiles(event.dataTransfer?.files ?? []);
}

async function saveLink(): Promise<void> {
  const href = normalizeAssetLink(linkDraft.value);
  if (!href) {
    linkError.value = "Use an http or https link.";
    return;
  }
  const fallback = href.replace(/^https?:\/\//, "").split("/")[0]?.replace(/^www\./, "") || "Link";
  const name = linkName.value.trim() || fallback;
  savingLink.value = true;
  linkError.value = "";
  try {
    const saved = await api<UploadedAsset>("/api/admin/assets", {
      method: "POST",
      body: JSON.stringify({
        name,
        categoryId: props.categoryId,
        status: props.status,
        link: href,
      }),
    });
    emit("created", saved);
    emit("uploaded", [saved]);
    emit("close");
  } catch (caught) {
    linkError.value = caught instanceof Error ? caught.message : "The link could not be saved.";
  } finally {
    savingLink.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-end justify-center bg-squid/40 p-4 sm:items-center"
      @click.self="requestClose"
    >
      <div
        class="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="upload-asset-title"
      >
        <h3
          id="upload-asset-title"
          class="text-lg font-semibold"
        >
          {{ addingLink ? "Add a link" : "Upload new asset" }}
        </h3>
        <form
          v-if="addingLink"
          class="mt-4 space-y-3"
          @submit.prevent="saveLink"
        >
          <p class="text-sm leading-6 text-zinc-600">
            The link is saved as an asset{{ categoryId ? " in this folder" : "" }}.
          </p>
          <label class="block text-sm">
            <span class="mb-1 block font-medium">Link</span>
            <input
              v-model="linkDraft"
              class="w-full rounded-xl border border-zinc-300 px-3 py-2"
              type="url"
              placeholder="https://"
              aria-label="Link"
              required
            >
          </label>
          <label class="block text-sm">
            <span class="mb-1 block font-medium">Name</span>
            <input
              v-model="linkName"
              class="w-full rounded-xl border border-zinc-300 px-3 py-2"
              type="text"
              maxlength="180"
              placeholder="Optional"
              aria-label="Asset name"
            >
          </label>
          <p
            v-if="linkError"
            class="text-sm text-red-700"
            role="alert"
          >
            {{ linkError }}
          </p>
          <div class="flex flex-wrap gap-2">
            <button
              class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-60"
              type="submit"
              :disabled="savingLink"
            >
              {{ savingLink ? "Saving…" : "Save link" }}
            </button>
            <button
              class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
              type="button"
              @click="addingLink = false"
            >
              Back
            </button>
          </div>
        </form>
        <template v-else>
          <p class="mt-2 text-sm leading-6 text-zinc-600">
            Each file becomes its own asset. A pack keeps one cover and several files that download together as a zip.
          </p>
          <div
            class="mt-4 rounded-2xl border-2 border-dashed px-4 py-8 text-center"
            :class="dragging ? 'border-mint bg-pea/30' : 'border-zinc-300'"
            @dragover.prevent="dragging = true"
            @dragleave.prevent="dragging = false"
            @drop.prevent="onDrop"
          >
            <p class="text-sm font-medium">
              Drop files here
            </p>
            <p class="mt-1 text-sm text-zinc-500">
              PNG, PDF, AI, MP4, MOV, fonts, ZIP, or any other type.
            </p>
            <label class="mt-4 inline-flex cursor-pointer rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid">
              {{ uploading ? "Uploading…" : "Choose files" }}
              <input
                class="sr-only"
                type="file"
                multiple
                :disabled="uploading"
                aria-label="Choose files of any type"
                @change="onPick"
              >
            </label>
          </div>
          <p
            v-if="uploadError"
            class="mt-3 text-sm text-red-700"
            role="alert"
          >
            {{ uploadError }}
          </p>
          <div class="mt-4 flex flex-wrap gap-2">
            <button
              v-if="allowPalette"
              class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
              type="button"
              @click="emit('palette')"
            >
              Color palette
            </button>
            <button
              class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
              type="button"
              @click="emit('pack')"
            >
              Create a pack
            </button>
            <button
              class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
              type="button"
              @click="addingLink = true"
            >
              Add a link
            </button>
          </div>
        </template>
      </div>
    </div>
  </Teleport>
</template>
