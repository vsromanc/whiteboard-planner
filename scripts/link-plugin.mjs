// Point the installed whiteboard plugin at this checkout instead of a copy.
//
// Claude Code runs plugins from a per-version copy under
// ~/.claude/plugins/cache. This replaces that copy with a link to
// plugins/whiteboard here, so every build is what Claude runs: server code
// reloads live, the page reloads itself, and only the slash command text
// needs /reload-plugins. Run it again after `claude plugin update`.
// Usage: npm run link-plugin
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoPlugin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "plugins", "whiteboard");
const pluginsDir = path.join(os.homedir(), ".claude", "plugins");
const cacheRoot = path.join(pluginsDir, "cache");
const installed = JSON.parse(fs.readFileSync(path.join(pluginsDir, "installed_plugins.json"), "utf8"));

const entries = Object.entries(installed.plugins || installed)
  .filter(([key]) => key.startsWith("whiteboard@"))
  .flatMap(([, list]) => (Array.isArray(list) ? list : [list]));
if (!entries.length) {
  console.error("The whiteboard plugin isn't installed. Install it first: claude plugin install whiteboard@whiteboard-planner");
  process.exit(1);
}

for (const { installPath } of entries) {
  const target = path.resolve(installPath);
  // Only ever touch Claude's own cached copy of this plugin.
  if (!target.startsWith(cacheRoot + path.sep) || !target.includes(`${path.sep}whiteboard${path.sep}`)) {
    console.error(`Skipping ${target}: not a plugin cache folder.`);
    continue;
  }
  let stat = null;
  try { stat = fs.lstatSync(target); } catch { /* missing */ }
  if (stat?.isSymbolicLink() && fs.realpathSync(target) === fs.realpathSync(repoPlugin)) {
    console.log(`Already linked: ${target} -> ${repoPlugin}`);
    continue;
  }
  if (stat) fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.symlinkSync(repoPlugin, target, "dir");
  console.log(`Linked ${target} -> ${repoPlugin}`);
}
