<script setup lang="ts">
import { ref } from "vue";
import AssetDate from "./AssetDate.vue";

export type ColorSpec = { label: string; value: string };

export type BreakdownColor = {
  id: string;
  name: string;
  hex: string;
  createdAt?: string;
  specs: ColorSpec[];
};

withDefaults(defineProps<{
  colors: BreakdownColor[];
  strip?: boolean;
}>(), {
  strip: true,
});

const copiedKey = ref("");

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
</script>

<template>
  <div class="space-y-3">
    <div
      v-if="strip && colors.length"
      class="flex h-14 overflow-hidden rounded-xl border border-zinc-200"
    >
      <span
        v-for="color in colors"
        :key="'strip-' + color.id"
        class="h-full min-w-0 flex-1"
        :style="{ backgroundColor: color.hex }"
        :title="color.name"
      />
    </div>
    <article
      v-for="color in colors"
      :key="color.id"
      class="rounded-xl border border-zinc-200 p-3"
    >
      <div class="flex items-start gap-3">
        <span
          class="h-14 w-14 shrink-0 rounded-lg border border-zinc-200"
          :style="{ backgroundColor: color.hex }"
        />
        <div class="min-w-0 flex-1">
          <div class="flex items-start justify-between gap-2">
            <h4 class="truncate text-sm font-medium">
              {{ color.name }}
            </h4>
            <AssetDate :value="color.createdAt" />
          </div>
          <ul class="mt-2 space-y-1">
            <li
              v-for="spec in color.specs"
              :key="spec.label + spec.value"
              class="flex items-center gap-2"
            >
              <span class="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-400">{{ spec.label }}</span>
              <span class="min-w-0 flex-1 truncate font-mono text-xs">{{ spec.value }}</span>
              <button
                class="rounded-md px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100"
                type="button"
                @click="copyValue(color.id + ':' + spec.label + ':' + spec.value, spec.value)"
              >
                {{ copiedKey === color.id + ":" + spec.label + ":" + spec.value ? "Copied" : "Copy" }}
              </button>
            </li>
            <li
              v-if="color.specs.length === 0"
              class="text-xs text-zinc-500"
            >
              No color values yet.
            </li>
          </ul>
        </div>
      </div>
    </article>
  </div>
</template>
