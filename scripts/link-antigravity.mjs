// Link this checkout's skiss plugin into Antigravity's global plugins folder
// (~/.gemini/config/plugins/skiss) so Antigravity runs directly from plugins/skiss.
// Usage: npm run link-antigravity [-- --force]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const force = process.argv.includes("--force");
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoPlugin = path.join(repoRoot, "plugins", "skiss");
const pluginsDir = path.join(os.homedir(), ".gemini", "config", "plugins");
const target = path.join(pluginsDir, "skiss");
const legacyTarget = path.join(pluginsDir, "whiteboard");

fs.mkdirSync(pluginsDir, { recursive: true });

try {
  const legacyStat = fs.lstatSync(legacyTarget);
  if (legacyStat.isSymbolicLink()) {
    const legacyDest = fs.readlinkSync(legacyTarget);
    if (legacyDest.startsWith(repoRoot) || legacyDest.includes(`${path.sep}plugins${path.sep}whiteboard`)) {
      fs.rmSync(legacyTarget, { recursive: true, force: true });
      console.log(`Removed stale legacy plugin link: ${legacyTarget}`);
    }
  }
} catch { /* no legacy link */ }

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
