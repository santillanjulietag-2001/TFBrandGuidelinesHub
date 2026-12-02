<script setup lang="ts">
import { computed, inject, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { accessTeamError, filledTeammates, type AccessTeammate } from "../../access-team";
import { api } from "../../api";
import AccessTeamFields from "../../components/AccessTeamFields.vue";
import LoadingSpinner from "../../components/LoadingSpinner.vue";
import { canOpenBrandHub, keepRequestFormForTesting } from "../../hub-access";
import type { PublicCatalog } from "./LibraryLayout.vue";

const route = useRoute();
const router = useRouter();
const catalog = inject<PublicCatalog>("publicCatalog");
const refreshHubAccess = inject<() => void>("refreshHubAccess", () => {});
const token = computed(() => (typeof route.params.token === "string" ? route.params.token : ""));
const share = computed(() => catalog?.share ?? null);
const until = computed(() => formatDay(share.value?.expiresOn ?? ""));
const name = ref("");
const email = ref("");
const note = ref("");
const people = ref<{ key: string; name: string; email: string }[]>([]);
const included = ref<AccessTeammate[]>([]);
const already = ref<{ name: string; email: string; outcome: "pending" | "approved" }[]>([]);
const error = ref("");
const outcome = ref("");
const submitting = ref(false);
const checking = ref(true);

const title = computed(() => share.value?.name.trim() || "this simplified version");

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

onMounted(async () => {
  if (await canOpenBrandHub()) {
    await router.replace("/library");
    return;
  }
  checking.value = false;
});

async function submit(): Promise<void> {
  error.value = accessTeamError(email.value, people.value);
  if (error.value) {
    return;
  }
  submitting.value = true;
  try {
    const saved = await api<{
      outcome: string;
      people: AccessTeammate[];
      already: { name: string; email: string; outcome: "pending" | "approved" }[];
    }>("/api/share/" + encodeURIComponent(token.value) + "/access", {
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
    refreshHubAccess();
    if (!keepRequestFormForTesting && saved.outcome === "approved" && saved.people.length === 0) {
      await router.replace("/library");
      return;
    }
    outcome.value = saved.people.length > 0 ? "created" : saved.outcome;
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The request could not be sent.";
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <LoadingSpinner
    v-if="checking"
    class="min-h-[40vh] justify-center"
    label="Opening"
  />
  <section
    v-else
    class="mx-auto max-w-xl px-5 py-8 sm:px-8"
  >
    <router-link
      class="text-sm font-medium text-mint"
      :to="'/share/' + token"
    >
      Back to this version
    </router-link>
    <h1 class="mt-6 text-3xl font-semibold text-mint">
      Request access
    </h1>
    <p class="mt-3 text-sm leading-6 text-zinc-600">
      Ask the brand team for the extended Brand Hub. You can include other people on your team in the same request. You are viewing {{ title }}.
      <template v-if="until">
        This link is available until {{ until }}.
      </template>
    </p>

    <div
      v-if="outcome === 'created'"
      class="mt-8 rounded-2xl border border-pea bg-pea/40 px-5 py-4"
    >
      <p class="font-semibold text-squid">
        Request sent
      </p>
      <p class="mt-2 text-sm leading-6 text-zinc-700">
        The brand team will review it and decide access to the user version.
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
    <div
      v-else-if="outcome === 'approved'"
      class="mt-8 rounded-2xl border border-pea bg-pea/40 px-5 py-4"
    >
      <p class="font-semibold text-squid">
        Access already approved
      </p>
      <p class="mt-2 text-sm leading-6 text-zinc-700">
        This email already has an approved request for the Brand Hub.
      </p>
    </div>
    <div
      v-else-if="outcome === 'pending'"
      class="mt-8 rounded-2xl border border-zinc-200 px-5 py-4"
    >
      <p class="font-semibold text-squid">
        Already waiting
      </p>
      <p class="mt-2 text-sm leading-6 text-zinc-700">
        A request for this email is already waiting for review.
      </p>
    </div>
    <form
      v-else
      class="mt-8"
      @submit.prevent="submit"
    >
      <label
        class="block text-sm font-medium"
        for="access-name"
      >
        Your name
      </label>
      <input
        id="access-name"
        v-model="name"
        class="mt-2 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
        autocomplete="name"
        required
        type="text"
      >
      <label
        class="mt-4 block text-sm font-medium"
        for="access-email"
      >
        Your email
      </label>
      <input
        id="access-email"
        v-model="email"
        class="mt-2 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
        autocomplete="email"
        required
        type="email"
      >
      <AccessTeamFields v-model="people" />
      <label
        class="mt-4 block text-sm font-medium"
        for="access-note"
      >
        Why you need the extended version
        <span class="font-normal text-zinc-500">(optional)</span>
      </label>
      <textarea
        id="access-note"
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
</template>
