export const adminSidebarMin = 256;
export const adminSidebarMax = 640;
const contentReserve = 280;

export function adminSidebarLimit(viewportWidth: number): number {
  const room = Math.floor(viewportWidth) - contentReserve;
  return Math.max(adminSidebarMin, Math.min(adminSidebarMax, room));
}

export function clampAdminSidebarWidth(value: number, viewportWidth: number): number {
  const limit = adminSidebarLimit(viewportWidth);
  if (!Number.isFinite(value)) {
    return adminSidebarMin;
  }
  return Math.round(Math.min(limit, Math.max(adminSidebarMin, value)));
}

export function storedAdminSidebarWidth(raw: string | null): number {
  const value = raw === null ? Number.NaN : Number(raw);
  if (!Number.isFinite(value)) {
    return adminSidebarMin;
  }
  return Math.round(Math.min(adminSidebarMax, Math.max(adminSidebarMin, value)));
}
