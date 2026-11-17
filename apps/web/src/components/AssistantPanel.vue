<script setup lang="ts">
import { nextTick, ref } from "vue";
import { api } from "../api";
import AssetDate from "./AssetDate.vue";

type CitedSource = { label: string; text: string; href: string | null };
type CitedAsset = { id: string; name: string; href: string; image: string | null; createdAt?: string };
type ChatMessage = {
  role: "user" | "assistant";
  text: string;
  sources?: CitedSource[];
  assets?: CitedAsset[];
};

const open = ref(false);
const input = ref("");
const pending = ref(false);
const error = ref("");
const messages = ref<ChatMessage[]>([]);
const thread = ref<HTMLElement | null>(null);

async function send(): Promise<void> {
  const text = input.value.trim();
  if (!text || pending.value) {
    return;
  }
  input.value = "";
  error.value = "";
  messages.value = [...messages.value, { role: "user", text }];
  pending.value = true;
  await scrollThread();
  try {
    const result = await api<{ answer: string; sources: CitedSource[]; assets: CitedAsset[] }>("/api/library/assistant", {
      method: "POST",
      body: JSON.stringify({ message: text }),
    });
    messages.value = [...messages.value, {
      role: "assistant",
      text: result.answer,
      sources: result.sources,
      assets: result.assets,
    }];
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "AskForkie could not answer.";
  } finally {
    pending.value = false;
    await scrollThread();
  }
}

async function scrollThread(): Promise<void> {
  await nextTick();
  const box = thread.value;
  const last = box?.querySelector(":scope > div:last-of-type");
  last?.scrollIntoView({ block: "start" });
}
</script>

<template>
  <button
    v-if="!open"
    class="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-pea px-4 py-2.5 text-sm font-bold tracking-tight text-squid shadow-lg"
    type="button"
    @click="open = true"
  >
    <svg
      class="h-4 w-4"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3 3.5h10a1 1 0 0 1 1 1V10a1 1 0 0 1-1 1H7l-3 2.2V11H3a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linejoin="round"
      />
    </svg>
    AskForkie
  </button>
  <aside
    v-else
    class="fixed inset-y-0 right-0 z-40 flex w-full max-w-sm flex-col border-l border-zinc-200 bg-white md:sticky md:top-0 md:h-screen md:shrink-0"
    aria-label="AskForkie"
  >
    <div class="flex items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3">
      <h2 class="text-sm font-semibold text-mint">
        AskForkie
      </h2>
      <button
        class="rounded-lg px-3 py-1.5 text-sm font-semibold text-mint hover:bg-parsnip"
        type="button"
        @click="open = false"
      >
        Close
      </button>
    </div>
    <div
      ref="thread"
      class="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4"
    >
      <p
        v-if="messages.length === 0"
        class="text-sm leading-6 text-zinc-600"
      >
        Ask me about the brand. I'll look through the published pages and the files added for me, and show you the exact lines.
      </p>
      <div
        v-for="(message, index) in messages"
        :key="index"
        class="rounded-2xl px-3 py-2 text-sm leading-6"
        :class="message.role === 'user' ? 'ml-8 bg-pea text-squid whitespace-pre-wrap' : 'mr-6 bg-zinc-100 text-squid'"
      >
        <template v-if="message.role === 'assistant' && message.sources && message.sources.length">
          <p class="mb-3">
            {{ message.text }}
          </p>
          <div
            v-for="(source, sourceIndex) in message.sources"
            :key="source.label + sourceIndex"
            :class="sourceIndex > 0 ? 'mt-4' : ''"
          >
            <router-link
              v-if="source.href"
              class="font-semibold text-mint underline"
              :to="source.href"
            >
              {{ source.label }}
            </router-link>
            <p
              v-else
              class="font-semibold"
            >
              {{ source.label }}
            </p>
            <p class="mt-1">
              {{ source.text }}
            </p>
          </div>
          <ul
            v-if="message.assets && message.assets.length"
            class="mt-3 space-y-2"
          >
            <li
              v-for="asset in message.assets"
              :key="asset.id"
            >
              <router-link
                class="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white p-1.5"
                :to="asset.href"
              >
                <img
                  v-if="asset.image"
                  class="h-12 w-16 shrink-0 rounded-lg bg-zinc-100 object-contain"
                  :src="asset.image"
                  alt=""
                >
                <span class="min-w-0">
                  <span class="block truncate font-medium">{{ asset.name }}</span>
                  <AssetDate :value="asset.createdAt" />
                  <span class="block text-xs text-mint">Open in the library</span>
                </span>
              </router-link>
            </li>
          </ul>
        </template>
        <template v-else>
          {{ message.text }}
        </template>
      </div>
      <p
        v-if="pending"
        class="text-sm text-zinc-500"
      >
        One moment, I'm checking the guidelines…
      </p>
      <p
        v-if="error"
        class="text-sm text-red-700"
        role="alert"
      >
        {{ error }}
      </p>
    </div>
    <form
      class="flex items-end gap-2 border-t border-zinc-200 p-3"
      @submit.prevent="send"
    >
      <label class="min-w-0 flex-1">
        <span class="sr-only">Ask a question</span>
        <textarea
          v-model="input"
          class="h-20 w-full resize-none rounded-xl border border-zinc-300 px-3 py-2 text-sm"
          placeholder="Ask a question"
          maxlength="500"
          @keydown.enter.exact.prevent="send"
        />
      </label>
      <button
        class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
        type="submit"
        :disabled="pending || input.trim().length === 0"
      >
        Send
      </button>
    </form>
  </aside>
</template>
