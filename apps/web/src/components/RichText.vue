<script setup lang="ts">
import { computed } from "vue";
import { presentDonts, renderRichText } from "../rich-text";

const props = defineProps<{
  text: string;
}>();

const html = computed(() => presentDonts(renderRichText(props.text)));
</script>

<template>
  <div
    v-if="html"
    class="rich-text"
    v-html="html"
  />
</template>
