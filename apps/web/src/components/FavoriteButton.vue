<script setup lang="ts">
defineProps<{ active: boolean }>();
defineEmits<{ toggle: [] }>();
</script>

<template>
  <button
    class="rounded-md p-1.5"
    :class="active ? 'text-mint' : 'text-zinc-500 hover:bg-zinc-100 hover:text-mint'"
    type="button"
    :aria-pressed="active"
    :aria-label="active ? 'Remove from favorites' : 'Add to favorites'"
    :title="active ? 'Remove from favorites' : 'Add to favorites'"
    @mousedown.prevent
    @click.stop.prevent="$emit('toggle')"
  >
    <svg
      class="h-4 w-4"
      viewBox="0 0 24 24"
      :fill="active ? 'currentColor' : 'none'"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M12 20s-7-4.4-7-9a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 4.6-7 9-7 9Z" />
    </svg>
  </button>
</template>
