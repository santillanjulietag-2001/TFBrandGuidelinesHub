<script setup lang="ts">
import { computed } from "vue";
import { fileKindTone } from "../file-kind-tone";

const props = defineProps<{
  kind: string;
}>();

const label = computed(() => (props.kind || "FILE").trim() || "FILE");
const tone = computed(() => fileKindTone(label.value));
const long = computed(() => label.value.length >= 7);

const lines = computed(() => {
  const value = label.value;
  const space = value.indexOf(" ");
  if (space > 0 && space < value.length - 1) {
    return [value.slice(0, space), value.slice(space + 1)];
  }
  const mid = Math.floor(value.length / 2);
  return [value.slice(0, mid), value.slice(mid)];
});

const lineChars = computed(() => Math.max(lines.value[0]?.length ?? 1, lines.value[1]?.length ?? 1));
</script>

<template>
  <span
    class="file-kind-mark absolute inset-0 flex items-center justify-center"
    :style="{
      backgroundColor: tone.background,
      color: tone.color,
      '--chars': String(Math.max(label.length, 1)),
      '--line-chars': String(lineChars),
    }"
  >
    <span
      class="file-kind-line"
      :class="{ 'is-long': long, 'is-short': label.length <= 4 }"
    >{{ label }}</span>
    <span
      v-if="long"
      class="file-kind-stack"
    >
      <span>{{ lines[0] }}</span>
      <span>{{ lines[1] }}</span>
    </span>
  </span>
</template>

<style scoped>
.file-kind-mark {
  container-type: size;
}

.file-kind-line,
.file-kind-stack {
  max-width: 100%;
  text-align: center;
  font-weight: 500;
  line-height: 1.05;
}

.file-kind-line {
  white-space: nowrap;
  font-size: min(15px, 64cqh, calc((100cqi - 12px) / (var(--chars) * 0.72)));
}

.file-kind-line.is-short {
  letter-spacing: 0.04em;
}

.file-kind-stack {
  display: none;
  flex-direction: column;
  align-items: center;
  font-size: min(13px, 34cqh, calc((100cqi - 12px) / (var(--line-chars) * 0.72)));
}

.file-kind-stack span {
  white-space: nowrap;
}

@container (max-width: 7rem) {
  .file-kind-line.is-long {
    display: none;
  }

  .file-kind-stack {
    display: flex;
  }
}
</style>
