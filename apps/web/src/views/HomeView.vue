<script setup lang="ts">
import { onMounted } from "vue";
import { useHealthStore } from "../stores/health";

const health = useHealthStore();

onMounted(() => {
  void health.load();
});
</script>

<template>
  <main class="min-h-screen bg-stone-50 text-stone-900">
    <div class="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
      <p class="text-sm font-medium tracking-wide text-stone-500">
        Local prototype
      </p>
      <h1 class="mt-3 text-4xl font-medium tracking-tight">
        TheFork Brand Guidelines Hub
      </h1>
      <p class="mt-4 max-w-xl text-lg leading-relaxed text-stone-600">
        This screen checks that the local database and the private file folder are available.
      </p>

      <section
        class="mt-10 rounded-2xl border border-stone-200 bg-white p-6"
        aria-labelledby="services-heading"
      >
        <h2
          id="services-heading"
          class="text-sm font-medium text-stone-500"
        >
          Services
        </h2>
        <p
          class="mt-4 text-base"
          role="status"
        >
          {{ health.detail }}
        </p>
      </section>
    </div>
  </main>
</template>
