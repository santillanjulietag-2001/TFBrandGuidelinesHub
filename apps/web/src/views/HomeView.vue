<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { defaultHomeScreen } from "@tfhub/shared";
import { api } from "../api";
import BackButton from "../components/BackButton.vue";
import LoadingSpinner from "../components/LoadingSpinner.vue";
import HomeScreen from "../components/HomeScreen.vue";

type HomeCard = {
  title: string;
  body: string;
  button: string;
  titleColor: string;
  bodyColor: string;
  buttonColor: string;
  buttonFill: string;
};
type HomeDisplay = {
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
};

const router = useRouter();
const canGoBack = typeof router.options.history.state.back === "string";
const ready = ref(false);
const screen = ref<HomeDisplay>({ ...defaultHomeScreen, mediaUrl: null, eyebrowUrl: null });

onMounted(async () => {
  try {
    screen.value = await api<HomeDisplay>("/api/home");
  } catch {
    screen.value = { ...defaultHomeScreen, mediaUrl: null, eyebrowUrl: null };
  } finally {
    ready.value = true;
  }
});
</script>

<template>
  <LoadingSpinner
    v-if="!ready"
    class="min-h-screen justify-center"
    label="Opening"
  />
  <HomeScreen
    v-else
    :eyebrow="screen.eyebrow"
    :title="screen.title"
    :intro="screen.intro"
    :eyebrow-color="screen.eyebrowColor"
    :eyebrow-url="screen.eyebrowUrl"
    :title-color="screen.titleColor"
    :intro-color="screen.introColor"
    :background="screen.background"
    :color="screen.color"
    :media-url="screen.mediaUrl"
    :cards="screen.cards"
  >
    <template #top>
      <div
        v-if="canGoBack"
        class="px-6 pt-6"
      >
        <BackButton fallback="/library" />
      </div>
    </template>
  </HomeScreen>
</template>
