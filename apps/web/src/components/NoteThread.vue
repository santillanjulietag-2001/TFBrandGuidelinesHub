<script setup lang="ts">
import { computed, inject, nextTick, onMounted, ref, watch } from "vue";
import { api } from "../api";
import { mentionQuery, noteBodyParts, noteWhen, type CollaborationNote } from "../collaboration";
import { memberFirstName, sortMembers, type WorkspaceMember } from "../members";
import { useSessionStore } from "../stores/session";
import LoadingSpinner from "./LoadingSpinner.vue";
import MemberAvatar from "./MemberAvatar.vue";

const props = withDefaults(
  defineProps<{
    targetType: "asset" | "category" | "section";
    targetId: string;
    categoryId?: string;
    highlightId?: string;
    heading?: boolean;
    fill?: boolean;
  }>(),
  { categoryId: "", highlightId: "", heading: true, fill: false },
);

const refreshInbox = inject<() => void>("refreshInboxCount", () => {});
const refreshAssetNotes = inject<() => void>("refreshAssetNotes", () => {});
const session = useSessionStore();
const notes = ref<CollaborationNote[]>([]);
const members = ref<WorkspaceMember[]>([]);
const ready = ref(false);
const error = ref("");
const draft = ref("");
const mentionIds = ref<string[]>([]);
const assigneeId = ref("");
const picker = ref<{ start: number; query: string } | null>(null);
const pickerIndex = ref(0);
const textarea = ref<HTMLTextAreaElement | null>(null);
const sending = ref(false);
const busyId = ref("");

const orderedMembers = computed(() => sortMembers(members.value, session.user?.id ?? ""));
const suggestions = computed(() => {
  const query = picker.value?.query.trim().toLowerCase() ?? "";
  const matches = orderedMembers.value.filter((member) => !query || member.name.toLowerCase().includes(query));
  return matches.slice(0, 8);
});

function memberName(id: string): string {
  return members.value.find((member) => member.id === id)?.name ?? "Someone";
}

function parts(note: CollaborationNote) {
  return noteBodyParts(note.body, note.mentionIds, members.value);
}

async function load(): Promise<void> {
  error.value = "";
  try {
    const [rows, people] = await Promise.all([
      api<CollaborationNote[]>(
        "/api/admin/notes?targetType=" + encodeURIComponent(props.targetType) + "&targetId=" + encodeURIComponent(props.targetId),
      ),
      members.value.length ? Promise.resolve(members.value) : api<WorkspaceMember[]>("/api/admin/members"),
    ]);
    notes.value = rows;
    members.value = people;
    ready.value = true;
    refreshInbox();
    await nextTick();
    const highlighted = props.highlightId ? document.getElementById("note-" + props.highlightId) : null;
    highlighted?.scrollIntoView({ block: "nearest" });
  } catch (caught) {
    ready.value = true;
    error.value = caught instanceof Error ? caught.message : "Tasks and comments could not be loaded.";
  }
}

function syncComposer(): void {
  mentionIds.value = mentionIds.value.filter((id) => {
    const member = members.value.find((item) => item.id === id);
    return Boolean(member && draft.value.includes("@" + member.name));
  });
  if (assigneeId.value && !mentionIds.value.includes(assigneeId.value)) {
    assigneeId.value = "";
  }
  const caret = textarea.value?.selectionStart ?? draft.value.length;
  const next = mentionQuery(draft.value, caret);
  picker.value = next;
  if (next) {
    pickerIndex.value = 0;
  }
}

function chooseMention(member: WorkspaceMember): void {
  const found = picker.value;
  if (!found) {
    return;
  }
  const caret = textarea.value?.selectionStart ?? draft.value.length;
  const insert = "@" + member.name + " ";
  draft.value = draft.value.slice(0, found.start) + insert + draft.value.slice(caret);
  if (!mentionIds.value.includes(member.id)) {
    mentionIds.value = [...mentionIds.value, member.id];
  }
  picker.value = null;
  const nextCaret = found.start + insert.length;
  void nextTick(() => {
    textarea.value?.focus();
    textarea.value?.setSelectionRange(nextCaret, nextCaret);
  });
}

