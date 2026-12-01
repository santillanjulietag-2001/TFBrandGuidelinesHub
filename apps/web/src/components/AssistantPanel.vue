<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { api } from "../api";
import AssetDate from "./AssetDate.vue";
import RichText from "./RichText.vue";

type CitedSource = { label: string; text: string; href: string | null };
type CitedAsset = { id: string; name: string; href: string; image: string | null; createdAt?: string };
type ChatMessage = {
  role: "user" | "assistant";
  text: string;
  sources?: CitedSource[];
  assets?: CitedAsset[];
};
type FrequentQuestion = { id: string; question: string };
type ChatThread = {
  id: string;
  createdAt: number;
  messages: ChatMessage[];
  error: string;
};

const maxOpenChats = 10;
const defaultGreeting = "Ask me about the brand. I'll look through the published pages and the files added for me, and show you the exact lines.";
const open = ref(false);
const input = ref("");
const greeting = ref(defaultGreeting);
const faqs = ref<FrequentQuestion[]>([]);
const chats = ref<ChatThread[]>([]);
const activeId = ref<string | null>(null);
const pendingIds = ref<string[]>([]);
const limitMessage = ref("");
const thread = ref<HTMLElement | null>(null);
const tabsEl = ref<HTMLElement | null>(null);
let chatSequence = 0;

const activeChat = computed(() => chats.value.find((chat) => chat.id === activeId.value) ?? null);
const messages = computed(() => activeChat.value?.messages ?? []);
const error = computed(() => activeChat.value?.error ?? "");
const pending = computed(() => activeId.value !== null && pendingIds.value.includes(activeId.value));

async function openPanel(): Promise<void> {
  open.value = true;
  await loadFaqs();
}

async function loadFaqs(): Promise<void> {
  try {
    const loaded = await api<{ greeting?: string; faqs: FrequentQuestion[] }>("/api/library/assistant/faqs");
    faqs.value = loaded.faqs ?? [];
    if (loaded.greeting?.trim()) {
      greeting.value = loaded.greeting.trim();
    }
  } catch {
    faqs.value = [];
  }
}

async function send(): Promise<void> {
  await ask(input.value, null);
}

function chatById(id: string): ChatThread | undefined {
  return chats.value.find((chat) => chat.id === id);
}

function chatTitle(chat: ChatThread): string {
  return chat.messages.find((message) => message.role === "user")?.text.trim() || "New chat";
}

function chatLabel(chat: ChatThread): string {
  const title = chatTitle(chat);
  return title.length > 18 ? `${title.slice(0, 18)}…` : title;
}

function latestChat(list: ChatThread[]): ChatThread | null {
  return list.reduce<ChatThread | null>((latest, chat) => {
    if (!latest || chat.createdAt > latest.createdAt) {
      return chat;
    }
    return latest;
  }, null);
}

function createChat(): string | null {
  if (chats.value.length >= maxOpenChats) {
    limitMessage.value = "Close a chat to start another. You can keep 10 open.";
    return null;
  }
  const id = `chat-${++chatSequence}`;
  chats.value = [...chats.value, { id, createdAt: chatSequence, messages: [], error: "" }];
  activeId.value = id;
  limitMessage.value = "";
  return id;
}

function selectChat(id: string): void {
  if (activeId.value === id) {
    return;
  }
  activeId.value = id;
  limitMessage.value = "";
  const chat = chatById(id);
  if (chat && chat.messages.length === 0) {
    void nextTick(() => {
      if (thread.value) {
        thread.value.scrollTop = 0;
      }
    });
  } else {
    void scrollThread();
  }
  void scrollActiveTab();
}

function closeChat(id: string): void {
  pendingIds.value = pendingIds.value.filter((pendingId) => pendingId !== id);
  const remaining = chats.value.filter((chat) => chat.id !== id);
  chats.value = remaining;
  limitMessage.value = "";
  const latest = latestChat(remaining);
  activeId.value = latest?.id ?? null;
  input.value = "";
  if (!latest || latest.messages.length === 0) {
    void nextTick(() => {
      if (thread.value) {
        thread.value.scrollTop = 0;
      }
    });
  } else {
    void scrollThread();
  }
  void scrollActiveTab();
}

function startNewConversation(): void {
  const current = activeChat.value;
  if (current && current.messages.length === 0) {
    return;
  }
  const empty = chats.value.find((chat) => chat.messages.length === 0);
  if (empty) {
    input.value = "";
    selectChat(empty.id);
    return;
  }
  if (chats.value.length >= maxOpenChats) {
    limitMessage.value = "Close a chat to start another. You can keep 10 open.";
    return;
  }
  input.value = "";
  createChat();
  void nextTick(() => {
    if (thread.value) {
      thread.value.scrollTop = 0;
    }
  });
  void scrollActiveTab();
}

