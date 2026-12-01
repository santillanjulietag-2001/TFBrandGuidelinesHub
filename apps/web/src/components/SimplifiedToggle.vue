<script setup lang="ts">
export type SimplifiedChoice = {
  id: string;
  name: string;
};

const props = defineProps<{
  checked: boolean;
  label?: string;
  versions?: SimplifiedChoice[];
  versionId?: string;
}>();
const emit = defineEmits<{
  change: [value: boolean];
  pick: [id: string];
}>();

function onChange(event: Event): void {
  const input = event.target;
  if (input instanceof HTMLInputElement) {
    emit("change", input.checked);
  }
}

function onPick(event: Event): void {
  const input = event.target;
  if (input instanceof HTMLSelectElement && input.value) {
    emit("pick", input.value);
  }
}

function caption(): string {
  const picked = props.versions?.find((version) => version.id === props.versionId);
  const name = picked?.name.trim() || props.label?.trim();
  return name || "Simplified";
}
</script>

<template>
  <div
    class="flex min-w-0 max-w-full items-start gap-1.5 text-xs text-zinc-600"
    :title="label || versionId ? 'Only ' + caption() + '. Other versions stay as they are.' : undefined"
    @click.stop
    @mousedown.stop
  >
    <label
      class="flex items-start gap-1.5"
      :class="versions && versions.length ? 'shrink-0' : 'min-w-0'"
    >
      <input
        class="mt-0.5 h-3.5 w-3.5 shrink-0 accent-squid"
        type="checkbox"
        :checked="checked"
        :aria-label="'Include in ' + caption()"
        @change="onChange"
      >
      <span
        v-if="!versions || !versions.length"
        class="min-w-0 leading-4"
      >{{ caption() }}</span>
    </label>
    <select
      v-if="versions && versions.length"
      class="mt-px w-0 min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-xs leading-4 text-zinc-600 outline-none"
      :value="versionId"
      aria-label="Simplified version"
      @change="onPick"
    >
      <option
        v-for="version in versions"
        :key="version.id"
        :value="version.id"
      >
        {{ version.name.trim() || "Simplified" }}
      </option>
    </select>
  </div>
</template>
