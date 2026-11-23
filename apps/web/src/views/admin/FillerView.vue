<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from "vue";
import { api } from "../../api";
import BrandManualDialog from "../../components/BrandManualDialog.vue";
import { useCategoriesStore } from "../../stores/categories";

type Applied = { categoryId: string; name: string; action: "add" | "update" | "remove"; title: string };
type ChatMessage = { id: number; role: "user" | "assistant"; text: string; applied: Applied[]; images: string[] };
type PastedImage = { id: number; file: File; url: string };

const pictureTypes = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/jpg"]);
const maxImages = 12;
const maxImageBytes = 12 * 1024 * 1024;

const library = useCategoriesStore();
const draft = ref("");
const pending = ref(false);
const dragging = ref(false);
const note = ref("");
const log = ref<HTMLElement | null>(null);
const messages = ref<ChatMessage[]>([]);
const images = ref<PastedImage[]>([]);
const keptUrls: string[] = [];
let nextId = 0;
let nextImageId = 0;

onBeforeUnmount(() => {
  const urls = new Set([...keptUrls, ...images.value.map((image) => image.url)]);
  for (const url of urls) {
    URL.revokeObjectURL(url);
  }
});

const examples = [
  "Add a Do’s and don’ts section to every page",
  "Quiero que agregues una sección de Do’s and don’ts en todas las páginas",
];

function refreshLibrary(): void {
  void library.refresh();
  void library.loadOutlines();
  library.bumpPages();
}

async function send(text?: string): Promise<void> {
  const message = (text ?? draft.value).trim();
  const attached = images.value;
  if ((!message && attached.length === 0) || pending.value) {
    return;
  }
  const snapshot = attached.map((image) => image);
  draft.value = "";
  images.value = [];
  for (const image of snapshot) {
    keptUrls.push(image.url);
  }
  messages.value = [...messages.value, { id: nextId++, role: "user", text: message, applied: [], images: snapshot.map((image) => image.url) }];
  pending.value = true;
  note.value = "";
  await scrollLog();
  try {
    const result = await api<{ reply: string; applied: Applied[] }>("/api/admin/filler", {
      method: "POST",
      body: requestBody(message, snapshot),
    });
    messages.value = [...messages.value, { id: nextId++, role: "assistant", text: result.reply, applied: result.applied, images: [] }];
    if (result.applied.length > 0) {
      refreshLibrary();
    } else if (snapshot.length > 0) {
      draft.value = message;
      images.value = snapshot;
    }
  } catch (caught) {
    const text = caught instanceof Error ? caught.message : "The change could not be applied.";
    messages.value = [...messages.value, { id: nextId++, role: "assistant", text, applied: [], images: [] }];
    if (snapshot.length > 0 && images.value.length === 0) {
      draft.value = message;
      images.value = snapshot;
    }
  } finally {
    pending.value = false;
    await scrollLog();
  }
}

function requestBody(message: string, attached: PastedImage[]): BodyInit {
  if (attached.length === 0) {
    return JSON.stringify({ message });
  }
  const body = new FormData();
  body.set("message", message);
  for (const image of attached) {
    body.append("images", image.file);
  }
  return body;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    void send();
  }
}

function onPaste(event: ClipboardEvent): void {
  const files = clipboardFiles(event.clipboardData);
  if (!files.some(isPictureFile)) {
    return;
  }
  event.preventDefault();
  addImages(files);
}

function onDragOver(event: DragEvent): void {
  if (!Array.from(event.dataTransfer?.types ?? []).includes("Files")) {
    return;
  }
  event.preventDefault();
  dragging.value = true;
}

function onDragLeave(event: DragEvent): void {
  const next = event.relatedTarget;
  if (next instanceof Node && event.currentTarget instanceof Node && event.currentTarget.contains(next)) {
    return;
  }
  dragging.value = false;
}

function onDrop(event: DragEvent): void {
  event.preventDefault();
  dragging.value = false;
  addImages(Array.from(event.dataTransfer?.files ?? []));
}

