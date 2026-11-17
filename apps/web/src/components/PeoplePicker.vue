<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { sortMembers, type WorkspaceMember } from "../members";
import MemberAvatar from "./MemberAvatar.vue";

const props = defineProps<{
  modelValue: string;
  members: WorkspaceMember[];
  currentUserId: string;
  compact?: boolean;
}>();

const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const open = ref(false);
const query = ref("");
const root = ref<HTMLElement | null>(null);
const menu = ref<HTMLElement | null>(null);
const button = ref<HTMLButtonElement | null>(null);
const search = ref<HTMLInputElement | null>(null);
const menuStyle = ref({ top: "0px", left: "0px", width: "240px" });

const ordered = computed(() => sortMembers(props.members, props.currentUserId));
const selected = computed(() => props.members.find((member) => member.id === props.modelValue) ?? null);
const filtered = computed(() => {
  const needle = query.value.trim().toLowerCase();
  if (!needle) {
    return ordered.value;
  }
  return ordered.value.filter((member) => member.name.toLowerCase().includes(needle));
});

watch(open, (value) => {
  if (!value) {
    window.removeEventListener("scroll", placeMenu, true);
    window.removeEventListener("resize", placeMenu);
    return;
  }
  query.value = "";
  requestAnimationFrame(() => {
    placeMenu();
    search.value?.focus();
  });
  if (props.compact) {
    window.addEventListener("scroll", placeMenu, true);
    window.addEventListener("resize", placeMenu);
  }
});

function placeMenu(): void {
  if (!props.compact) {
    return;
  }
  const rect = button.value?.getBoundingClientRect();
  if (!rect) {
    return;
  }
  const width = Math.max(rect.width, 240);
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
  const menuHeight = 320;
  const below = rect.bottom + 6;
  const top = below + menuHeight > window.innerHeight - 8 ? Math.max(8, rect.top - menuHeight - 6) : below;
  menuStyle.value = { top: top + "px", left: left + "px", width: width + "px" };
}

function toggle(): void {
  open.value = !open.value;
}

function choose(id: string): void {
  emit("update:modelValue", id);
  open.value = false;
}

function clear(): void {
  emit("update:modelValue", "");
  open.value = false;
}

function onPointerDown(event: PointerEvent): void {
  if (!open.value) {
    return;
  }
  const target = event.target;
  if (target instanceof Node && (root.value?.contains(target) || menu.value?.contains(target))) {
    return;
  }
  open.value = false;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    open.value = false;
  }
}

onMounted(() => {
  document.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("keydown", onKeydown);
});

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", onPointerDown);
  document.removeEventListener("keydown", onKeydown);
  window.removeEventListener("scroll", placeMenu, true);
  window.removeEventListener("resize", placeMenu);
});
</script>

<template>
  <div
    ref="root"
    class="relative"
    :class="compact ? '' : 'mt-2'"
    @click.stop
  >
    <button
      ref="button"
      class="flex w-full items-center gap-2 bg-white text-left font-normal"
      :class="compact ? 'rounded-lg border border-zinc-200 px-2 py-1 text-xs' : 'rounded-xl border border-stone-300 px-3 py-2'"
      type="button"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-label="selected ? 'Creator ' + selected.name : 'Creator'"
      @click="toggle"
    >
      <template v-if="selected">
        <MemberAvatar
          :name="selected.name"
          size="sm"
        />
        <span class="min-w-0 flex-1 truncate">{{ selected.name }}</span>
        <span
          v-if="selected.id === currentUserId"
          class="text-xs text-stone-500"
        >You</span>
      </template>
      <span
        v-else-if="modelValue"
        class="min-w-0 flex-1 truncate"
      >{{ modelValue }}</span>
      <span
        v-else
        class="min-w-0 flex-1 truncate text-stone-500"
      >Select a person</span>
      <svg
        class="h-4 w-4 shrink-0 text-stone-500"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M4 6.5 8 10.5 12 6.5"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>
    <Teleport
      to="body"
      :disabled="!compact"
    >
      <div
        v-if="open"
        ref="menu"
        class="overflow-hidden rounded-xl bg-zinc-900 text-white shadow-xl"
        :class="compact ? 'fixed z-[80]' : 'absolute z-30 mt-2 w-full'"
        :style="compact ? menuStyle : undefined"
        role="listbox"
        aria-label="Brand team"
      >
      <div class="border-b border-white/10 p-2">
        <input
          ref="search"
          v-model="query"
          class="w-full rounded-lg bg-white/10 px-3 py-2 text-sm text-white outline-none placeholder:text-white/50"
          type="search"
          placeholder="Search people..."
          aria-label="Search people"
        >
      </div>
      <p class="px-3 pt-2 text-xs text-white/50">
        Brand team
      </p>
      <ul class="max-h-72 overflow-y-auto py-1">
        <li v-if="filtered.length === 0">
          <p class="px-3 py-2 text-sm text-white/60">
            No people match this search.
          </p>
        </li>
        <li
          v-for="member in filtered"
          :key="member.id"
        >
          <button
            class="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-white/10"
            type="button"
            role="option"
            :aria-selected="member.id === modelValue"
            @click="choose(member.id)"
          >
            <MemberAvatar
              :name="member.name"
              size="sm"
            />
            <span class="min-w-0 flex-1 truncate">
              {{ member.name }}
              <span
                v-if="member.id === currentUserId"
                class="text-white/50"
              >(You)</span>
            </span>
            <svg
              v-if="member.id === modelValue"
              class="h-4 w-4 shrink-0"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M3.5 8.2 6.4 11.1 12.5 4.8"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </li>
      </ul>
      <div
        v-if="modelValue"
        class="border-t border-white/10 p-2"
      >
        <button
          class="w-full rounded-lg px-3 py-2 text-left text-sm text-white/70 hover:bg-white/10"
          type="button"
          @click="clear"
        >
          Clear creator
        </button>
      </div>
    </div>
    </Teleport>
  </div>
</template>
