import { defineConfig } from "vite";

// Relative base so the build works from any sub-path (GitHub Pages) or a domain root (Netlify).
export default defineConfig({
  base: "./",
  build: { target: "es2022", assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
});
