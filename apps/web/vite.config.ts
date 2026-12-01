import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const dataDirectory = path.join(repoRoot, "data").replaceAll("\\", "/");

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    // Quick Cloudflare tunnels present a *.trycloudflare.com host.
    allowedHosts: [".trycloudflare.com"],
    fs: {
      strict: true,
      // Vite allows files inside the repository during development.
      // The database and uploads must stay blocked, including /@fs requests.
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        dataDirectory,
        `${dataDirectory}/**`,
      ],
    },
    proxy: {
      "/api": "http://127.0.0.1:3001",
    },
  },
});
