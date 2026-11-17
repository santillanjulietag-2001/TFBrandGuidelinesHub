<script setup lang="ts">
import { computed } from "vue";

type BrandColor = { id: string; name: string; hex: string };

const color = defineModel<string>({ required: true });
const props = defineProps<{
  label: string;
  brandColors: BrandColor[];
}>();

const brandValue = computed(() => {
  const match = props.brandColors.find((swatch) => swatch.hex.toLowerCase() === color.value.toLowerCase());
  return match?.hex ?? "";
});

function chooseBrand(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  if (value) {
    color.value = value;
  }
}
</script>

<template>
  <span class="flex items-center gap-2 font-normal">
    <input
      v-model="color"
      class="h-8 w-10 cursor-pointer rounded border border-zinc-300 bg-white"
      type="color"
      :aria-label="label + ' colour'"
    >
    <select
      v-if="brandColors.length"
      class="max-w-36 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm"
      :value="brandValue"
      :aria-label="label + ' brand colour'"
      @change="chooseBrand"
    >
      <option value="">
        Custom
      </option>
      <option
        v-for="swatch in brandColors"
        :key="swatch.id + swatch.hex"
        :value="swatch.hex"
      >
        {{ swatch.name }}
      </option>
    </select>
  </span>
</template>
