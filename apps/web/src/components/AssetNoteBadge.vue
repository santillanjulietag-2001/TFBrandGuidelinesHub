<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import { api } from "../api";
import LoadingSpinner from "./LoadingSpinner.vue";
import type { CollaborationNote } from "../collaboration";
import { memberFirstName, type WorkspaceMember } from "../members";

const props = defineProps<{
  assetId: string;
  label: string;
  task: boolean;
  members: WorkspaceMember[];
  inline?: boolean;
}>();

const anchor = ref<HTMLElement | null>(null);
const open = ref(false);
const notes = ref<CollaborationNote[] | null>(null);
const loading = ref(false);
const panelStyle = ref({ top: "0px", left: "0px", width: "280px" });
let closeTimer = 0;

function memberName(id: string | null): string {
  if (!id) {
    return "Someone";
  }
  return props.members.find((member) => member.id === id)?.name ?? "Someone";
}

function noteLabel(note: CollaborationNote): string {
  if (note.status === "open") {
    return "Assigned to " + memberFirstName(memberName(note.assigneeId));
  }
  if (note.status === "done") {
    return "Done";
  }
  return "Comment";
}

function placePanel(): void {
  const rect = anchor.value?.getBoundingClientRect();
  if (!rect) {
    return;
  }
  const width = 280;
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
  panelStyle.value = { top: rect.bottom + 6 + "px", left: left + "px", width: width + "px" };
}

async function show(): Promise<void> {
  window.clearTimeout(closeTimer);
  open.value = true;
  placePanel();
  if (notes.value || loading.value) {
    return;
  }
  loading.value = true;
  try {
    notes.value = await api<CollaborationNote[]>(
      "/api/admin/notes?targetType=asset&targetId=" + encodeURIComponent(props.assetId) + "&peek=1",
    );
  } catch {
    notes.value = [];
  } finally {
    loading.value = false;
  }
}

function scheduleClose(): void {
  window.clearTimeout(closeTimer);
  closeTimer = window.setTimeout(() => {
    open.value = false;
  }, 160);
}

function hold(): void {
  window.clearTimeout(closeTimer);
}

onBeforeUnmount(() => {
  window.clearTimeout(closeTimer);
});
</script>

<template>
  <span
    ref="anchor"
    class="relative z-10"
    :class="inline ? 'mt-1 inline-flex' : 'absolute right-2 top-2'"
    @mouseenter="show"
    @mouseleave="scheduleClose"
    @focusin="show"
    @focusout="scheduleClose"
  >
    <button
      class="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4 shadow-sm"
      :class="task ? 'bg-pea text-squid' : inline ? 'bg-zinc-100 text-squid shadow-none' : 'border border-zinc-200 bg-white text-squid'"
      type="button"
      :aria-expanded="open"
      :aria-label="label"
      @click.stop="open ? (open = false) : show()"
    >
      {{ label }}
    </button>
    <Teleport to="body">
      <div
        v-if="open"
        class="fixed z-40 rounded-xl border border-zinc-200 bg-white p-1 shadow-lg"
        :style="panelStyle"
        @mouseenter="hold"
        @mouseleave="scheduleClose"
      >
        <LoadingSpinner
          v-if="loading"
          class="px-2 py-2"
          label="Opening"
        />
        <p
          v-else-if="!notes?.length"
          class="px-2 py-2 text-sm text-zinc-500"
        >
          No comments on this asset.
        </p>
        <ul v-else>
          <li
            v-for="note in notes"
            :key="note.id"
          >
            <router-link
              class="block rounded-lg px-2 py-1.5 hover:bg-parsnip"
              :to="note.place.href"
              @click="open = false"
            >
              <span
                class="block text-[11px] font-semibold"
                :class="note.status === 'open' ? 'text-squid' : 'text-zinc-500'"
              >{{ noteLabel(note) }}</span>
              <span class="mt-0.5 line-clamp-2 block text-sm leading-5 text-zinc-800">{{ note.body }}</span>
            </router-link>
          </li>
        </ul>
      </div>
    </Teleport>
  </span>
</template>
