<script setup lang="ts">
import { computed } from "vue";
import { noteCountMark, type NoteCount } from "../collaboration";
import type { WorkspaceMember } from "../members";
import AssetNoteBadge from "./AssetNoteBadge.vue";

const props = defineProps<{
  assetId?: string;
  counts: Record<string, NoteCount>;
  members: WorkspaceMember[];
  ready?: boolean;
}>();

const mark = computed(() => (props.assetId ? noteCountMark(props.counts[props.assetId]) : null));
</script>

<template>
  <AssetNoteBadge
    v-if="assetId && mark"
    inline
    :asset-id="assetId"
    :label="mark.label"
    :task="mark.task"
    :members="members"
  />
  <p
    v-else-if="assetId && ready"
    class="mt-1 text-xs font-semibold text-zinc-400"
  >
    No comments
  </p>
</template>
