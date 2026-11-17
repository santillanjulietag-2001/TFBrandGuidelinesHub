<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { renderRichText, safeHref, sanitizeRichText } from "../rich-text";

const model = defineModel<string>({ required: true });

const props = withDefaults(defineProps<{
  rows?: number;
  placeholder?: string;
}>(), {
  rows: 4,
  placeholder: "",
});

const editor = ref<HTMLElement | null>(null);
const linkOpen = ref(false);
const linkUrl = ref("https://");
const linkError = ref("");
const active = ref<Record<string, boolean>>({});
let savedRange: Range | null = null;
let writing = false;

const minClass = computed(() => {
  if (props.rows <= 2) {
    return "min-h-16";
  }
  if (props.rows <= 3) {
    return "min-h-24";
  }
  if (props.rows <= 4) {
    return "min-h-28";
  }
  return "min-h-40";
});

const marks = [
  { id: "bold", label: "B", title: "Bold", command: "bold", class: "font-bold" },
  { id: "italic", label: "I", title: "Italic", command: "italic", class: "italic" },
  { id: "underline", label: "U", title: "Underline", command: "underline", class: "underline" },
  { id: "strikeThrough", label: "S", title: "Strikethrough", command: "strikeThrough", class: "line-through" },
];

const blocks = [
  { id: "h2", label: "H2", title: "Heading", value: "H2" },
  { id: "h3", label: "H3", title: "Subheading", value: "H3" },
  { id: "p", label: "¶", title: "Paragraph", value: "P" },
  { id: "quote", label: "❝", title: "Quote", value: "BLOCKQUOTE" },
];

const lists = [
  { id: "insertUnorderedList", label: "•", title: "Bulleted list" },
  { id: "insertOrderedList", label: "1.", title: "Numbered list" },
];

const aligns = [
  { id: "justifyLeft", label: "Left", title: "Align left" },
  { id: "justifyCenter", label: "Center", title: "Align center" },
  { id: "justifyRight", label: "Right", title: "Align right" },
];

function paint(): void {
  const field = editor.value;
  if (!field) {
    return;
  }
  const next = renderRichText(model.value);
  if (field.innerHTML !== next) {
    field.innerHTML = next;
  }
  markEmpty();
}

function markEmpty(): void {
  const field = editor.value;
  if (!field) {
    return;
  }
  const empty = !(field.textContent ?? "").replace(/\u00a0/g, " ").trim();
  field.dataset.empty = empty ? "true" : "false";
}

function publish(): void {
  const field = editor.value;
  if (!field) {
    return;
  }
  const clean = sanitizeRichText(field.innerHTML);
  markEmpty();
  if (clean === model.value) {
    return;
  }
  writing = true;
  model.value = clean;
  writing = false;
}

function rememberSelection(): void {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !editor.value?.contains(selection.anchorNode)) {
    return;
  }
  savedRange = selection.getRangeAt(0);
}

function restoreSelection(): void {
  const field = editor.value;
  const selection = window.getSelection();
  if (!field || !selection) {
    return;
  }
  field.focus();
  if (!savedRange) {
    return;
  }
  selection.removeAllRanges();
  selection.addRange(savedRange);
}

function run(command: string, value?: string): void {
  restoreSelection();
  document.execCommand(command, false, value);
  publish();
  refreshState();
}

function openLink(): void {
  rememberSelection();
  linkError.value = "";
  linkUrl.value = "https://";
  linkOpen.value = true;
}

function applyLink(): void {
  const href = safeHref(linkUrl.value);
  if (!href) {
    linkError.value = "Use an http, https, mailto or site link.";
    return;
  }
  restoreSelection();
  const selected = savedRange?.toString() ?? "";
  if (selected) {
    document.execCommand("createLink", false, href);
  } else {
    const label = href.replaceAll("<", "");
    document.execCommand("insertHTML", false, `<a href="${href.replaceAll('"', "%22")}">${label}</a>`);
  }
  linkOpen.value = false;
  publish();
}

function clearFormatting(): void {
  restoreSelection();
  document.execCommand("unlink", false);
  document.execCommand("removeFormat", false);
  document.execCommand("formatBlock", false, "P");
  publish();
  refreshState();
}

function refreshState(): void {
  const field = editor.value;
  const selection = window.getSelection();
  if (!field || !selection || !field.contains(selection.anchorNode)) {
    return;
  }
  const next: Record<string, boolean> = {};
  for (const name of ["bold", "italic", "underline", "strikeThrough", "insertUnorderedList", "insertOrderedList", "justifyLeft", "justifyCenter", "justifyRight"]) {
    try {
      next[name] = document.queryCommandState(name);
    } catch {
      next[name] = false;
    }
  }
  active.value = next;
}

function onPaste(event: ClipboardEvent): void {
  event.preventDefault();
  const html = event.clipboardData?.getData("text/html") ?? "";
  const text = event.clipboardData?.getData("text/plain") ?? "";
  const clean = html ? sanitizeRichText(html) : renderRichText(text);
  if (!clean) {
    return;
  }
  document.execCommand("insertHTML", false, clean);
  publish();
}

