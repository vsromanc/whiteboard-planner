// Rebuild on every save: the board server code (picked up live by the
// running MCP server, no Claude restart) and the board page (the open tab
// reloads itself). Usage: npm run dev
import { spawn } from "node:child_process";
import * as esbuild from "esbuild";

const banner = { js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" };
const common = { bundle: true, platform: "node", format: "esm", target: "node18", banner, logLevel: "info" };

const core = await esbuild.context({ ...common, entryPoints: ["src/server/index.js"], outfile: "plugins/whiteboard/dist/core.mjs" });
const shim = await esbuild.context({ ...common, entryPoints: ["src/server/shim.js"], outfile: "plugins/whiteboard/dist/server.mjs" });
await core.watch();
await shim.watch();
console.log("Watching src/server (core.mjs reloads live; a change to shim.js needs /reload-plugins).");

const web = spawn("npx", ["vite", "build", "--watch"], { stdio: "inherit" });
const stop = async () => { web.kill(); await core.dispose(); await shim.dispose(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
