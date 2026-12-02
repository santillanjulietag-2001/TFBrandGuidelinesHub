<script setup lang="ts">
import { storeToRefs } from "pinia";
import { computed, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { api } from "../../api";
import LoadingSpinner from "../../components/LoadingSpinner.vue";
import MemberAvatar from "../../components/MemberAvatar.vue";
import { assetByMember, sortMembers, type WorkspaceMember } from "../../members";
import { useCategoriesStore } from "../../stores/categories";
import { useSessionStore } from "../../stores/session";

type AssetFile = { originalName: string; contentType: string; sizeBytes: number } | null;
type Asset = {
  id: string;
  name: string;
  categoryId: string | null;
  createdAt: string;
  createdBy?: string;
  creator?: string;
  tags: string[];
  palette?: { role: "group"; memberIds: string[] } | { role: "member"; groupId: string } | null;
  file: AssetFile;
};

const route = useRoute();
const session = useSessionStore();
const library = useCategoriesStore();
const { categories } = storeToRefs(library);
const members = ref<WorkspaceMember[]>([]);
const assets = ref<Asset[]>([]);
const error = ref("");
const ready = ref(false);

const profileId = computed(() => (typeof route.params.id === "string" ? route.params.id : session.user?.id ?? ""));
const ordered = computed(() => sortMembers(members.value, session.user?.id ?? ""));
const person = computed(() => members.value.find((member) => member.id === profileId.value) ?? null);
const isYou = computed(() => person.value?.id === session.user?.id);
const teammates = computed(() => ordered.value.filter((member) => member.id !== person.value?.id));
const uploaded = computed(() => {
  const member = person.value;
  if (!member) {
    return [];
  }
  return assets.value
    .filter((asset) => assetByMember(asset, member) && !asset.tags.includes("download"))
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
});

function folderName(categoryId: string | null): string {
  if (!categoryId) {
    return "Unclassified";
  }
  return categories.value.find((category) => category.id === categoryId)?.name ?? "Folder";
}

function assetPath(asset: Asset): string {
  return asset.palette?.role === "group" ? "/admin/palettes/" + asset.id : "/admin/assets/" + asset.id;
}

async function load(): Promise<void> {
  error.value = "";
  try {
    const [memberRows, assetRows] = await Promise.all([
      api<WorkspaceMember[]>("/api/admin/members"),
      api<Asset[]>("/api/admin/assets"),
      library.load(),
    ]);
    members.value = memberRows;
    assets.value = assetRows;
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The profile could not be loaded.";
  } finally {
    ready.value = true;
  }
}

onMounted(() => {
  void load();
});
</script>

<template>
  <section class="px-5 py-8 sm:px-8">
    <p
      v-if="error"
      class="text-sm text-red-700"
      role="alert"
    >
      {{ error }}
    </p>
    <div
      v-else-if="person"
      class="max-w-3xl"
    >
      <div class="flex items-center gap-4">
        <MemberAvatar
          :name="person.name"
          size="lg"
        />
        <div>
          <h1 class="text-3xl font-medium tracking-tight">
            {{ person.name }}
          </h1>
          <p
            v-if="isYou"
            class="mt-1 text-sm text-stone-500"
          >
            You
          </p>
        </div>
      </div>

      <dl class="mt-8 grid gap-4 sm:grid-cols-2">
        <div class="rounded-2xl border border-zinc-200 bg-white px-4 py-4">
          <dt class="text-xs font-semibold tracking-wide text-stone-500">
            Role
          </dt>
          <dd class="mt-1 text-lg font-medium">
            {{ person.role }}
          </dd>
        </div>
        <div class="rounded-2xl border border-zinc-200 bg-white px-4 py-4">
          <dt class="text-xs font-semibold tracking-wide text-stone-500">
            Team
          </dt>
          <dd class="mt-1 text-lg font-medium">
            {{ person.team }}
          </dd>
        </div>
      </dl>

      <div class="mt-10 flex flex-wrap items-end justify-between gap-3">
        <h2 class="text-xl font-semibold">
          Assets uploaded
        </h2>
        <router-link
          class="text-sm font-medium text-mint underline"
          :to="{ path: '/admin', query: { creator: person.id } }"
        >
          Filter the library
        </router-link>
      </div>
      <p
        v-if="uploaded.length === 0"
        class="mt-4 text-sm text-stone-600"
      >
        No assets uploaded yet.
      </p>
      <ul
        v-else
        class="mt-4 divide-y divide-zinc-200 overflow-hidden rounded-2xl border border-zinc-200 bg-white"
      >
        <li
          v-for="asset in uploaded"
          :key="asset.id"
        >
          <router-link
            class="flex items-center justify-between gap-4 px-4 py-3 hover:bg-parsnip"
            :to="assetPath(asset)"
          >
            <span class="min-w-0">
              <span class="block truncate font-medium">{{ asset.name }}</span>
              <span class="block truncate text-xs text-stone-500">{{ folderName(asset.categoryId) }}</span>
            </span>
            <span class="shrink-0 text-xs text-stone-500">{{ asset.palette?.role === "member" ? "Color" : asset.palette?.role === "group" ? "Palette" : asset.file ? "File" : "No file" }}</span>
          </router-link>
        </li>
      </ul>

      <h2 class="mt-10 text-xl font-semibold">
        Brand team
      </h2>
      <p class="mt-2 text-sm text-stone-600">
        {{ person.name }} is part of the Brand team<span v-if="teammates.length">, with {{ teammates.length }} other {{ teammates.length === 1 ? "person" : "people" }}</span>.
      </p>
      <ul class="mt-4 grid gap-2 sm:grid-cols-2">
        <li
          v-for="member in ordered"
          :key="member.id"
        >
          <router-link
            class="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-3 py-3 hover:bg-parsnip"
            :class="member.id === person.id ? 'ring-2 ring-mint' : ''"
            :to="member.id === session.user?.id ? { name: 'profile' } : { name: 'member', params: { id: member.id } }"
          >
            <MemberAvatar :name="member.name" />
            <span class="min-w-0">
              <span class="block truncate text-sm font-medium">
                {{ member.name }}
                <span
                  v-if="member.id === session.user?.id"
                  class="font-normal text-stone-500"
                >(You)</span>
              </span>
              <span class="block truncate text-xs text-stone-500">{{ member.role }} · {{ member.team }}</span>
            </span>
          </router-link>
        </li>
      </ul>
    </div>
    <LoadingSpinner
      v-else-if="!ready"
      class="min-h-40 justify-center"
      label="Opening this profile"
    />
    <p
      v-else-if="members.length"
      class="text-sm text-stone-600"
    >
      This person is not in the Brand team.
    </p>
  </section>
</template>