function onComposerKey(event: KeyboardEvent): void {
  if (picker.value && suggestions.value.length) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      pickerIndex.value = (pickerIndex.value + 1) % suggestions.value.length;
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      pickerIndex.value = (pickerIndex.value - 1 + suggestions.value.length) % suggestions.value.length;
      return;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      const member = suggestions.value[pickerIndex.value];
      if (member) {
        chooseMention(member);
      }
      return;
    }
  }
  if (event.key === "Escape" && picker.value) {
    event.preventDefault();
    event.stopPropagation();
    picker.value = null;
    return;
  }
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    void submit();
  }
}

function toggleAssignee(id: string): void {
  assigneeId.value = assigneeId.value === id ? "" : id;
}

async function submit(): Promise<void> {
  const body = draft.value.trim();
  if (!body || sending.value) {
    return;
  }
  sending.value = true;
  error.value = "";
  try {
    const saved = await api<CollaborationNote>("/api/admin/notes", {
      method: "POST",
      body: JSON.stringify({
        body,
        targetType: props.targetType,
        targetId: props.targetId,
        categoryId: props.categoryId || undefined,
        mentionIds: mentionIds.value,
        assigneeId: assigneeId.value || null,
      }),
    });
    notes.value = [...notes.value, saved];
    draft.value = "";
    mentionIds.value = [];
    assigneeId.value = "";
    picker.value = null;
    refreshInbox();
    refreshAssetNotes();
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The comment could not be added.";
  } finally {
    sending.value = false;
  }
}

async function setStatus(note: CollaborationNote, status: "open" | "done"): Promise<void> {
  busyId.value = note.id;
  error.value = "";
  try {
    const saved = await api<CollaborationNote>("/api/admin/notes/" + note.id + "/status", {
      method: "POST",
      body: JSON.stringify({ status }),
    });
    notes.value = notes.value.map((item) => (item.id === saved.id ? saved : item));
    refreshInbox();
    refreshAssetNotes();
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The comment could not be updated.";
  } finally {
    busyId.value = "";
  }
}

async function remove(note: CollaborationNote): Promise<void> {
  busyId.value = note.id;
  error.value = "";
  try {
    await api("/api/admin/notes/" + note.id, { method: "DELETE" });
    notes.value = notes.value.filter((item) => item.id !== note.id);
    refreshInbox();
    refreshAssetNotes();
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The comment could not be removed.";
  } finally {
    busyId.value = "";
  }
}

onMounted(() => {
  void load();
});

watch(
  () => props.targetType + ":" + props.targetId,
  () => {
    ready.value = false;
    void load();
  },
);
</script>

