export class ApiError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  const response = await fetch(path, { ...init, headers, credentials: "include" });
  if (response.status === 204) {
    return undefined as T;
  }

  const body = (await response.json().catch(() => ({}))) as { message?: string };
  if (!response.ok) {
    throw new ApiError(body.message ?? "The request could not be completed.");
  }
  return body as T;
}

export async function uploadFile<T>(path: string, file: File): Promise<T> {
  const body = new FormData();
  body.set("file", file);
  const response = await fetch(path, { method: "POST", body, credentials: "include" });
  const payload = (await response.json().catch(() => ({}))) as { message?: string };
  if (!response.ok) {
    throw new ApiError(payload.message ?? "The file could not be uploaded.");
  }
  return payload as T;
}
