<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { WorkspaceMember } from "../members";
import LoadingSpinner from "./LoadingSpinner.vue";

export type SimplifiedRecipient = {
  userId: string | null;
  email: string;
  name: string;
};

export type SimplifiedVersion = {
  id: string;
  name: string;
  token: string;
  expiresOn: string;
  assetIds: string[];
  recipients: SimplifiedRecipient[];
  createdAt: string;
  updatedAt: string;
  active: boolean;
};

export type SimplifiedDraft = {
  name: string;
  expiresOn: string;
  recipients: { userId: string | null; email: string }[];
};

const props = defineProps<{
  versions: SimplifiedVersion[];
  legacyToken: string;
  members: WorkspaceMember[];
  assets: { id: string; name: string }[];
  editingId: string;
  selectedId: string;
  blank: boolean;
  creating: boolean;
  ready: boolean;
  busy: boolean;
  error: string;
  copiedToken: string;
  createdUrl: string;
}>();

const emit = defineEmits<{
  "update:creating": [value: boolean];
  create: [draft: SimplifiedDraft];
  "create-blank": [];
  update: [id: string, patch: { name?: string; expiresOn?: string; recipients?: { userId: string | null; email: string }[]; assetIds?: string[] }];
  remove: [id: string];
  select: [id: string];
  open: [id: string];
  close: [];
  "stop-legacy": [];
}>();

const draftName = ref("");
const draftExpires = ref(localDay(30));
const pickedIds = ref<string[]>([]);
const draftDateError = ref("");
const dateField = ref<HTMLInputElement | null>(null);
const versionName = ref("");
const versionDate = ref("");
const versionDateField = ref<HTMLInputElement | null>(null);
const versionDateError = ref("");
const assetQuery = ref("");
const localCopied = ref("");

const editing = computed(() => props.versions.find((version) => version.id === props.editingId) ?? null);
const activeVersions = computed(() => props.versions.filter((version) => version.active));
const expiredVersions = computed(() => props.versions.filter((version) => !version.active));
const origin = computed(() => window.location.origin);
const suggestions = computed(() => {
  const needle = assetQuery.value.trim().toLowerCase();
  if (!needle || !editing.value) {
    return [];
  }
  const have = new Set(editing.value.assetIds);
  return props.assets.filter((asset) => !have.has(asset.id) && asset.name.toLowerCase().includes(needle)).slice(0, 8);
});

watch(() => props.creating, (open) => {
  if (!open) {
    return;
  }
  draftName.value = "";
  draftExpires.value = localDay(30);
  pickedIds.value = [];
  draftDateError.value = "";
});

watch(() => props.createdUrl, async (url) => {
  if (!url) {
    return;
  }
  await nextTick();
  const input = document.getElementById("simplified-created-url");
  if (input instanceof HTMLInputElement) {
    input.focus();
    input.select();
  }
});

watch(() => editing.value?.id, () => {
  versionName.value = editing.value?.name ?? "";
  versionDate.value = editing.value?.expiresOn ?? "";
  versionDateError.value = "";
  assetQuery.value = "";
});

function localDay(offset = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return date.getFullYear() + "-" + month + "-" + day;
}

function formatDay(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) {
    return value;
  }
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function recipientLabel(recipient: SimplifiedRecipient): string {
  return recipient.name && recipient.name !== recipient.email ? recipient.name : recipient.email;
}

function audience(version: SimplifiedVersion): string {
  if (version.recipients.length === 0) {
    return "Anyone with the link";
  }
  const labels = version.recipients.slice(0, 3).map(recipientLabel);
  const extra = version.recipients.length - labels.length;
  return extra > 0 ? labels.join(", ") + " +" + extra : labels.join(", ");
}

function assetCount(version: SimplifiedVersion): string {
  return version.assetIds.length === 1 ? "1 asset" : version.assetIds.length + " assets";
}

function memberPicked(member: WorkspaceMember): boolean {
  return pickedIds.value.includes(member.id);
}

function toggleDraftMember(member: WorkspaceMember): void {
  pickedIds.value = memberPicked(member)
    ? pickedIds.value.filter((id) => id !== member.id)
    : [...pickedIds.value, member.id];
}

