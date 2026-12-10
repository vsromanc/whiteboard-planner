// Link this checkout's whiteboard plugin into Antigravity's global plugins folder
// (~/.gemini/config/plugins/whiteboard) so Antigravity runs directly from plugins/whiteboard.
// Usage: npm run link-antigravity [-- --force]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const force = process.argv.includes("--force");
const repoPlugin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "plugins", "whiteboard");
const pluginsDir = path.join(os.homedir(), ".gemini", "config", "plugins");
const target = path.join(pluginsDir, "whiteboard");

fs.mkdirSync(pluginsDir, { recursive: true });

let stat = null;
try { stat = fs.lstatSync(target); } catch { /* missing */ }

if (stat) {
  if (stat.isSymbolicLink()) {
    let resolved = null;
    try { resolved = fs.realpathSync(target); } catch { /* broken link */ }
    if (resolved === fs.realpathSync(repoPlugin)) {
      console.log(`Already linked: ${target} -> ${repoPlugin}`);
      process.exit(0);
    }
    fs.rmSync(target, { recursive: true, force: true });
  } else if (!force) {
    console.error(`Refusing to overwrite existing non-symlink at ${target}. Re-run with --force to replace it.`);
    process.exit(1);
  } else {
    fs.rmSync(target, { recursive: true, force: true });
  }
}

fs.symlinkSync(repoPlugin, target, "dir");
console.log(`Linked ${target} -> ${repoPlugin}`);