function onSelectionChange(): void {
  refreshState();
}

onMounted(() => {
  paint();
  document.addEventListener("selectionchange", onSelectionChange);
});

onBeforeUnmount(() => {
  document.removeEventListener("selectionchange", onSelectionChange);
});

watch(model, () => {
  if (writing) {
    return;
  }
  paint();
}, { flush: "sync" });
</script>

<template>
  <div class="group overflow-hidden rounded-xl border border-zinc-300 bg-white font-normal">
    <div class="hidden group-hover:block group-focus-within:block">
    <div
      class="flex flex-wrap items-center gap-1 border-b border-zinc-200 bg-zinc-50 p-1.5"
      role="toolbar"
      aria-label="Text formatting"
      @mousedown="rememberSelection"
    >
      <button
        v-for="tool in marks"
        :key="tool.id"
        class="h-8 min-w-8 rounded-md px-2 text-sm"
        :class="[tool.class, active[tool.id] ? 'bg-zinc-900 text-white' : 'hover:bg-white']"
        type="button"
        :title="tool.title"
        :aria-label="tool.title"
        :aria-pressed="active[tool.id] ? 'true' : 'false'"
        @mousedown.prevent
        @click="run(tool.command)"
      >
        {{ tool.label }}
      </button>
      <span class="mx-1 h-5 w-px bg-zinc-200" />
      <button
        v-for="tool in blocks"
        :key="tool.id"
        class="h-8 rounded-md px-2 text-sm hover:bg-white"
        type="button"
        :title="tool.title"
        :aria-label="tool.title"
        @mousedown.prevent
        @click="run('formatBlock', tool.value)"
      >
        {{ tool.label }}
      </button>
      <span class="mx-1 h-5 w-px bg-zinc-200" />
      <button
        v-for="tool in lists"
        :key="tool.id"
        class="h-8 min-w-8 rounded-md px-2 text-sm"
        :class="active[tool.id] ? 'bg-zinc-900 text-white' : 'hover:bg-white'"
        type="button"
        :title="tool.title"
        :aria-label="tool.title"
        :aria-pressed="active[tool.id] ? 'true' : 'false'"
        @mousedown.prevent
        @click="run(tool.id)"
      >
        {{ tool.label }}
      </button>
      <span class="mx-1 h-5 w-px bg-zinc-200" />
      <button
        v-for="tool in aligns"
        :key="tool.id"
        class="h-8 rounded-md px-2 text-xs"
        :class="active[tool.id] ? 'bg-zinc-900 text-white' : 'hover:bg-white'"
        type="button"
        :title="tool.title"
        :aria-label="tool.title"
        :aria-pressed="active[tool.id] ? 'true' : 'false'"
        @mousedown.prevent
        @click="run(tool.id)"
      >
        {{ tool.label }}
      </button>
      <span class="mx-1 h-5 w-px bg-zinc-200" />
      <button
        class="h-8 rounded-md px-2 text-xs hover:bg-white"
        type="button"
        title="Link"
        aria-label="Link"
        @mousedown.prevent
        @click="openLink"
      >
        Link
      </button>
      <button
        class="h-8 rounded-md px-2 text-xs hover:bg-white"
        type="button"
        title="Clear formatting"
        aria-label="Clear formatting"
        @mousedown.prevent
        @click="clearFormatting"
      >
        Clear
      </button>
      <button
        class="h-8 rounded-md px-2 text-xs hover:bg-white"
        type="button"
        title="Undo"
        aria-label="Undo"
        @mousedown.prevent
        @click="run('undo')"
      >
        Undo
      </button>
      <button
        class="h-8 rounded-md px-2 text-xs hover:bg-white"
        type="button"
        title="Redo"
        aria-label="Redo"
        @mousedown.prevent
        @click="run('redo')"
      >
        Redo
      </button>
    </div>
    <form
      v-if="linkOpen"
      class="flex flex-wrap items-center gap-2 border-b border-zinc-200 px-2 py-2"
      @submit.prevent="applyLink"
    >
      <input
        v-model="linkUrl"
        class="min-w-48 flex-1 rounded-lg border border-zinc-300 px-2 py-1.5 text-sm"
        type="text"
        aria-label="Link address"
        placeholder="https://"
      >
      <button
        class="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs text-white"
        type="submit"
      >
        Add link
      </button>
      <button
        class="rounded-lg px-2 py-1.5 text-xs"
        type="button"
        @click="linkOpen = false"
      >
        Cancel
      </button>
      <p
        v-if="linkError"
        class="w-full text-xs text-red-700"
      >
        {{ linkError }}
      </p>
    </form>
    </div>
    <div
      ref="editor"
      class="rich-text px-3 py-3 text-base leading-7 outline-none"
      :class="minClass"
      contenteditable="true"
      role="textbox"
      aria-multiline="true"
      :data-placeholder="placeholder"
      @input="publish"
      @keyup="refreshState"
      @mouseup="refreshState"
      @paste="onPaste"
    />
  </div>
</template>
