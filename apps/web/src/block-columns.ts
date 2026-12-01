export function blockColumnClass(block: { type: string; columns?: number }): string {
  if (block.type === "text" || block.type === "pictures" || block.type === "assets") {
    if (block.columns === 2) {
      return "col-span-1 min-w-0 md:col-span-3";
    }
    if (block.columns === 3) {
      return "col-span-1 min-w-0 md:col-span-2";
    }
  }
  return "col-span-1 min-w-0 md:col-span-6";
}
