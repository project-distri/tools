import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { injectSwPrecacheManifest } from "./vite-plugins/swPrecache.mjs";

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), injectSwPrecacheManifest()],
  optimizeDeps: {
    include: ["fflate"],
  },
  worker: {
    format: "es",
  },
});