function addImages(files: File[]): void {
  const pictures = files.filter(isPictureFile).map(namedPicture);
  if (!pictures.length) {
    note.value = files.length ? "Paste a PNG, JPG, GIF, or WEBP image." : "";
    return;
  }
  const tooLarge = pictures.find((file) => file.size > maxImageBytes);
  if (tooLarge) {
    note.value = "That image is too large. The limit is 12 MB.";
    return;
  }
  const room = maxImages - images.value.length;
  if (room <= 0) {
    note.value = "Paste up to 12 images.";
    return;
  }
  const next = pictures.slice(0, room).map((file) => {
    const url = URL.createObjectURL(file);
    return { id: nextImageId++, file, url };
  });
  images.value = [...images.value, ...next];
  note.value = pictures.length > room ? "Paste up to 12 images." : "";
}

function removeImage(id: number): void {
  const image = images.value.find((item) => item.id === id);
  if (!image) {
    return;
  }
  images.value = images.value.filter((item) => item.id !== id);
  if (!messages.value.some((message) => message.images.includes(image.url))) {
    URL.revokeObjectURL(image.url);
  }
}

function clipboardFiles(data: DataTransfer | null): File[] {
  if (!data) {
    return [];
  }
  const found: File[] = [];
  const seen = new Set<string>();
  const add = (file: File | null): void => {
    if (!file || seen.has(fileKey(file))) {
      return;
    }
    seen.add(fileKey(file));
    found.push(file);
  };
  for (const item of data.items) {
    if (item.kind === "file") {
      add(item.getAsFile());
    }
  }
  for (const file of data.files) {
    add(file);
  }
  return found;
}

function fileKey(file: File): string {
  return [file.name, file.size, file.type, file.lastModified].join(":");
}

function isPictureFile(file: File): boolean {
  if (pictureTypes.has(file.type)) {
    return true;
  }
  return !file.type && /\.(png|jpe?g|gif|webp)$/i.test(file.name);
}

function namedPicture(file: File): File {
  const type = file.type === "image/jpg" ? "image/jpeg" : file.type;
  const extension = type === "image/jpeg" ? "jpg" : type === "image/gif" ? "gif" : type === "image/webp" ? "webp" : "png";
  const name = file.name.trim() || "Pasted image." + extension;
  if (name === file.name && (type || "image/png") === (file.type || "image/png")) {
    return file;
  }
  return new File([file], name, { type: type || "image/png" });
}

async function scrollLog(): Promise<void> {
  await nextTick();
  log.value?.scrollTo({ top: log.value.scrollHeight });
}

function actionLabel(action: Applied["action"]): string {
  if (action === "add") {
    return "Added";
  }
  if (action === "update") {
    return "Updated";
  }
  return "Removed";
}
</script>

