import { createRouter, createWebHistory } from "vue-router";
import { useSessionStore } from "../stores/session";
import AdminLayout from "../views/admin/AdminLayout.vue";
import AssistantView from "../views/admin/AssistantView.vue";
import FillerView from "../views/admin/FillerView.vue";
import AssetFormView from "../views/admin/AssetFormView.vue";
import AssetsView from "../views/admin/AssetsView.vue";
import PaletteView from "../views/admin/PaletteView.vue";
import CategoriesView from "../views/admin/CategoriesView.vue";
import DashboardView from "../views/admin/DashboardView.vue";
import DeletedAssetsView from "../views/admin/DeletedAssetsView.vue";
import HomeSettingsView from "../views/admin/HomeSettingsView.vue";
import InboxView from "../views/admin/InboxView.vue";
import LoginView from "../views/admin/LoginView.vue";
import ProfileView from "../views/admin/ProfileView.vue";
import HomeView from "../views/HomeView.vue";
import AccessRequestsView from "../views/admin/AccessRequestsView.vue";
import AccessRequestView from "../views/library/AccessRequestView.vue";
import LibraryLayout from "../views/library/LibraryLayout.vue";
import LibraryView from "../views/library/LibraryView.vue";
import ShareLayout from "../views/library/ShareLayout.vue";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", name: "home", component: HomeView },
    {
      path: "/library",
      component: LibraryLayout,
      children: [
        { path: "", name: "public-library", component: LibraryView },
        { path: "simplified", redirect: { name: "public-library" } },
        { path: "assets", name: "public-assets", component: LibraryView },
        { path: ":folderId", name: "public-folder", component: LibraryView },
      ],
    },
    {
      path: "/share/:token",
      component: ShareLayout,
      children: [
        { path: "", name: "share-simplified", component: LibraryView },
        { path: "request", name: "share-access", component: AccessRequestView },
      ],
    },
    { path: "/admin/login", name: "login", component: LoginView },
    {
      path: "/admin",
      component: AdminLayout,
      meta: { requiresAuth: true },
      children: [
        { path: "", name: "library", component: AssetsView },
        { path: "simplified", name: "simplified", component: AssetsView },
        { path: "favorites", redirect: { name: "simplified" } },
        { path: "drafts", name: "drafts", component: AssetsView },
        { path: "deleted", name: "deleted-assets", component: DeletedAssetsView },
        { path: "access", name: "access", component: AccessRequestsView },
        { path: "inbox", name: "inbox", component: InboxView },
        { path: "assistant", name: "assistant", component: AssistantView },
        { path: "filler", name: "filler", component: FillerView },
        { path: "dashboard", name: "dashboard", component: DashboardView },
        { path: "home", name: "home-settings", component: HomeSettingsView },
        { path: "profile", name: "profile", component: ProfileView },
        { path: "profile/:id", name: "member", component: ProfileView },
        { path: "categories", name: "categories", component: CategoriesView },
        { path: "assets", redirect: { name: "library" } },
        { path: "assets/new", name: "asset-new", component: AssetFormView },
        { path: "palettes/:id", name: "palette", component: PaletteView },
        { path: "assets/:id", name: "asset-edit", component: AssetFormView },
      ],
    },
  ],
});

router.beforeEach(async (to) => {
  if (!to.meta.requiresAuth) {
    return true;
  }
  const session = useSessionStore();
  if (session.status === "unknown") {
    await session.load();
  }
  if (!session.user) {
    return { name: "login" };
  }
  return true;
});