function submitDraft(): void {
  draftDateError.value = "";
  const field = dateField.value;
  if (field?.validity.badInput) {
    draftDateError.value = "That day does not exist. Choose another date.";
    return;
  }
  const expiresOn = field?.value || draftExpires.value;
  if (!expiresOn) {
    draftDateError.value = "Choose the last day this link should work.";
    return;
  }
  emit("create", {
    name: draftName.value.trim(),
    expiresOn,
    recipients: props.members
      .filter((member) => pickedIds.value.includes(member.id))
      .map((member) => ({ userId: member.id, email: member.email })),
  });
}

async function copyCreated(): Promise<void> {
  const url = props.createdUrl;
  if (!url) {
    return;
  }
  const input = document.getElementById("simplified-created-url");
  if (input instanceof HTMLInputElement) {
    input.focus();
    input.select();
  }
  let copied = false;
  try {
    await navigator.clipboard.writeText(url);
    copied = true;
  } catch {
    copied = document.execCommand("copy");
  }
  if (!copied) {
    return;
  }
  localCopied.value = url;
  window.setTimeout(() => {
    if (localCopied.value === url) {
      localCopied.value = "";
    }
  }, 1200);
}

function editingHas(member: WorkspaceMember): boolean {
  return Boolean(editing.value?.recipients.some((recipient) => recipient.userId === member.id || recipient.email.toLowerCase() === member.email.toLowerCase()));
}

function emitRecipients(recipients: SimplifiedRecipient[]): void {
  if (!editing.value) {
    return;
  }
  emit("update", editing.value.id, {
    recipients: recipients.map((recipient) => ({ userId: recipient.userId, email: recipient.email })),
  });
}

function toggleEditingMember(member: WorkspaceMember): void {
  if (!editing.value) {
    return;
  }
  if (editingHas(member)) {
    emitRecipients(editing.value.recipients.filter((recipient) => recipient.userId !== member.id && recipient.email.toLowerCase() !== member.email.toLowerCase()));
    return;
  }
  emitRecipients([...editing.value.recipients, { userId: member.id, email: member.email, name: member.name }]);
}

function removeRecipient(recipient: SimplifiedRecipient): void {
  if (!editing.value) {
    return;
  }
  emitRecipients(editing.value.recipients.filter((item) => item.email !== recipient.email));
}

function saveDetails(): void {
  const current = editing.value;
  if (!current) {
    return;
  }
  versionDateError.value = "";
  const field = versionDateField.value;
  if (field?.validity.badInput) {
    versionDateError.value = "That day does not exist. Choose another date.";
    return;
  }
  const expiresOn = field?.value || versionDate.value;
  if (!expiresOn) {
    versionDateError.value = "Choose the last day this link should work.";
    return;
  }
  const name = versionName.value.trim();
  if (!name) {
    versionName.value = current.name;
    return;
  }
  const recipients = current.recipients.map((recipient) => ({ userId: recipient.userId, email: recipient.email }));
  versionDate.value = expiresOn;
  versionName.value = name;
  emit("update", current.id, { name, expiresOn, recipients });
  emit("close");
}

function addAsset(id: string): void {
  if (!editing.value || editing.value.assetIds.includes(id)) {
    return;
  }
  emit("update", editing.value.id, { assetIds: [...editing.value.assetIds, id] });
  assetQuery.value = "";
}

async function copyLink(token: string): Promise<void> {
  const url = origin.value + "/share/" + token;
  let copied = false;
  try {
    await navigator.clipboard.writeText(url);
    copied = true;
  } catch {
    copied = false;
  }
  if (!copied) {
    return;
  }
  localCopied.value = token;
  window.setTimeout(() => {
    if (localCopied.value === token) {
      localCopied.value = "";
    }
  }, 1200);
}

function copied(token: string): boolean {
  return localCopied.value === token || props.copiedToken === token;
}

function stopVersion(id: string): void {
  if (!window.confirm("Stop this link? It will stop working.")) {
    return;
  }
  emit("update", id, { expiresOn: utcDay(-1) });
}

function removeVersion(id: string): void {
  if (!window.confirm("Remove this link? This cannot be undone.")) {
    return;
  }
  emit("remove", id);
}

function utcDay(offset = 0): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function chooseVersion(id: string): void {
  emit("select", id);
}

function versionSelected(id: string): boolean {
  return props.selectedId === id;
}

function stopLegacy(): void {
  if (!window.confirm("Stop sharing this earlier link? It will stop working.")) {
    return;
  }
  emit("stop-legacy");
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape" && props.creating) {
    emit("update:creating", false);
  }
}

