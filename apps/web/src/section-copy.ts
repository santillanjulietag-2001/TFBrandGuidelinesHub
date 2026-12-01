type CopyBlock = { id: string; type?: string; body?: string; columns?: 1 | 2 | 3 };
type CopyImage = { blockId?: string };
type CopyFile = { blockId?: string; assetId?: string };
type CopyCombination = { id: string };

export type SectionCopy = {
  id: string;
  title?: string;
  parentId?: string;
  blocks?: CopyBlock[];
  images?: CopyImage[];
  files?: CopyFile[];
  combinations?: CopyCombination[];
};

export function renameSectionTitle<T extends SectionCopy>(section: T, title: string): T {
  const nextTitle = title.trim().slice(0, 120);
  let renamed = false;
  const blocks = section.blocks?.map((block) => {
    if (renamed || block.type !== "title") {
      return block;
    }
    renamed = true;
    return { ...block, body: nextTitle };
  });
  return {
    ...section,
    title: nextTitle,
    ...(blocks ? { blocks } : {}),
  };
}

export function duplicateSectionContent<T extends SectionCopy>(
  section: T,
  newId: () => string = () => crypto.randomUUID(),
): T {
  const copy = JSON.parse(JSON.stringify(section)) as T;
  copy.id = newId();
  const base = (copy.title ?? "").trim();
  copy.title = (base ? base + " copy" : "Copy").slice(0, 120);
  const firstTitle = (copy.blocks ?? []).find((block) => block.type === "title");
  if (firstTitle) {
    const own = (firstTitle.body ?? "").trim();
    if (!own || own === base) {
      firstTitle.body = copy.title ?? "";
    }
  }
  const blocks = copy.blocks ?? [];
  const previousBlockIds = blocks.map((block) => block.id);
  copy.blocks = blocks.map((block) => ({ ...block, id: newId() }));
  const nextBlockIds = new Map(previousBlockIds.map((id, index) => [id, copy.blocks?.[index]?.id ?? ""]));
  copy.images = (copy.images ?? []).map((image) => {
    const mapped = image.blockId ? nextBlockIds.get(image.blockId) : "";
    return mapped ? { ...image, blockId: mapped } : image;
  });
  copy.files = (copy.files ?? []).map((file) => {
    const mapped = file.blockId ? nextBlockIds.get(file.blockId) : "";
    if (!mapped) {
      const next = { ...file };
      delete next.blockId;
      return next;
    }
    return { ...file, blockId: mapped };
  });
  const assetBlockIds = (copy.blocks ?? []).filter((block) => block.type === "assets").map((block) => block.id);
  const firstAsset = assetBlockIds[0];
  if (firstAsset) {
    const known = new Set(assetBlockIds);
    copy.files = (copy.files ?? []).map((file) => (
      file.blockId && known.has(file.blockId) ? file : { ...file, blockId: firstAsset }
    ));
  }
  copy.combinations = (copy.combinations ?? []).map((combo) => ({ ...combo, id: newId() }));
  return copy;
}
