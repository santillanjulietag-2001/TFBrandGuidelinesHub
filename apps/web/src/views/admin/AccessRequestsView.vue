<script setup lang="ts">
import { computed, inject, onMounted, ref, watch } from "vue";
import { api } from "../../api";
import LoadingSpinner from "../../components/LoadingSpinner.vue";

type AccessRequest = {
  id: string;
  versionName: string;
  expiresOn: string;
  name: string;
  email: string;
  note: string;
  status: "pending" | "approved" | "declined";
  declineReason: string;
  batchId: string;
  submittedBy: string;
  createdAt: string;
};

type AccessGroup = {
  id: string;
  lead: AccessRequest;
  members: AccessRequest[];
  tabs: AccessRequest["status"][];
};

const refreshAccessCount = inject<() => void>("refreshAccessCount", () => {});
const requests = ref<AccessRequest[]>([]);
const filter = ref<AccessRequest["status"]>("pending");
const error = ref("");
const ready = ref(false);
const busyId = ref("");
const decliningId = ref("");
const declineDraft = ref("");

const groups = computed(() => {
  const buckets = new Map<string, AccessRequest[]>();
  for (const request of requests.value) {
    const key = request.batchId || request.id;
    const list = buckets.get(key) ?? [];
    list.push(request);
    buckets.set(key, list);
  }
  return [...buckets.values()].map((members) => {
    const lead = members.find((member) => member.submittedBy && member.email === member.submittedBy) ?? members[0];
    const ordered = [lead, ...members.filter((member) => member.id !== lead.id)];
    return { id: lead.id, lead, members: ordered, tabs: groupTabs(ordered) };
  });
});
const visible = computed(() => groups.value.filter((group) => group.tabs.includes(filter.value)));
const counts = computed(() => ({
  pending: groups.value.filter((group) => group.tabs.includes("pending")).length,
  approved: groups.value.filter((group) => group.tabs.includes("approved")).length,
  declined: groups.value.filter((group) => group.tabs.includes("declined")).length,
}));

const filters: { id: AccessRequest["status"]; label: string }[] = [
  { id: "pending", label: "Waiting" },
  { id: "approved", label: "Approved" },
  { id: "declined", label: "Declined" },
];

onMounted(() => {
  void load();
});

watch(filter, () => {
  cancelDecline();
});

async function load(): Promise<void> {
  error.value = "";
  try {
    const loaded = await api<{ requests: AccessRequest[] }>("/api/admin/access-requests");
    requests.value = loaded.requests;
    refreshAccessCount();
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "Access requests could not be opened.";
  } finally {
    ready.value = true;
  }
}

function isBusy(group: AccessGroup): boolean {
  return busyId.value === group.id || group.members.some((member) => member.id === busyId.value);
}

function openDecline(group: AccessGroup): AccessRequest | undefined {
  return group.members.find((member) => member.id === decliningId.value);
}

function waitingToApprove(group: AccessGroup): AccessRequest[] {
  return group.members.filter((member) => member.status === "pending" && member.id !== decliningId.value);
}

function startDecline(id: string): void {
  if (busyId.value) {
    return;
  }
  decliningId.value = id;
  declineDraft.value = "";
  error.value = "";
}

function cancelDecline(): void {
  decliningId.value = "";
  declineDraft.value = "";
}

async function decide(
  group: AccessGroup,
  members: AccessRequest[],
  status: "approved" | "declined",
  reason = "",
): Promise<void> {
  if (members.length === 0 || isBusy(group)) {
    return;
  }
  const only = members.length === 1 ? members[0] : undefined;
  busyId.value = only ? only.id : group.id;
  error.value = "";
  try {
    for (const member of members) {
      const saved = await api<AccessRequest>("/api/admin/access-requests/" + member.id, {
        method: "PATCH",
        body: JSON.stringify(status === "declined" ? { status, reason } : { status }),
      });
      requests.value = requests.value.map((item) => (item.id === saved.id ? saved : item));
    }
    if (members.some((member) => member.id === decliningId.value)) {
      cancelDecline();
    }
    refreshAccessCount();
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The request could not be updated.";
  } finally {
    busyId.value = "";
  }
}

