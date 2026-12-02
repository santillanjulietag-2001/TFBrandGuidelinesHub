<script setup lang="ts">
import { inject, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { api } from "../../api";
import { noteWhen, type CollaborationNote, type CommentedAsset } from "../../collaboration";
import { inlineFileSrc, isPreviewImage, isPreviewVideo } from "../../file-url";
import { type WorkspaceMember } from "../../members";
import FileKindMark from "../../components/FileKindMark.vue";
import LoadingSpinner from "../../components/LoadingSpinner.vue";
import MemberAvatar from "../../components/MemberAvatar.vue";
import NoteAssetPreview from "../../components/NoteAssetPreview.vue";
import PreviewImage from "../../components/PreviewImage.vue";

const router = useRouter();
const refreshInboxCount = inject<() => void>("refreshInboxCount", () => {});
const assignments = ref<CollaborationNote[]>([]);
const mentions = ref<CollaborationNote[]>([]);
const commented = ref<CommentedAsset[]>([]);
const members = ref<WorkspaceMember[]>([]);
const ready = ref(false);
const error = ref("");
const busyId = ref("");

function memberName(id: string): string {
  return members.value.find((member) => member.id === id)?.name ?? "Someone";
}

function noteCount(asset: CommentedAsset): string {
  const notes = asset.notes === 1 ? "1 comment" : asset.notes + " comments";
  if (asset.open < 1) {
    return notes;
  }
  const tasks = asset.open === 1 ? "1 task" : asset.open + " tasks";
  return asset.open === asset.notes ? tasks : notes + " · " + tasks;
}

function fileKind(name: string): string {
  const raw = name.includes(".") ? (name.split(".").pop() ?? "FILE").toUpperCase() : "FILE";
  return raw === "JPEG" ? "JPG" : raw.slice(0, 8) || "FILE";
}

function showsFile(file: { contentType: string; originalName: string } | null): boolean {
  return Boolean(file && (isPreviewImage(file.contentType, file.originalName) || isPreviewVideo(file.contentType, file.originalName)));
}

function showsPreview(asset: CommentedAsset): boolean {
  return showsFile(asset.file);
}

async function load(): Promise<void> {
  error.value = "";
  try {
    const [inbox, people] = await Promise.all([
      api<{ assignments: CollaborationNote[]; mentions: CollaborationNote[]; commented: CommentedAsset[] }>("/api/admin/notes/inbox"),
      api<WorkspaceMember[]>("/api/admin/members"),
    ]);
    assignments.value = inbox.assignments;
    mentions.value = inbox.mentions;
    commented.value = inbox.commented;
    members.value = people;
    ready.value = true;
    refreshInboxCount();
  } catch (caught) {
    ready.value = true;
    error.value = caught instanceof Error ? caught.message : "Tasks and comments could not be loaded.";
  }
}

function openNote(note: CollaborationNote): void {
  void router.push(note.place.href);
}

async function markDone(note: CollaborationNote): Promise<void> {
  busyId.value = note.id;
  error.value = "";
  try {
    await api("/api/admin/notes/" + note.id + "/status", {
      method: "POST",
      body: JSON.stringify({ status: "done" }),
    });
    await load();
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The comment could not be updated.";
    busyId.value = "";
  }
}

onMounted(() => {
  void load();
});
</script>

<template>
  <section class="px-5 py-6 sm:px-8">
    <h1 class="text-3xl font-semibold">
      Tasks & Comments
    </h1>
    <p class="mt-3 max-w-2xl text-sm leading-6 text-zinc-600">
      Tasks assigned to you, mentions you have not opened, and assets you have commented on.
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
      label="Opening"
    />
    <p
      v-else-if="assignments.length === 0 && mentions.length === 0 && commented.length === 0"
      class="mt-8 text-sm text-zinc-500"
    >
      No tasks or comments yet.
    </p>
    <div
      v-else
      class="mt-8 grid max-w-5xl gap-8"
    >
      <section v-if="assignments.length">
        <h2 class="text-sm font-semibold">
          Assigned to you
        </h2>
        <ul class="mt-3 grid gap-3">
          <li
            v-for="note in assignments"
            :key="note.id"
            class="cursor-pointer rounded-2xl border border-zinc-200 px-5 py-4 hover:bg-parsnip"
            @click="openNote(note)"
          >
            <div class="flex items-start gap-3">
              <MemberAvatar
                :name="memberName(note.authorId)"
                size="sm"
              />
              <div class="min-w-0 flex-1">
                <p class="text-sm">
                  <span class="font-medium">{{ memberName(note.authorId) }}</span>
                  <span class="text-zinc-500"> · {{ noteWhen(note.createdAt) }}</span>
                </p>
                <p class="mt-1 line-clamp-2 whitespace-pre-wrap text-sm leading-5">
                  {{ note.body }}
                </p>
                <div class="mt-3 flex flex-wrap items-center gap-3">
                  <router-link
                    class="text-sm font-medium text-zinc-900 underline-offset-2 hover:underline"
                    :to="note.place.href"
                  >
                    {{ note.place.label }}
                  </router-link>
                  <button
                    class="text-sm font-medium text-zinc-700 underline-offset-2 hover:underline disabled:opacity-50"
                    type="button"
                    :disabled="busyId === note.id"
                    @click.stop="markDone(note)"
                  >
                    Mark done
                  </button>
                </div>
              </div>
              <NoteAssetPreview
                v-if="note.targetType === 'asset'"
                :asset-id="note.targetId"
                :name="note.place.label"
                :file="note.file"
              />
            </div>
          </li>
        </ul>
      </section>
      <section v-if="commented.length">
        <h2 class="text-sm font-semibold">
          Assets you commented
        </h2>
        <ul class="mt-3 grid grid-cols-[repeat(auto-fill,minmax(220px,240px))] gap-4">
          <li
            v-for="asset in commented"
            :key="asset.id"
          >
            <router-link
              class="block overflow-hidden rounded-2xl border border-zinc-200 bg-white hover:bg-parsnip"
              :to="asset.href"
            >
              <span class="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-zinc-100">
                <PreviewImage
                  v-if="showsPreview(asset) && asset.file"
                  class="h-full w-full object-contain"
                  :src="inlineFileSrc('/api/admin/assets/' + asset.id + '/file', asset.file)"
                  :alt="asset.name"
                  :content-type="asset.file.contentType"
                  :name="asset.file.originalName"
                />
                <FileKindMark
                  v-else
                  :kind="asset.file ? fileKind(asset.file.originalName) : 'NO FILE'"
                />
              </span>
              <span class="block px-4 py-3">
                <span class="block truncate text-sm font-medium">{{ asset.name }}</span>
                <span class="mt-1 block text-xs font-semibold text-zinc-500">{{ noteCount(asset) }} · {{ noteWhen(asset.latestAt) }}</span>
                <span class="mt-2 line-clamp-2 block whitespace-pre-wrap text-sm leading-5 text-zinc-700">{{ asset.latestBody }}</span>
              </span>
            </router-link>
          </li>
        </ul>
      </section>
      <section v-if="mentions.length">
        <h2 class="text-sm font-semibold">
          Mentions
        </h2>
        <ul class="mt-3 grid gap-3">
          <li
            v-for="note in mentions"
            :key="note.id"
          >
            <router-link
              class="flex items-start gap-3 rounded-2xl border border-zinc-200 px-5 py-4 hover:bg-parsnip"
              :to="note.place.href"
            >
              <MemberAvatar
                :name="memberName(note.authorId)"
                size="sm"
              />
              <span class="min-w-0 flex-1">
                <span class="block text-sm">
                  <span class="font-medium">{{ memberName(note.authorId) }}</span>
                  <span class="text-zinc-500"> · {{ noteWhen(note.createdAt) }}</span>
                </span>
                <span class="mt-1 block line-clamp-2 whitespace-pre-wrap text-sm leading-5">{{ note.body }}</span>
                <span class="mt-2 block text-sm font-medium">{{ note.place.label }}</span>
              </span>
              <NoteAssetPreview
                v-if="note.targetType === 'asset'"
                :asset-id="note.targetId"
                :name="note.place.label"
                :file="note.file"
              />
            </router-link>
          </li>
        </ul>
      </section>
    </div>
  </section>
</template>
