import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";

const outDir = path.resolve("plugins/whiteboard/dist/web");

// Ship Excalidraw's hand-drawn fonts with the page so the board works offline.
// Xiaolai (CJK, 13 MB) is left out; Excalidraw falls back to its CDN for it.
function copyFonts(): Plugin {
  return {
    name: "copy-excalidraw-fonts",
    closeBundle() {
      const src = path.resolve("node_modules/@excalidraw/excalidraw/dist/prod/fonts");
      for (const family of fs.readdirSync(src)) {
        if (family === "Xiaolai") continue;
        fs.cpSync(path.join(src, family), path.join(outDir, "fonts", family), { recursive: true });
      }
    },
  };
}

export default defineConfig({
  root: "web",
  plugins: [react(), copyFonts()],
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: 5000 },
  server: { proxy: { "/ws": { target: "ws://localhost:3737", ws: true } } },
});