function confirmDecline(group: AccessGroup): void {
  const member = openDecline(group);
  if (!member) {
    return;
  }
  void decide(group, [member], "declined", declineDraft.value);
}

function groupTabs(members: AccessRequest[]): AccessRequest["status"][] {
  if (members.some((member) => member.status === "pending")) {
    return ["pending"];
  }
  const tabs: AccessRequest["status"][] = [];
  if (members.some((member) => member.status === "approved")) {
    tabs.push("approved");
  }
  if (members.some((member) => member.status === "declined")) {
    tabs.push("declined");
  }
  return tabs.length > 0 ? tabs : ["pending"];
}

function statusLabel(status: AccessRequest["status"]): string {
  if (status === "approved") {
    return "Approved";
  }
  if (status === "declined") {
    return "Declined";
  }
  return "Waiting";
}

function formatDay(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) {
    return "";
  }
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function requestedOn(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function emptyLabel(): string {
  if (filter.value === "approved") {
    return "No approved requests yet.";
  }
  if (filter.value === "declined") {
    return "No declined requests.";
  }
  return "No one is waiting for access.";
}
</script>

<template>
  <section class="px-5 py-6 sm:px-8">
    <h1 class="text-3xl font-semibold">
      Access
    </h1>
    <p class="mt-3 max-w-2xl text-sm leading-6 text-zinc-600">
      People ask here for the user version of the Brand Hub, for themselves or for their team. On a shared request, approve one person and decline another. A decline can include a short reason, or none.
    </p>
    <div
      class="mt-6 flex flex-wrap gap-2"
      role="tablist"
      aria-label="Request status"
    >
      <button
        v-for="item in filters"
        :key="item.id"
        class="rounded-full px-3 py-1 text-sm"
        :class="filter === item.id ? 'bg-pea font-semibold text-squid' : 'text-squid/80 hover:bg-parsnip'"
        type="button"
        role="tab"
        :aria-selected="filter === item.id"
        @click="filter = item.id"
      >
        {{ item.label }}
        <span class="tabular-nums">{{ counts[item.id] }}</span>
      </button>
    </div>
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
      v-else-if="visible.length === 0"
      class="mt-8 text-sm text-zinc-500"
    >
      {{ emptyLabel() }}
    </p>
    <ul
      v-else
      class="mt-6 grid max-w-3xl gap-3"
    >
      <li
        v-for="group in visible"
        :key="group.id"
        class="rounded-2xl border border-zinc-200 px-5 py-4"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="font-semibold text-squid">
              {{ group.lead.name }}
              <span
                v-if="group.members.length > 1"
                class="font-normal text-zinc-600"
              >
                and {{ group.members.length - 1 }} {{ group.members.length === 2 ? "other person" : "other people" }}
              </span>
            </p>
            <a
              class="mt-1 block truncate text-sm text-mint"
              :href="'mailto:' + group.lead.email"
            >{{ group.lead.email }}</a>
            <p class="mt-2 text-sm text-zinc-600">
              {{ group.lead.versionName }}
              <span v-if="formatDay(group.lead.expiresOn)"> · link available until {{ formatDay(group.lead.expiresOn) }}</span>
            </p>
            <p class="mt-1 text-xs text-zinc-500">
              Requested {{ requestedOn(group.lead.createdAt) }}
            </p>
          </div>
          <div
            v-if="group.members.length === 1 && decliningId !== group.lead.id"
            class="flex shrink-0 gap-2"
          >
            <button
              v-if="group.lead.status !== 'approved'"
              class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
              type="button"
              :disabled="isBusy(group)"
              @click="decide(group, [group.lead], 'approved')"
            >
              Approve
            </button>
            <button
              v-if="group.lead.status !== 'declined'"
              class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50"
              type="button"
              :disabled="isBusy(group)"
              @click="startDecline(group.lead.id)"
            >
              Decline
            </button>
          </div>
          <button
            v-else-if="waitingToApprove(group).length > 1"
            class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
            type="button"
            :disabled="isBusy(group)"
            @click="decide(group, waitingToApprove(group), 'approved')"
          >
            Approve all
          </button>
        </div>
        <p
          v-if="group.members.length === 1 && group.lead.status === 'declined' && group.lead.declineReason"
          class="mt-3 whitespace-pre-wrap text-sm leading-6 text-zinc-600"
        >
          {{ group.lead.declineReason }}
        </p>
        <ul
          v-if="group.members.length > 1"
          class="mt-4 grid gap-3 border-t border-zinc-100 pt-4"
        >
          <li
            v-for="member in group.members"
            :key="member.id"
            class="flex flex-wrap items-start justify-between gap-3"
          >
            <div class="min-w-0 flex-1">
              <p class="text-sm text-zinc-700">
                <span class="font-medium text-squid">{{ member.name }}</span>
                ·
                <a
                  class="text-mint"
                  :href="'mailto:' + member.email"
                >{{ member.email }}</a>
                <span class="text-zinc-500"> · {{ statusLabel(member.status) }}</span>
              </p>
              <p
                v-if="member.status === 'declined' && member.declineReason && decliningId !== member.id"
                class="mt-1 whitespace-pre-wrap text-sm leading-6 text-zinc-600"
              >
                {{ member.declineReason }}
              </p>
              <div
                v-if="decliningId === member.id"
                class="mt-3"
              >
                <label
                  class="block text-sm font-medium"
                  :for="'decline-reason-' + member.id"
                >
                  Why are you declining?
                  <span class="font-normal text-zinc-500">(optional)</span>
                </label>
                <textarea
                  :id="'decline-reason-' + member.id"
                  v-model="declineDraft"
                  class="mt-2 min-h-20 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
                  maxlength="600"
                  autofocus
                />
                <div class="mt-3 flex gap-2">
                  <button
                    class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50"
                    type="button"
                    :disabled="isBusy(group)"
                    @click="confirmDecline(group)"
                  >
                    Decline
                  </button>
                  <button
                    class="rounded-full px-4 py-2 text-sm font-medium text-zinc-600 disabled:opacity-50"
                    type="button"
                    :disabled="isBusy(group)"
                    @click="cancelDecline"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
            <div
              v-if="decliningId !== member.id"
              class="flex shrink-0 gap-2"
            >
              <button
                v-if="member.status !== 'approved'"
                class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
                type="button"
                :disabled="isBusy(group)"
                @click="decide(group, [member], 'approved')"
              >
                Approve
              </button>
              <button
                v-if="member.status !== 'declined'"
                class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50"
                type="button"
                :disabled="isBusy(group)"
                @click="startDecline(member.id)"
              >
                Decline
              </button>
            </div>
          </li>
        </ul>
        <div
          v-if="group.members.length === 1 && openDecline(group)"
          class="mt-3"
        >
          <label
            class="block text-sm font-medium"
            :for="'decline-reason-' + group.lead.id"
          >
            Why are you declining?
            <span class="font-normal text-zinc-500">(optional)</span>
          </label>
          <textarea
            :id="'decline-reason-' + group.lead.id"
            v-model="declineDraft"
            class="mt-2 min-h-20 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
            maxlength="600"
            autofocus
          />
          <div class="mt-3 flex gap-2">
            <button
              class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50"
              type="button"
              :disabled="isBusy(group)"
              @click="confirmDecline(group)"
            >
              Decline
            </button>
            <button
              class="rounded-full px-4 py-2 text-sm font-medium text-zinc-600 disabled:opacity-50"
              type="button"
              :disabled="isBusy(group)"
              @click="cancelDecline"
            >
              Cancel
            </button>
          </div>
        </div>
        <p
          v-if="group.lead.note"
          class="mt-3 whitespace-pre-wrap text-sm leading-6 text-zinc-700"
        >
          {{ group.lead.note }}
        </p>
      </li>
    </ul>
  </section>
</template>
