<script setup lang="ts">
import { storeToRefs } from "pinia";
import { computed, onMounted, ref } from "vue";
import LoadingSpinner from "../../components/LoadingSpinner.vue";
import RichTextEditor from "../../components/RichTextEditor.vue";
import { useCategoriesStore, type LibraryCategory } from "../../stores/categories";

const library = useCategoriesStore();
const { categories, error } = storeToRefs(library);
const name = ref("");
const parentId = ref("");
const description = ref("");
const ready = ref(false);

const roots = computed(() =>
  categories.value.filter((category) => category.parentId === null).sort((a, b) => a.sortOrder - b.sortOrder),
);

function childrenOf(id: string): LibraryCategory[] {
  return categories.value.filter((category) => category.parentId === id).sort((a, b) => a.sortOrder - b.sortOrder);
}

async function createCategory(): Promise<void> {
  const created = await library.create({
    name: name.value,
    description: description.value,
    parentId: parentId.value || null,
  });
  if (!created) {
    return;
  }
  name.value = "";
  description.value = "";
  parentId.value = "";
}

async function move(group: LibraryCategory[], index: number, direction: -1 | 1): Promise<void> {
  const next = [...group];
  const target = index + direction;
  if (target < 0 || target >= next.length) {
    return;
  }
  const current = next[index];
  const swap = next[target];
  if (!current || !swap) {
    return;
  }
  next[index] = swap;
  next[target] = current;
  await library.reorder(current.parentId, next.map((category) => category.id));
}

async function remove(category: LibraryCategory): Promise<void> {
  if (!window.confirm('Delete "' + category.name + '"? This cannot be undone.')) {
    return;
  }
  await library.remove(category.id);
}

async function toggleVisibility(category: LibraryCategory): Promise<void> {
  await library.setVisibility(category, category.visibility === "visible" ? "hidden" : "visible");
}

onMounted(async () => {
  await library.load();
  ready.value = true;
});
</script>

<template>
  <section class="px-5 py-6 sm:px-8">
    <h1 class="text-3xl font-medium tracking-tight">
      Categories
    </h1>
    <p class="mt-3 max-w-2xl text-stone-600">
      These folders organize TheFork assets. Add a folder, move it up or down, hide it, or remove it when it is empty.
    </p>
    <p
      v-if="error"
      class="mt-4 text-sm text-red-700"
      role="alert"
    >
      {{ error }}
    </p>

    <form
      class="mt-8 grid gap-3 rounded-2xl border border-stone-200 bg-white p-5 sm:grid-cols-2"
      @submit.prevent="createCategory"
    >
      <label
        class="text-sm font-medium"
        for="category-name"
      >
        Name
        <input
          id="category-name"
          v-model="name"
          class="mt-2 w-full rounded-xl border border-stone-300 px-3 py-2 font-normal"
          required
        >
      </label>
      <label
        class="text-sm font-medium"
        for="category-parent"
      >
        Parent
        <select
          id="category-parent"
          v-model="parentId"
          class="mt-2 w-full rounded-xl border border-stone-300 px-3 py-2 font-normal"
        >
          <option value="">
            Top level
          </option>
          <option
            v-for="category in roots"
            :key="category.id"
            :value="category.id"
          >
            {{ category.name }}
          </option>
        </select>
      </label>
      <div class="text-sm font-medium sm:col-span-2">
        Description
        <RichTextEditor
          v-model="description"
          class="mt-2"
          :rows="3"
        />
      </div>
      <button
        class="w-fit rounded-full bg-pea px-5 py-2.5 text-sm font-bold tracking-tight text-squid"
        type="submit"
      >
        Add category
      </button>
    </form>

    <LoadingSpinner
      v-if="!ready"
      class="mt-10 min-h-40 justify-center"
      label="Opening folders"
    />
    <div
      v-else
      class="mt-8 space-y-8"
    >
      <article
        v-for="(category, index) in roots"
        :key="category.id"
      >
        <div class="flex flex-wrap items-center gap-3">
          <h2 class="text-xl font-medium">
            {{ category.name }}
          </h2>
          <span class="text-sm text-stone-500">
            {{ category.visibility }}
          </span>
          <button
            class="text-sm"
            type="button"
            @click="move(roots, index, -1)"
          >
            Up
          </button>
          <button
            class="text-sm"
            type="button"
            @click="move(roots, index, 1)"
          >
            Down
          </button>
          <button
            class="text-sm"
            type="button"
            @click="toggleVisibility(category)"
          >
            {{ category.visibility === "visible" ? "Hide" : "Show" }}
          </button>
          <button
            class="text-sm text-red-700"
            type="button"
            @click="remove(category)"
          >
            Remove
          </button>
        </div>
        <ul class="mt-3 space-y-2">
          <li
            v-for="(child, childIndex) in childrenOf(category.id)"
            :key="child.id"
            class="flex flex-wrap items-center gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3"
          >
            <span>{{ child.name }}</span>
            <span class="text-sm text-stone-500">
              {{ child.visibility }}
            </span>
            <button
              class="text-sm"
              type="button"
              @click="move(childrenOf(category.id), childIndex, -1)"
            >
              Up
            </button>
            <button
              class="text-sm"
              type="button"
              @click="move(childrenOf(category.id), childIndex, 1)"
            >
              Down
            </button>
            <button
              class="text-sm"
              type="button"
              @click="toggleVisibility(child)"
            >
              {{ child.visibility === "visible" ? "Hide" : "Show" }}
            </button>
            <button
              class="text-sm text-red-700"
              type="button"
              @click="remove(child)"
            >
              Remove
            </button>
          </li>
        </ul>
      </article>
    </div>
  </section>
</template>
