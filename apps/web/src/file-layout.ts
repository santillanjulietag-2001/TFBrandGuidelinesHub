import { ref, watch } from "vue";

export type FileLayout = "grid" | "list";

const storageKey = "tfhub-file-layout";

function readLayout(): FileLayout {
  try {
    return localStorage.getItem(storageKey) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}

const layout = ref<FileLayout>(readLayout());

watch(layout, (value) => {
  try {
    localStorage.setItem(storageKey, value);
  } catch {
    // The choice still applies for this visit when storage is blocked.
  }
});

export function useFileLayout() {
  return layout;
}
