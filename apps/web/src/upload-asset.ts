import { api, uploadFile } from "./api";

export type UploadedAsset = {
  id: string;
  name: string;
  status: string;
  featured: boolean;
  categoryId: string | null;
  createdAt: string;
  tags: string[];
  colors: { label: string; value: string }[];
  fonts: { id: string; style: string; file: { originalName: string; contentType: string; sizeBytes: number } | null }[];
  file: { originalName: string; contentType: string; sizeBytes: number } | null;
  palette?: { role: "group"; memberIds: string[] } | { role: "member"; groupId: string } | null;
  link?: string | null;
  combination?: { categoryId: string; id: string; label: string; note: string; colorIds: string[] } | null;
};

export function assetNameFromFile(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? filename;
  const dot = base.lastIndexOf(".");
  const stem = (dot > 0 ? base.slice(0, dot) : base).replace(/\s+/g, " ").trim();
  return (stem || "Asset").slice(0, 180);
}

export async function createAssetFromFile(
  file: File,
  options: { categoryId: string | null; status: "draft" | "published" },
): Promise<UploadedAsset> {
  const created = await api<UploadedAsset>("/api/admin/assets", {
    method: "POST",
    body: JSON.stringify({
      name: assetNameFromFile(file.name),
      categoryId: options.categoryId,
      status: options.status,
    }),
  });
  try {
    return await uploadFile<UploadedAsset>("/api/admin/assets/" + created.id + "/file", file);
  } catch (error) {
    await api("/api/admin/assets/" + created.id, { method: "DELETE" }).catch(() => undefined);
    throw error;
  }
}
