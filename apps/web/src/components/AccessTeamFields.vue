<script setup lang="ts">
import { computed } from "vue";

type PersonDraft = {
  key: string;
  name: string;
  email: string;
};

const people = defineModel<PersonDraft[]>({ required: true });
const canAdd = computed(() => people.value.length < 20);

function addPerson(): void {
  if (!canAdd.value) {
    return;
  }
  people.value = [...people.value, { key: crypto.randomUUID(), name: "", email: "" }];
}

function removePerson(key: string): void {
  people.value = people.value.filter((person) => person.key !== key);
}
</script>

<template>
  <div class="mt-6">
    <p class="text-sm font-medium">
      Also request access for
    </p>
    <p class="mt-1 text-sm leading-6 text-zinc-500">
      Add the other people on your team. They are included in this same request.
    </p>
    <ul
      v-if="people.length"
      class="mt-3 grid gap-3"
    >
      <li
        v-for="(person, index) in people"
        :key="person.key"
        class="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      >
        <div>
          <label
            class="block text-sm font-medium"
            :for="'team-name-' + person.key"
          >
            Name
          </label>
          <input
            :id="'team-name-' + person.key"
            class="mt-2 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
            v-model="person.name"
            type="text"
            :aria-label="'Person ' + (index + 1) + ' name'"
          >
        </div>
        <div>
          <label
            class="block text-sm font-medium"
            :for="'team-email-' + person.key"
          >
            Email
          </label>
          <input
            :id="'team-email-' + person.key"
            class="mt-2 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
            v-model="person.email"
            type="email"
            :aria-label="'Person ' + (index + 1) + ' email'"
          >
        </div>
        <button
          class="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium"
          type="button"
          @click="removePerson(person.key)"
        >
          Remove
        </button>
      </li>
    </ul>
    <button
      class="mt-3 text-sm font-semibold text-mint disabled:opacity-50"
      type="button"
      :disabled="!canAdd"
      @click="addPerson"
    >
      Add a person
    </button>
  </div>
</template>
