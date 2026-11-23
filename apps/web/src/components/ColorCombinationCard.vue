<script setup lang="ts">
import { computed, ref } from "vue";
import RichText from "./RichText.vue";

type ColorSpec = { label: string; value: string };

const props = defineProps<{
  label: string;
  note: string;
  colors: { name: string; hex: string; specs?: ColorSpec[] }[];
}>();

const copiedKey = ref("");
const background = computed(() => props.colors[0]?.hex || "#f4f4f5");
const hasValues = computed(() => props.colors.some((color) => (color.specs?.length ?? 0) > 0));

async function copyValue(key: string, value: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      throw new Error("Clipboard is unavailable.");
    }
  } catch {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    if (!copied) {
      return;
    }
  }
  copiedKey.value = key;
  window.setTimeout(() => {
    if (copiedKey.value === key) {
      copiedKey.value = "";
    }
  }, 1200);
}

const caption = computed(() => {
  const [first, ...rest] = props.colors;
  if (!first) {
    return "";
  }
  if (rest.length === 0) {
    return first.name;
  }
  return rest.map((color) => color.name).join(", ") + " on " + first.name;
});
</script>

<template>
  <article class="overflow-hidden rounded-xl border border-zinc-200">
    <div
      class="flex min-h-36 items-center justify-center p-4"
      :style="{ backgroundColor: background, boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.08)' }"
    >
      <p
        v-if="colors.length === 2"
        class="text-5xl font-semibold tracking-tight"
        :style="{ color: colors[1]?.hex }"
      >
        Aa
      </p>
      <div
        v-else-if="colors.length > 2"
        class="flex w-full max-w-xs flex-col gap-2"
      >
        <div
          v-for="color in colors.slice(1)"
          :key="color.name + color.hex"
          class="flex h-8 items-center rounded-md px-3 text-xs font-medium text-white"
          :style="{ backgroundColor: color.hex, boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.12)' }"
        >
          <span class="truncate mix-blend-difference">{{ color.name }}</span>
        </div>
      </div>
      <span
        v-else-if="colors.length === 1"
        class="text-sm font-medium mix-blend-difference"
      >{{ colors[0]?.name }}</span>
    </div>
    <div class="p-3">
      <h4 class="text-sm font-semibold">
        {{ label || "Combination" }}
      </h4>
      <p
        v-if="caption"
        class="mt-1 text-xs text-zinc-500"
      >
        {{ caption }}
      </p>
      <ul
        v-if="colors.length && !hasValues"
        class="mt-3 flex flex-wrap gap-2"
      >
        <li
          v-for="color in colors"
          :key="'swatch-' + color.name + color.hex"
          class="flex items-center gap-1.5"
        >
          <span
            class="h-4 w-4 rounded border border-zinc-200"
            :style="{ backgroundColor: color.hex }"
          />
          <span class="text-xs">{{ color.name }}</span>
        </li>
      </ul>
      <div
        v-else-if="hasValues"
        class="mt-3 space-y-3"
      >
        <div
          v-for="color in colors"
          :key="'values-' + color.name + color.hex"
        >
          <div class="flex items-center gap-2">
            <span
              class="h-4 w-4 rounded border border-zinc-200"
              :style="{ backgroundColor: color.hex }"
            />
            <span class="text-xs font-medium">{{ color.name }}</span>
          </div>
          <ul class="mt-1 space-y-1">
            <li
              v-for="spec in color.specs ?? []"
              :key="spec.label + spec.value"
              class="flex items-center gap-2"
            >
              <span class="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-400">{{ spec.label }}</span>
              <span class="min-w-0 flex-1 truncate font-mono text-xs">{{ spec.value }}</span>
              <button
                class="rounded-md px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100"
                type="button"
                @click="copyValue(color.name + ':' + spec.label + ':' + spec.value, spec.value)"
              >
                {{ copiedKey === color.name + ":" + spec.label + ":" + spec.value ? "Copied" : "Copy" }}
              </button>
            </li>
            <li
              v-if="(color.specs?.length ?? 0) === 0"
              class="pl-6 text-xs text-zinc-500"
            >
              No color values yet.
            </li>
          </ul>
        </div>
      </div>
      <RichText
        v-if="note"
        class="mt-2 text-sm leading-5 text-zinc-600"
        :text="note"
      />
    </div>
  </article>
</template>
