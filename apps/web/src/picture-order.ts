export type PictureRect = {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
};

export type PictureSlot = {
  id: string;
  position: "before" | "after";
};

export function pictureDropSlot(cards: PictureRect[], x: number, y: number): PictureSlot | null {
  const hit = cards.find((card) => (
    x >= card.left
    && x <= card.left + card.width
    && y >= card.top
    && y <= card.top + card.height
  ));
  if (hit) {
    return { id: hit.id, position: x < hit.left + hit.width / 2 ? "before" : "after" };
  }
  for (const card of cards) {
    const sameRow = y >= card.top && y <= card.top + card.height;
    const beforeRow = y < card.top + card.height / 2 && !sameRow;
    const beforeInRow = sameRow && x < card.left + card.width / 2;
    if (beforeRow || beforeInRow) {
      return { id: card.id, position: "before" };
    }
  }
  const last = cards[cards.length - 1];
  return last ? { id: last.id, position: "after" } : null;
}

export function placePicture<T extends { id: string; blockId?: string }>(
  images: readonly T[],
  image: T,
  blockId: string,
  targetId: string,
  position: "before" | "after",
): T[] {
  const next = images.filter((item) => item.id !== image.id);
  const moved = { ...image, blockId };
  if (!targetId) {
    next.push(moved);
    return next;
  }
  let to = next.findIndex((item) => item.id === targetId);
  if (to < 0) {
    next.push(moved);
    return next;
  }
  if (position === "after") {
    to += 1;
  }
  next.splice(to, 0, moved);
  return next;
}
