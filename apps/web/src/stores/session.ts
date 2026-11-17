import { defineStore } from "pinia";
import { ref } from "vue";
import { api } from "../api";

export type AdminUser = { id: string; email: string; name: string; role: string; team: string };

export const useSessionStore = defineStore("session", () => {
  const user = ref<AdminUser | null>(null);
  const status = ref<"unknown" | "ready">("unknown");

  async function load(): Promise<void> {
    try {
      user.value = await api<AdminUser>("/api/admin/session");
    } catch {
      user.value = null;
    } finally {
      status.value = "ready";
    }
  }

  async function login(email: string, password: string): Promise<void> {
    user.value = await api<AdminUser>("/api/admin/session", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    status.value = "ready";
  }

  async function register(name: string, email: string, password: string): Promise<void> {
    user.value = await api<AdminUser>("/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    status.value = "ready";
  }

  async function logout(): Promise<void> {
    await api("/api/admin/session", { method: "DELETE" });
    user.value = null;
  }

  return { user, status, load, login, register, logout };
});
