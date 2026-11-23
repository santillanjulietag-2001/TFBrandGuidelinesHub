export type WorkspaceMember = {
  id: string;
  email: string;
  name: string;
  role: string;
  team: string;
};

const BRAND_ORDER = [
  "Julieta Santillan",
  "Carolina Rodriguez",
  "Laia Lleopart",
  "Milagros Tamayo",
  "Rossella Bosnia",
  "Lena Fixl",
  "Antonio D Jiménez",
  "Anna Birkstedt",
  "Michela Santoro",
];

const COLORS = ["#00665A", "#05C15C", "#332D80", "#F17401", "#80293F", "#0096FF", "#963E02", "#56D0FF"];

export function memberInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? "" : "";
  return (first + last).toUpperCase() || "?";
}

export function memberColor(name: string): string {
  let hash = 0;
  for (const char of name) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return COLORS[hash % COLORS.length] ?? COLORS[0];
}

export function memberFirstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  if (!first || first.toLowerCase() === "admin") {
    return "Julieta";
  }
  return first;
}

export function sortMembers(members: WorkspaceMember[], currentUserId: string): WorkspaceMember[] {
  return [...members].sort((left, right) => {
    if (left.id === currentUserId) {
      return -1;
    }
    if (right.id === currentUserId) {
      return 1;
    }
    const leftIndex = BRAND_ORDER.indexOf(left.name);
    const rightIndex = BRAND_ORDER.indexOf(right.name);
    if (leftIndex === -1 && rightIndex === -1) {
      return left.name.localeCompare(right.name);
    }
    if (leftIndex === -1) {
      return 1;
    }
    if (rightIndex === -1) {
      return -1;
    }
    return leftIndex - rightIndex;
  });
}

export function assetByMember(
  asset: { creator?: string; createdBy?: string },
  member: { id: string; name: string },
): boolean {
  const creator = (asset.creator ?? "").trim();
  if (!creator) {
    return asset.createdBy === member.id;
  }
  return creator === member.id || creator.toLowerCase() === member.name.toLowerCase();
}

export function creatorName(
  asset: { creator?: string; createdBy?: string },
  members: WorkspaceMember[],
): string {
  const creator = (asset.creator ?? "").trim();
  if (!creator) {
    return members.find((member) => member.id === asset.createdBy)?.name ?? "";
  }
  return members.find((member) => member.id === creator)?.name ?? creator;
}