onMounted(() => {
  document.addEventListener("keydown", onKeydown);
});

onBeforeUnmount(() => {
  document.removeEventListener("keydown", onKeydown);
});
</script>

<template>
  <section
    class="mt-5"
    aria-label="Simplified links"
  >
    <div
      v-if="editingId && !editing"
      class="rounded-2xl border border-zinc-200 bg-white p-4"
    >
      <LoadingSpinner
        v-if="!ready"
        label="Opening"
      />
      <p
        v-else
        class="text-sm text-zinc-600"
      >
        This simplified link is no longer available.
      </p>
      <button
        v-if="ready"
        class="mt-3 text-sm font-medium text-zinc-700 underline-offset-2 hover:underline"
        type="button"
        @click="emit('close')"
      >
        Back to simplified
      </button>
    </div>

    <div
      v-else-if="editing"
      class="rounded-2xl border border-zinc-200 bg-white p-4"
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0 flex-1">
          <p class="text-xs font-medium uppercase tracking-wide text-zinc-400">
            {{ editing.active ? "Editing this link" : "This link has expired" }}
          </p>
          <input
            v-model="versionName"
            class="mt-1 w-full max-w-md rounded-lg border border-transparent px-1 py-0.5 text-lg font-semibold outline-none hover:border-zinc-200 focus:border-zinc-400"
            aria-label="Link name"
            maxlength="120"
            @keydown.enter.prevent="saveDetails"
          >
        </div>
        <button
          class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
          type="button"
          @click="emit('close')"
        >
          Back
        </button>
      </div>
      <p
        v-if="error"
        class="mt-3 text-sm text-red-700"
        role="alert"
      >
        {{ error }}
      </p>
      <div class="mt-4 flex flex-wrap items-end gap-3">
        <label class="text-sm">
          <span class="mb-1 block text-zinc-500">Valid through</span>
          <input
            ref="versionDateField"
            v-model="versionDate"
            class="rounded-lg border border-zinc-300 bg-white px-3 py-2"
            type="date"
          >
        </label>
        <button
          class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid"
          type="button"
          @click="saveDetails"
        >
          Save
        </button>
        <button
          class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
          type="button"
          @click="copyLink(editing.token)"
        >
          {{ copied(editing.token) ? "Copied" : "Copy link" }}
        </button>
        <button
          class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
          type="button"
          @click="stopVersion(editing.id)"
        >
          Stop link
        </button>
        <button
          class="rounded-full border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700"
          type="button"
          @click="removeVersion(editing.id)"
        >
          Remove
        </button>
      </div>
      <p
        v-if="versionDateError"
        class="mt-2 text-sm text-red-700"
        role="alert"
      >
        {{ versionDateError }}
      </p>
      <p class="mt-3 truncate text-xs text-zinc-500">
        {{ origin }}/share/{{ editing.token }}
      </p>
      <div class="mt-4">
        <p class="text-sm text-zinc-500">
          People with this version
        </p>
        <div class="mt-2 flex flex-wrap gap-2">
          <button
            v-for="member in members"
            :key="member.id"
            class="rounded-full border px-3 py-1 text-sm"
            :class="editingHas(member) ? 'border-transparent bg-pea font-bold text-squid' : 'border-zinc-300 bg-white text-zinc-700'"
            type="button"
            :aria-pressed="editingHas(member)"
            @click="toggleEditingMember(member)"
          >
            {{ member.name }}
          </button>
        </div>
        <div
          v-if="editing.recipients.some((recipient) => !recipient.userId)"
          class="mt-2 flex flex-wrap gap-2"
        >
          <span
            v-for="recipient in editing.recipients.filter((item) => !item.userId)"
            :key="recipient.email"
            class="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-3 py-1 text-sm text-zinc-700"
          >
            {{ recipient.email }}
            <button
              class="text-zinc-500 hover:text-zinc-900"
              type="button"
              :aria-label="'Remove ' + recipient.email"
              @click="removeRecipient(recipient)"
            >
              ×
            </button>
          </span>
        </div>
      </div>
      <form
        class="relative mt-4"
        @submit.prevent="suggestions[0] && addAsset(suggestions[0].id)"
      >
        <label class="block text-sm">
          <span class="mb-1 block text-zinc-500">Add an asset</span>
          <input
            v-model="assetQuery"
            class="w-full max-w-md rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            type="search"
            placeholder="Search the library"
            autocomplete="off"
          >
        </label>
        <ul
          v-if="suggestions.length"
          class="absolute z-10 mt-1 max-h-64 w-full max-w-md overflow-auto rounded-xl border border-zinc-200 bg-white py-1 shadow-lg"
        >
          <li
            v-for="asset in suggestions"
            :key="asset.id"
          >
            <button
              class="block w-full truncate px-3 py-2 text-left text-sm hover:bg-zinc-50"
              type="button"
              @click="addAsset(asset.id)"
            >
              {{ asset.name }}
            </button>
          </li>
        </ul>
      </form>
    </div>

    <div v-else-if="ready">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <h2 class="text-sm font-medium text-zinc-700">
            Share links
          </h2>
          <button
            class="grid h-7 w-7 place-items-center rounded-full border border-zinc-300 bg-white text-lg leading-none text-zinc-800 hover:border-pea hover:bg-pea disabled:opacity-60"
            type="button"
            aria-label="Create a simplified version"
            title="Create a simplified version"
            :disabled="busy"
            @click="emit('create-blank')"
          >
            +
          </button>
        </div>
        <p class="text-xs text-zinc-500">
          Each link keeps its own assets until the day you choose.
        </p>
      </div>
      <p
        v-if="error"
        class="mt-2 text-sm text-red-700"
        role="alert"
      >
        {{ error }}
      </p>
      <p
        v-if="!legacyToken && versions.length === 0"
        class="mt-3 text-sm text-zinc-500"
      >
        No share links yet. Use + to create one from scratch.
      </p>
      <ul
        v-if="legacyToken || activeVersions.length"
        class="mt-3 grid gap-3 md:grid-cols-2"
      >
        <li
          v-if="legacyToken"
          class="rounded-2xl border border-zinc-200 bg-white p-4"
        >
          <p class="text-sm font-semibold">
            Earlier link
          </p>
          <p class="mt-1 text-sm text-zinc-500">
            No end date · follows the current simplified selection
          </p>
          <div class="mt-3 flex flex-wrap gap-2">
            <button
              class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid"
              type="button"
              @click="copyLink(legacyToken)"
            >
              {{ copied(legacyToken) ? "Copied" : "Copy link" }}
            </button>
            <button
              class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
              type="button"
              @click="stopLegacy"
            >
              Stop link
            </button>
          </div>
        </li>
        <li
          v-for="version in activeVersions"
          :key="version.id"
          class="rounded-2xl border p-4"
          :class="versionSelected(version.id) ? 'border-kale bg-pea/30' : 'border-zinc-200 bg-white'"
        >
          <button
            class="block w-full text-left"
            type="button"
            :aria-pressed="versionSelected(version.id)"
            @click="chooseVersion(version.id)"
          >
            <p class="text-sm font-semibold">
              {{ version.name }}
            </p>
            <p class="mt-1 text-sm text-zinc-500">
              Valid through {{ formatDay(version.expiresOn) }} · {{ assetCount(version) }}
            </p>
            <p class="mt-1 truncate text-sm text-zinc-600">
              {{ audience(version) }}
            </p>
          </button>
          <div class="mt-3 flex flex-wrap gap-2">
            <button
              class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid"
              type="button"
              @click="copyLink(version.token)"
            >
              {{ copied(version.token) ? "Copied" : "Copy link" }}
            </button>
            <button
              class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
              type="button"
              @click="emit('open', version.id)"
            >
              Edit
            </button>
            <button
              class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
              type="button"
              @click="stopVersion(version.id)"
            >
              Stop
            </button>
            <button
              class="rounded-full border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700"
              type="button"
              @click="removeVersion(version.id)"
            >
              Remove
            </button>
          </div>
        </li>
      </ul>
      <div
        v-if="expiredVersions.length"
        class="mt-4"
      >
        <h3 class="text-sm font-medium text-zinc-500">
          Expired
        </h3>
        <ul class="mt-2 grid gap-3 md:grid-cols-2">
          <li
            v-for="version in expiredVersions"
            :key="version.id"
            class="rounded-2xl border p-4"
            :class="versionSelected(version.id) ? 'border-kale bg-pea/30' : 'border-zinc-200 bg-zinc-50'"
          >
            <button
              class="block w-full text-left"
              type="button"
              :aria-pressed="versionSelected(version.id)"
              @click="chooseVersion(version.id)"
            >
              <p class="text-sm font-semibold text-zinc-700">
                {{ version.name }}
              </p>
              <p class="mt-1 text-sm text-zinc-500">
                Expired {{ formatDay(version.expiresOn) }} · {{ assetCount(version) }}
              </p>
              <p class="mt-1 truncate text-sm text-zinc-500">
                {{ audience(version) }}
              </p>
            </button>
            <div class="mt-3 flex flex-wrap gap-2">
              <button
                class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
                type="button"
                @click="emit('open', version.id)"
              >
                Open
              </button>
              <button
                class="rounded-full border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700"
                type="button"
                @click="removeVersion(version.id)"
              >
                Remove
              </button>
            </div>
          </li>
        </ul>
      </div>
    </div>

    <Teleport to="body">
      <div
        v-if="creating"
        class="fixed inset-0 z-[70] flex items-end justify-center bg-squid/40 p-4 sm:items-center"
        @click.self="emit('update:creating', false)"
      >
        <div
          class="max-h-[90vh] w-full max-w-lg overflow-auto rounded-2xl bg-white p-5 shadow-xl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="simplified-share-title"
        >
          <h2
            id="simplified-share-title"
            class="text-lg font-semibold"
          >
            {{ createdUrl ? "Link ready" : blank ? "New simplified version" : "Share this selection" }}
          </h2>
          <p class="mt-1 text-sm leading-6 text-zinc-500">
            {{ createdUrl ? "Copy this link and send it. It works through the day you chose." : blank ? "This version starts with no assets. Attach them after you create it. People are optional." : "The link opens only these assets, through the day you choose. People are optional." }}
          </p>
          <div
            v-if="createdUrl"
            class="mt-4"
          >
            <label class="block text-sm">
              <span class="sr-only">Share link</span>
              <input
                id="simplified-created-url"
                class="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-sm"
                readonly
                :value="createdUrl"
              >
              </label>
            <p class="mt-2 text-sm text-zinc-500">
              The address is selected. Press ⌘C if the button does not copy it.
            </p>
            <div class="mt-4 flex flex-wrap justify-end gap-2">
              <button
                class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
                type="button"
                @click="emit('update:creating', false)"
              >
                Done
              </button>
              <button
                class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid"
                type="button"
                @click="copyCreated"
              >
                {{ localCopied === createdUrl ? "Copied" : "Copy link" }}
              </button>
            </div>
          </div>
          <template v-else>
          <label class="mt-4 block text-sm">
            <span class="mb-1 block text-zinc-500">Name</span>
            <input
              v-model="draftName"
              class="w-full rounded-lg border border-zinc-300 px-3 py-2"
              type="text"
              maxlength="120"
              placeholder="Optional"
            >
          </label>
          <label class="mt-3 block text-sm">
            <span class="mb-1 block text-zinc-500">Valid through</span>
            <input
              ref="dateField"
              v-model="draftExpires"
              class="rounded-lg border border-zinc-300 px-3 py-2"
              type="date"
              :min="localDay(0)"
            >
          </label>
          <p
            v-if="draftDateError"
            class="mt-2 text-sm text-red-700"
            role="alert"
          >
            {{ draftDateError }}
          </p>
          <div class="mt-4">
            <p class="text-sm text-zinc-500">
              People, optional
            </p>
            <div class="mt-2 flex flex-wrap gap-2">
              <button
                v-for="member in members"
                :key="member.id"
                class="rounded-full border px-3 py-1 text-sm"
                :class="memberPicked(member) ? 'border-transparent bg-pea font-bold text-squid' : 'border-zinc-300 bg-white text-zinc-700'"
                type="button"
                :aria-pressed="memberPicked(member)"
                @click="toggleDraftMember(member)"
              >
                {{ member.name }}
              </button>
            </div>
          </div>
          <p
            v-if="error"
            class="mt-4 text-sm text-red-700"
            role="alert"
          >
            {{ error }}
          </p>
          <div class="mt-5 flex flex-wrap justify-end gap-2">
            <button
              class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
              type="button"
              @click="emit('update:creating', false)"
            >
              Cancel
            </button>
            <button
              class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-60"
              type="button"
              :disabled="busy"
              @click="submitDraft"
            >
              {{ busy ? "Creating…" : "Create and copy link" }}
            </button>
          </div>
          </template>
        </div>
      </div>
    </Teleport>
  </section>
</template>
