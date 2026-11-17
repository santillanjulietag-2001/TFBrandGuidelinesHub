<script setup lang="ts">
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

const worker = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
GlobalWorkerOptions.workerPort = worker;

const props = defineProps<{ src: string }>();
const host = ref<HTMLDivElement | null>(null);
const message = ref("");
let request = 0;

onMounted(() => {
  void draw();
});

watch(() => props.src, () => {
  void draw();
});

onBeforeUnmount(() => {
  request += 1;
});

async function draw(): Promise<void> {
  const current = ++request;
  message.value = "Opening the PDF…";
  const box = host.value;
  if (!box) {
    return;
  }
  box.replaceChildren();
  try {
    const response = await fetch(props.src, { credentials: "include" });
    if (!response.ok) {
      throw new Error("The PDF could not be opened.");
    }
    const data = new Uint8Array(await response.arrayBuffer());
    if (current !== request) {
      return;
    }
    const pdf = await getDocument({ data }).promise;
    const shown = Math.min(pdf.numPages, 8);
    message.value = "";
    for (let pageNumber = 1; pageNumber <= shown; pageNumber += 1) {
      if (current !== request) {
        return;
      }
      const page = await pdf.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const width = Math.max(box.clientWidth - 24, 280);
      const viewport = page.getViewport({ scale: width / base.width });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.className = "mb-3 w-full bg-white";
      box.append(canvas);
      await page.render({ canvas, viewport }).promise;
    }
    if (pdf.numPages > shown) {
      message.value = "Showing the first " + shown + " pages.";
    }
  } catch {
    if (current === request) {
      message.value = "The PDF could not be opened.";
    }
  }
}
</script>

<template>
  <div class="h-full w-full overflow-auto bg-zinc-200 p-3">
    <p
      v-if="message"
      class="mb-2 text-sm text-zinc-600"
    >
      {{ message }}
    </p>
    <div ref="host" />
  </div>
</template>
