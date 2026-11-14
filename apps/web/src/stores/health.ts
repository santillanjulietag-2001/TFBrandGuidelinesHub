import { healthResponseSchema } from "@tfhub/shared";
import { defineStore } from "pinia";
import { ref } from "vue";

export const useHealthStore = defineStore("health", () => {
  const status = ref<"loading" | "ready" | "unavailable">("loading");
  const detail = ref("Checking the local API.");

  async function load(): Promise<void> {
    status.value = "loading";
    detail.value = "Checking the local API.";

    try {
      const response = await fetch("/api/health");
      if (!response.ok) {
        throw new Error("Health check failed");
      }
      healthResponseSchema.parse(await response.json());
      status.value = "ready";
      detail.value = "SQLite and local file storage are ready.";
    } catch {
      status.value = "unavailable";
      detail.value = "The API is not reachable. Start it with pnpm dev:api.";
    }
  }

  return { status, detail, load };
});
