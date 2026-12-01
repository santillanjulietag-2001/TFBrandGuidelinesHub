<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { isPreviewVideo } from "../file-url";

const props = defineProps<{
  images: { src: string; alt: string; contentType?: string }[];
  start?: number;
}>();

const emit = defineEmits<{
  close: [];
}>();

const frame = ref<HTMLElement | null>(null);
const index = ref(0);
const size = ref({ width: "0px", height: "0px" });
const current = computed(() => props.images[index.value] ?? null);
const currentVideo = computed(() => Boolean(current.value && isPreviewVideo(current.value.contentType ?? "", current.value.alt)));
const multiple = computed(() => props.images.length > 1);
const ready = computed(() => size.value.width !== "0px");

function place(start: number): void {
  const last = Math.max(props.images.length - 1, 0);
  index.value = Math.min(Math.max(start, 0), last);
}

place(props.start ?? 0);

function fit(image: HTMLImageElement): void {
  const box = frame.value;
  if (!box || !image.naturalWidth || !image.naturalHeight) {
    return;
  }
  const style = getComputedStyle(box);
  const maxWidth = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const maxHeight = box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const ratio = image.naturalWidth / image.naturalHeight;
  let width = maxWidth;
  let height = width / ratio;
  if (height > maxHeight) {
    height = maxHeight;
    width = height * ratio;
  }
  size.value = {
    width: Math.max(1, Math.floor(width)) + "px",
    height: Math.max(1, Math.floor(height)) + "px",
  };
}

function onLoad(event: Event): void {
  if (event.target instanceof HTMLImageElement) {
    fit(event.target);
  }
}

function onResize(): void {
  const image = frame.value?.querySelector("img");
  if (image instanceof HTMLImageElement && image.complete) {
    fit(image);
  }
}

function step(delta: number): void {
  const count = props.images.length;
  if (count < 2) {
    return;
  }
  size.value = { width: "0px", height: "0px" };
  index.value = (index.value + delta + count) % count;
}

watch(index, () => {
  void nextTick(() => onResize());
});

function onKey(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    emit("close");
    return;
  }
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    step(-1);
  }
  if (event.key === "ArrowRight") {
    event.preventDefault();
    step(1);
  }
}

onMounted(() => {
  window.addEventListener("keydown", onKey);
  window.addEventListener("resize", onResize);
  document.body.style.overflow = "hidden";
  void nextTick(() => onResize());
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKey);
  window.removeEventListener("resize", onResize);
  document.body.style.overflow = "";
});
</script>

<template>
  <Teleport to="body">
    <div
      class="fixed inset-0 z-[70] bg-squid/80"
      role="dialog"
      aria-modal="true"
      :aria-label="current?.alt || 'Image'"
      @click.self="emit('close')"
    >
      <div
        ref="frame"
        class="absolute inset-0 flex items-center justify-center px-4 pb-14 pt-16 sm:px-20"
        @click.self="emit('close')"
      >
        <video
          v-if="current && currentVideo"
          class="max-h-[70vh] max-w-full rounded-xl bg-black object-contain shadow-xl"
          :src="current.src"
          :aria-label="current.alt"
          controls
          playsinline
          autoplay
          muted
        />
        <img
          v-else-if="current"
          class="rounded-xl bg-white object-contain shadow-xl"
          :class="ready ? '' : 'opacity-0'"
          :style="size"
          :src="current.src"
          :alt="current.alt"
          @load="onLoad"
        >
      </div>
      <button
        class="absolute right-4 top-4 rounded-full bg-white px-3 py-2 text-sm font-medium text-squid shadow"
        type="button"
        @click="emit('close')"
      >
        Close
      </button>
      <button
        v-if="multiple"
        class="absolute left-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white text-squid shadow sm:left-5"
        type="button"
        aria-label="Previous image"
        @click="step(-1)"
      >
        <svg
          class="h-5 w-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m15 6-6 6 6 6" />
        </svg>
      </button>
      <button
        v-if="multiple"
        class="absolute right-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white text-squid shadow sm:right-5"
        type="button"
        aria-label="Next image"
        @click="step(1)"
      >
        <svg
          class="h-5 w-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
      </button>
      <p
        v-if="multiple"
        class="absolute bottom-4 left-1/2 -translate-x-1/2 text-sm text-white"
      >
        {{ index + 1 }} / {{ images.length }}
      </p>
    </div>
  </Teleport>
</template>
