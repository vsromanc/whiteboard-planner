import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";

const outDir = path.resolve("plugins/skiss/dist/web");

// Ship Excalidraw's hand-drawn fonts with the page so the board works offline.
// Xiaolai (CJK, 13 MB) is skipped by default so the committed plugin bundle stays
// lightweight (Excalidraw falls back to esm.sh for CJK); set
// SKISS_INCLUDE_CJK_FONTS=1 (e.g. in Dockerfile) to self-host all fonts.
function copyAssets(): Plugin {
  return {
    name: "copy-skiss-assets",
    closeBundle() {
      const includeCjk = process.env.SKISS_INCLUDE_CJK_FONTS === "1";
      const src = path.resolve("node_modules/@excalidraw/excalidraw/dist/prod/fonts");
      for (const family of fs.readdirSync(src)) {
        if (family === "Xiaolai" && !includeCjk) continue;
        fs.cpSync(path.join(src, family), path.join(outDir, "fonts", family), { recursive: true });
      }
      const notices = path.resolve("THIRD_PARTY_LICENSES.txt");
      if (fs.existsSync(notices)) {
        fs.copyFileSync(notices, path.join(outDir, "THIRD_PARTY_LICENSES.txt"));
        fs.copyFileSync(notices, path.resolve("plugins/skiss/THIRD_PARTY_LICENSES.txt"));
      }
      for (const f of ["LICENSE", "NOTICE"]) {
        const srcFile = path.resolve(f);
        if (fs.existsSync(srcFile)) {
          fs.copyFileSync(srcFile, path.resolve("plugins/skiss", f));
        }
      }
    },
  };
}

export default defineConfig({
  root: "web",
  plugins: [react(), copyAssets()],
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: 5000 },
  server: { proxy: { "/ws": { target: "ws://localhost:3737", ws: true } } },
});