<template>
  <section :class="fill ? 'flex h-full min-h-0 flex-col' : ''">
    <h2
      v-if="heading"
      class="text-sm font-semibold"
    >
      Tasks & Comments
    </h2>
    <p
      v-if="error"
      class="mt-2 text-sm text-red-700"
      role="alert"
    >
      {{ error }}
    </p>
    <LoadingSpinner
      v-if="!ready"
      class="mt-3"
      label="Opening"
    />
    <div :class="fill ? 'mt-3 min-h-0 flex-1 overflow-y-auto' : 'mt-3 max-h-56 overflow-y-auto'">
      <p
        v-if="ready && notes.length === 0"
        class="text-sm text-zinc-500"
      >
        Leave a comment for the brand team. Type @ to mention someone.
      </p>
      <ul
        v-else
        class="space-y-3"
      >
        <li
          v-for="note in notes"
          :id="'note-' + note.id"
          :key="note.id"
          class="rounded-xl border px-3 py-2"
          :class="highlightId === note.id ? 'border-mint bg-pea/40' : 'border-zinc-200'"
        >
          <div class="flex items-start gap-2">
            <MemberAvatar
              :name="memberName(note.authorId)"
              size="sm"
            />
            <div class="min-w-0 flex-1">
              <p class="text-sm">
                <span class="font-medium">{{ note.authorId === session.user?.id ? "You" : memberName(note.authorId) }}</span>
                <span class="text-zinc-500"> · {{ noteWhen(note.createdAt) }}</span>
              </p>
              <p class="mt-1 whitespace-pre-wrap text-sm leading-5">
                <template
                  v-for="(part, index) in parts(note)"
                  :key="index"
                >
                  <span
                    v-if="part.type === 'mention'"
                    class="font-semibold text-squid"
                  >{{ part.label }}</span>
                  <template v-else>{{ part.text }}</template>
                </template>
              </p>
              <p
                v-if="note.assigneeId"
                class="mt-1 text-xs text-zinc-500"
              >
                {{ note.status === "done" ? "Done" : "Assigned to " + memberFirstName(memberName(note.assigneeId)) }}
              </p>
              <div class="mt-2 flex flex-wrap gap-2">
                <button
                  v-if="note.assigneeId && note.status !== 'done'"
                  class="text-xs font-medium text-zinc-700 underline-offset-2 hover:underline disabled:opacity-50"
                  type="button"
                  :disabled="busyId === note.id"
                  @click="setStatus(note, 'done')"
                >
                  Mark done
                </button>
                <button
                  v-else-if="note.assigneeId"
                  class="text-xs font-medium text-zinc-700 underline-offset-2 hover:underline disabled:opacity-50"
                  type="button"
                  :disabled="busyId === note.id"
                  @click="setStatus(note, 'open')"
                >
                  Reopen
                </button>
                <button
                  v-if="note.authorId === session.user?.id"
                  class="text-xs text-zinc-500 underline-offset-2 hover:underline disabled:opacity-50"
                  type="button"
                  :disabled="busyId === note.id"
                  @click="remove(note)"
                >
                  Remove
                </button>
              </div>
            </div>
          </div>
        </li>
      </ul>
    </div>

    <form
      class="relative mt-3"
      @submit.prevent="submit"
    >
      <label class="block">
        <span class="sr-only">Comment</span>
        <textarea
          ref="textarea"
          v-model="draft"
          class="w-full resize-none rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm"
          rows="3"
          maxlength="2000"
          placeholder="Add a comment. Type @ to mention someone."
          @input="syncComposer"
          @click="syncComposer"
          @keyup="syncComposer"
          @keydown="onComposerKey"
        />
      </label>
      <ul
        v-if="picker && suggestions.length"
        class="absolute bottom-full z-10 mb-1 max-h-48 w-full overflow-auto rounded-xl border border-zinc-200 bg-white py-1 shadow-lg"
        role="listbox"
      >
        <li
          v-for="(member, index) in suggestions"
          :key="member.id"
        >
          <button
            class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm"
            :class="index === pickerIndex ? 'bg-pea' : ''"
            type="button"
            role="option"
            :aria-selected="index === pickerIndex"
            @mousedown.prevent="chooseMention(member)"
          >
            <MemberAvatar
              :name="member.name"
              size="sm"
            />
            <span class="min-w-0 truncate">{{ member.name }}</span>
          </button>
        </li>
      </ul>
      <div
        v-if="mentionIds.length"
        class="mt-2 flex flex-wrap gap-2"
      >
        <button
          v-for="id in mentionIds"
          :key="id"
          class="rounded-full px-3 py-1 text-xs"
          :class="assigneeId === id ? 'bg-pea font-semibold text-squid' : 'border border-zinc-200 text-zinc-700'"
          type="button"
          @click="toggleAssignee(id)"
        >
          {{ assigneeId === id ? "Assigned to " + memberFirstName(memberName(id)) : "Assign to " + memberFirstName(memberName(id)) }}
        </button>
      </div>
      <button
        class="mt-2 rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
        type="submit"
        :disabled="sending || !draft.trim()"
      >
        {{ sending ? "Adding…" : "Add comment" }}
      </button>
    </form>
  </section>
</template>
