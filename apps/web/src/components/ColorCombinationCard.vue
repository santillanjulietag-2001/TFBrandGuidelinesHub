<script setup lang="ts">
import { computed } from "vue";
import RichText from "./RichText.vue";

const props = defineProps<{
  label: string;
  note: string;
  colors: { name: string; hex: string }[];
}>();

const background = computed(() => props.colors[0]?.hex || "#f4f4f5");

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
        v-if="colors.length"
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
      <RichText
        v-if="note"
        class="mt-2 text-sm leading-5 text-zinc-600"
        :text="note"
      />
    </div>
  </article>
</template>
