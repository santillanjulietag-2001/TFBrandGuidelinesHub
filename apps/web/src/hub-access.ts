import { api } from "./api";
import { useSessionStore } from "./stores/session";

/** While this is on, a simplified link keeps asking for access so that flow can be tested. Turn it off to let an approved visitor open the Brand Hub. */
export const keepRequestFormForTesting = true;

export function extendedHubPath(token: string, open: boolean): string {
  return open ? "/library" : "/share/" + token + "/request";
}

export async function canOpenBrandHub(): Promise<boolean> {
  if (keepRequestFormForTesting) {
    return false;
  }
  const session = useSessionStore();
  if (session.status === "unknown") {
    await session.load();
  }
  if (session.user) {
    return true;
  }
  try {
    const current = await api<{ status: string }>("/api/access");
    return current.status === "approved";
  } catch {
    return false;
  }
}