async function ask(raw: string, faqId: string | null): Promise<void> {
  const text = raw.trim();
  if (!text) {
    return;
  }
  let chatId = activeId.value;
  if (chatId && pendingIds.value.includes(chatId)) {
    return;
  }
  if (!chatId) {
    chatId = createChat();
    if (!chatId) {
      return;
    }
  }
  const chat = chatById(chatId);
  if (!chat) {
    return;
  }
  input.value = "";
  chat.error = "";
  chat.messages = [...chat.messages, { role: "user", text }];
  pendingIds.value = [...pendingIds.value, chatId];
  await scrollThread();
  void scrollActiveTab();
  try {
    const result = await api<{ answer: string; sources: CitedSource[]; assets: CitedAsset[] }>("/api/library/assistant", {
      method: "POST",
      body: JSON.stringify(faqId ? { message: text, faqId } : { message: text }),
    });
    const current = chatById(chatId);
    if (!current) {
      return;
    }
    current.messages = [...current.messages, {
      role: "assistant",
      text: result.answer,
      sources: result.sources,
      assets: result.assets,
    }];
  } catch (caught) {
    const current = chatById(chatId);
    if (!current) {
      return;
    }
    current.error = caught instanceof Error ? caught.message : "AskForkie could not answer.";
  } finally {
    pendingIds.value = pendingIds.value.filter((id) => id !== chatId);
    if (activeId.value === chatId) {
      await scrollThread();
    }
  }
}

async function scrollThread(): Promise<void> {
  await nextTick();
  const box = thread.value;
  const last = box?.querySelector(":scope > div:last-of-type");
  last?.scrollIntoView({ block: "start" });
}

async function scrollActiveTab(): Promise<void> {
  await nextTick();
  tabsEl.value?.querySelector<HTMLElement>("[data-active='true']")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
</script>

<template>
  <button
    v-if="!open"
    class="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-pea px-4 py-2.5 text-sm font-bold tracking-tight text-squid shadow-lg"
    type="button"
    @click="openPanel"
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
    <div class="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3">
      <div class="flex min-w-0 items-center gap-2">
        <h2 class="text-sm font-semibold text-mint">
          AskForkie
        </h2>
        <button
          v-if="messages.length > 0"
          class="rounded-full border border-zinc-200 px-2.5 py-1 text-xs font-semibold text-zinc-600 hover:bg-parsnip"
          type="button"
          @click="startNewConversation"
        >
          New chat
        </button>
      </div>
      <button
        class="shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold text-mint hover:bg-parsnip"
        type="button"
        @click="open = false"
      >
        Close
      </button>
    </div>
    <div
      v-if="chats.length"
      ref="tabsEl"
      class="flex gap-1 overflow-x-auto border-b border-zinc-200 px-3 py-2 [scrollbar-width:thin]"
      role="tablist"
      aria-label="Chats"
    >
      <div
        v-for="chat in chats"
        :key="chat.id"
        class="flex shrink-0 items-center rounded-full border pl-2.5"
        :class="chat.id === activeId ? 'border-mint bg-parsnip' : 'border-zinc-200 bg-white'"
        :data-active="chat.id === activeId ? 'true' : undefined"
        role="tab"
        :aria-selected="chat.id === activeId"
      >
        <button
          class="max-w-32 truncate py-1 text-left text-xs font-semibold text-squid"
          type="button"
          :title="chatTitle(chat)"
          @click="selectChat(chat.id)"
        >
          {{ chatLabel(chat) }}
        </button>
        <button
          class="px-2 py-1 text-sm leading-none text-zinc-500 hover:text-squid"
          type="button"
          :aria-label="'Close chat: ' + chatTitle(chat)"
          @click="closeChat(chat.id)"
        >
          ×
        </button>
      </div>
    </div>
    <div
      ref="thread"
      class="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4"
    >
      <template v-if="messages.length === 0">
        <div class="mr-6 rounded-2xl bg-zinc-100 px-3 py-2 text-sm leading-6 text-squid">
          <RichText :text="greeting" />
        </div>
        <div
          v-if="faqs.length"
          class="space-y-1"
        >
          <p class="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Frequent questions
          </p>
          <button
            v-for="faq in faqs"
            :key="faq.id"
            class="w-full rounded-lg px-2.5 py-1.5 text-left text-sm leading-5 text-squid hover:bg-parsnip disabled:opacity-50"
            type="button"
            :disabled="pending"
            @click="ask(faq.question, faq.id)"
          >
            {{ faq.question }}
          </button>
        </div>
      </template>
      <div
        v-for="(message, index) in messages"
        :key="(activeId ?? 'new') + '-' + index"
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
    <div class="border-t border-zinc-200">
      <p
        v-if="limitMessage"
        class="px-3 pt-2 text-xs text-red-700"
        role="alert"
      >
        {{ limitMessage }}
      </p>
      <form
        class="flex items-end gap-2 p-3"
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
    </div>
  </aside>
</template>
