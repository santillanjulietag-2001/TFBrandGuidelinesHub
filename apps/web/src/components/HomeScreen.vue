<script setup lang="ts">
import { computed } from "vue";

type HomeCard = {
  title: string;
  body: string;
  button: string;
  titleColor: string;
  bodyColor: string;
  buttonColor: string;
  buttonFill: string;
};

const props = defineProps<{
  eyebrow: string;
  title: string;
  intro: string;
  eyebrowColor: string;
  eyebrowUrl: string | null;
  titleColor: string;
  introColor: string;
  background: "color" | "image" | "video";
  color: string;
  mediaUrl: string | null;
  cards: [HomeCard, HomeCard];
  framed?: boolean;
}>();

const showMedia = computed(() => props.background !== "color" && Boolean(props.mediaUrl));
</script>

<template>
  <section
    class="relative overflow-hidden"
    :class="framed ? 'min-h-[36rem]' : 'min-h-screen'"
    :style="{ backgroundColor: color }"
  >
    <img
      v-if="showMedia && background === 'image' && mediaUrl"
      class="absolute inset-0 h-full w-full object-cover"
      :src="mediaUrl"
      alt=""
    >
    <video
      v-else-if="showMedia && background === 'video' && mediaUrl"
      class="absolute inset-0 h-full w-full object-cover"
      :src="mediaUrl"
      autoplay
      muted
      loop
      playsinline
    />
    <div
      v-if="showMedia"
      class="absolute inset-0 bg-squid/35"
    />
    <div class="relative">
      <slot name="top" />
      <div class="mx-auto flex max-w-3xl flex-col justify-center px-6 py-16" :class="framed ? 'min-h-[36rem]' : 'min-h-screen'">
        <img
          v-if="eyebrowUrl"
          class="h-10 w-auto max-w-xs object-contain object-left"
          :src="eyebrowUrl"
          :alt="eyebrow"
        >
        <p
          v-else
          class="text-sm font-semibold tracking-wide"
          :style="{ color: eyebrowColor }"
        >
          {{ eyebrow }}
        </p>
        <h1
          class="mt-3 text-4xl font-semibold tracking-tight"
          :class="showMedia ? '[text-shadow:0_1px_12px_rgba(0,0,0,0.45)]' : ''"
          :style="{ color: titleColor }"
        >
          {{ title }}
        </h1>
        <p
          class="mt-4 max-w-xl text-lg leading-relaxed"
          :class="showMedia ? '[text-shadow:0_1px_12px_rgba(0,0,0,0.45)]' : ''"
          :style="{ color: introColor }"
        >
          {{ intro }}
        </p>
        <div class="mt-10 grid gap-4 sm:grid-cols-2">
          <article
            v-for="(card, index) in cards"
            :key="index"
            class="rounded-3xl bg-parsnip p-6"
          >
            <h2
              class="text-lg font-semibold"
              :style="{ color: card.titleColor }"
            >
              {{ card.title }}
            </h2>
            <p
              class="mt-3 text-sm leading-relaxed"
              :style="{ color: card.bodyColor }"
            >
              {{ card.body }}
            </p>
            <router-link
              v-if="!framed"
              class="mt-6 inline-flex rounded-full px-5 py-2.5 text-sm font-bold tracking-tight"
              :style="{ color: card.buttonColor, backgroundColor: card.buttonFill }"
              :to="index === 0 ? '/admin' : '/library'"
            >
              {{ card.button }}
            </router-link>
            <span
              v-else
              class="mt-6 inline-flex rounded-full px-5 py-2.5 text-sm font-bold tracking-tight"
              :style="{ color: card.buttonColor, backgroundColor: card.buttonFill }"
            >
              {{ card.button }}
            </span>
          </article>
        </div>
      </div>
    </div>
  </section>
</template>