<template>
  <section class="px-5 py-6 sm:px-8">
    <h1 class="text-3xl font-semibold">
      Brand Manual Filler
    </h1>
    <p class="mt-3 max-w-2xl text-sm leading-6 text-zinc-600">
      Fill the guideline pages from a manual, or ask for a change and have it applied. You can write in English or Spanish.
    </p>

    <h2 class="mt-8 text-xl font-semibold">
      1. Upload the manual
    </h2>
    <p class="mt-2 max-w-2xl text-sm leading-6 text-zinc-600">
      Upload the brand manual and fill the pages automatically. Files already in each folder stay.
    </p>
    <div class="mt-4 max-w-2xl">
      <BrandManualDialog
        embedded
        @applied="refreshLibrary"
      />
    </div>

    <h2 class="mt-10 text-xl font-semibold">
      2. Completion assistant
    </h2>
    <p class="mt-2 max-w-2xl text-sm leading-6 text-zinc-600">
      Describe the change in English or Spanish. Name the page and the section, and say what the text should say. The assistant can rewrite, add or remove a section, change an introduction, delete every asset on a page, or place pasted images in a section you name.
    </p>
    <div class="mt-4 flex max-w-2xl flex-col rounded-2xl border border-zinc-200 bg-white">
      <div
        ref="log"
        class="max-h-[28rem] space-y-3 overflow-y-auto px-4 py-4"
        aria-live="polite"
      >
        <p
          v-if="messages.length === 0"
          class="text-sm leading-6 text-zinc-500"
        >
          Explain the change the way you would to a teammate. For example: rewrite Clear space on Logos so the minimum margin is the height of the T. You can also paste a PNG, JPG, GIF, or WEBP image and name the section that should show it.
        </p>
        <article
          v-for="message in messages"
          :key="message.id"
          class="flex"
          :class="message.role === 'user' ? 'justify-end' : 'justify-start'"
        >
          <div
            class="max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-6"
            :class="message.role === 'user' ? 'bg-pea text-squid' : 'bg-zinc-100 text-zinc-800'"
          >
            <p v-if="message.text">{{ message.text }}</p>
            <div
              v-if="message.images.length"
              class="flex flex-wrap gap-2"
              :class="message.text ? 'mt-2' : ''"
            >
              <img
                v-for="(src, index) in message.images"
                :key="src"
                class="h-20 w-20 rounded-lg object-cover"
                :src="src"
                :alt="'Pasted image ' + (index + 1)"
              >
            </div>
            <ul
              v-if="message.applied.length"
              class="mt-2 space-y-1"
            >
              <li
                v-for="item in message.applied"
                :key="item.categoryId + item.action + item.title"
              >
                {{ actionLabel(item.action) }} {{ item.title }} · {{ item.name }}
              </li>
            </ul>
          </div>
        </article>
        <p
          v-if="pending"
          class="text-sm text-zinc-500"
        >
          Applying the change…
        </p>
      </div>
      <div class="flex flex-wrap gap-2 border-t border-zinc-200 px-4 py-3">
        <button
          v-for="example in examples"
          :key="example"
          class="rounded-full border border-zinc-300 px-3 py-1 text-left text-xs text-zinc-600 hover:bg-zinc-50 disabled:opacity-50"
          type="button"
          :disabled="pending"
          @click="send(example)"
        >
          {{ example }}
        </button>
      </div>
      <form
        class="border-t border-zinc-200 px-4 py-3"
        :class="dragging ? 'bg-zinc-50' : ''"
        @submit.prevent="send()"
        @paste="onPaste"
        @dragover="onDragOver"
        @dragleave="onDragLeave"
        @drop="onDrop"
      >
        <div
          v-if="images.length"
          class="mb-2 flex flex-wrap gap-2"
        >
          <div
            v-for="image in images"
            :key="image.id"
            class="relative"
          >
            <img
              class="h-16 w-16 rounded-lg border border-zinc-200 object-cover"
              :src="image.url"
              :alt="image.file.name"
            >
            <button
              class="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full border border-zinc-300 bg-white text-xs leading-none text-zinc-600 hover:bg-zinc-50"
              type="button"
              aria-label="Remove image"
              :disabled="pending"
              @click="removeImage(image.id)"
            >
              ×
            </button>
          </div>
        </div>
        <div class="flex items-end gap-2">
          <textarea
            v-model="draft"
            class="min-h-11 flex-1 resize-none rounded-xl border border-zinc-300 px-3 py-2 text-sm"
            rows="2"
            maxlength="4000"
            placeholder="Rewrite Clear space on Logos: Leave a margin at least the height of the T."
            :disabled="pending"
            @keydown="onKeydown"
          />
          <button
            class="rounded-full bg-pea px-4 py-2 text-sm font-bold tracking-tight text-squid disabled:opacity-50"
            type="submit"
            :disabled="pending || (!draft.trim() && images.length === 0)"
          >
            Send
          </button>
        </div>
        <p
          v-if="note"
          class="mt-2 text-xs text-zinc-500"
        >
          {{ note }}
        </p>
      </form>
    </div>
  </section>
</template>
