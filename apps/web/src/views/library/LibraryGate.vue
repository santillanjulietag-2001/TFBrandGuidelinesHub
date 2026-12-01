<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import { accessTeamError, filledTeammates, type AccessTeammate } from "../../access-team";
import { api } from "../../api";
import AccessTeamFields from "../../components/AccessTeamFields.vue";
import BrandMark from "../../components/BrandMark.vue";

const props = defineProps<{
  status: "none" | "pending" | "declined";
  visitor: string;
  declineReason: string;
}>();

const emit = defineEmits<{
  resolved: [status: "pending" | "approved" | "declined", declineReason?: string];
}>();

const name = ref("");
const email = ref("");
const note = ref("");
const people = ref<{ key: string; name: string; email: string }[]>([]);
const included = ref<AccessTeammate[]>([]);
const already = ref<{ name: string; email: string; outcome: "pending" | "approved" }[]>([]);
const error = ref("");
const submitting = ref(false);
let pollTimer = 0;

watch(() => props.status, (status) => {
  window.clearInterval(pollTimer);
  if (status !== "pending") {
    return;
  }
  pollTimer = window.setInterval(() => {
    void refresh();
  }, 4000);
}, { immediate: true });

onBeforeUnmount(() => {
  window.clearInterval(pollTimer);
});

async function refresh(): Promise<void> {
  try {
    const current = await api<{ status: string; declineReason?: string }>("/api/access");
    if (current.status === "approved" || current.status === "declined") {
      emit("resolved", current.status, current.declineReason ?? "");
    }
  } catch {
    // The page stays on the waiting message until the next check.
  }
}

async function submit(): Promise<void> {
  error.value = accessTeamError(email.value, people.value);
  if (error.value) {
    return;
  }
  submitting.value = true;
  try {
    const saved = await api<{
      outcome: "created" | "pending" | "approved";
      people: AccessTeammate[];
      already: { name: string; email: string; outcome: "pending" | "approved" }[];
    }>("/api/access", {
      method: "POST",
      body: JSON.stringify({
        name: name.value,
        email: email.value,
        note: note.value,
        people: filledTeammates(people.value),
      }),
    });
    included.value = saved.people;
    already.value = saved.already;
    emit("resolved", saved.outcome === "created" ? "pending" : saved.outcome, "");
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The request could not be sent.";
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="min-h-screen bg-white text-squid">
    <header class="border-b border-zinc-200 px-5 py-4 sm:px-8">
      <BrandMark row />
    </header>
    <section class="mx-auto max-w-xl px-5 py-8 sm:px-8">
      <h1 class="text-3xl font-semibold text-mint">
        Request access
      </h1>
      <p class="mt-3 text-sm leading-6 text-zinc-600">
        Ask the brand team for the user version of the Brand Hub. You can include other people on your team in the same request. The first time, they review it. After they approve you, you can come back and open it.
      </p>
      <div
        v-if="status === 'pending'"
        class="mt-8 rounded-2xl border border-pea bg-pea/40 px-5 py-4"
      >
        <p class="font-semibold text-squid">
          Request sent<span v-if="visitor">, {{ visitor }}</span>
        </p>
        <p class="mt-2 text-sm leading-6 text-zinc-700">
          The brand team will review it. This page opens the Brand Hub when they approve you.
        </p>
        <p
          v-if="included.length"
          class="mt-3 text-sm leading-6 text-zinc-700"
        >
          You also asked for {{ included.length === 1 ? "1 other person" : included.length + " other people" }}:
        </p>
        <ul
          v-if="included.length"
          class="mt-2 grid gap-1"
        >
          <li
            v-for="person in included"
            :key="person.email"
            class="text-sm text-zinc-700"
          >
            <span class="font-medium">{{ person.name }}</span>
            · {{ person.email }}
          </li>
        </ul>
        <p
          v-if="already.length"
          class="mt-3 text-sm leading-6 text-zinc-700"
        >
          {{ already.length === 1 ? "1 person already had a request, so they were left as they are." : already.length + " people already had a request, so they were left as they are." }}
        </p>
      </div>
      <form
        v-else
        class="mt-8"
        @submit.prevent="submit"
      >
        <div
          v-if="status === 'declined'"
          class="mb-4"
        >
          <p class="text-sm leading-6 text-zinc-600">
            The brand team declined the last request. You can ask again.
          </p>
          <p
            v-if="declineReason"
            class="mt-2 whitespace-pre-wrap text-sm leading-6 text-zinc-700"
          >
            {{ declineReason }}
          </p>
        </div>
        <label
          class="block text-sm font-medium"
          for="gate-name"
        >
          Your name
        </label>
        <input
          id="gate-name"
          v-model="name"
          class="mt-2 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
          autocomplete="name"
          required
          type="text"
        >
        <label
          class="mt-4 block text-sm font-medium"
          for="gate-email"
        >
          Your email
        </label>
        <input
          id="gate-email"
          v-model="email"
          class="mt-2 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
          autocomplete="email"
          required
          type="email"
        >
        <AccessTeamFields v-model="people" />
        <label
          class="mt-4 block text-sm font-medium"
          for="gate-note"
        >
          Why you need access
          <span class="font-normal text-zinc-500">(optional)</span>
        </label>
        <textarea
          id="gate-note"
          v-model="note"
          class="mt-2 min-h-28 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
          maxlength="600"
        />
        <p
          v-if="error"
          class="mt-4 text-sm text-red-700"
          role="alert"
        >
          {{ error }}
        </p>
        <button
          class="mt-6 rounded-full bg-pea px-5 py-2.5 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
          type="submit"
          :disabled="submitting"
        >
          {{ submitting ? "Sending…" : "Send request" }}
        </button>
      </form>
    </section>
  </div>
</template>
