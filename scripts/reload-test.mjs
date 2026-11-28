// Checks that a rebuild takes effect without restarting the MCP server:
// touching core.mjs swaps the code in place (board kept, tool list change
// announced), and touching the page makes the open tab reload itself.
// Usage: node scripts/reload-test.mjs
import fs from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ToolListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failures++; };

const transport = new StdioClientTransport({
  command: "node",
  args: ["plugins/whiteboard/dist/server.mjs"],
  env: { ...process.env, WHITEBOARD_NO_OPEN: "1", WHITEBOARD_PORT: "3795" },
  stderr: "pipe",
});
let stderr = "";
transport.stderr?.on("data", (d) => { stderr += d; });
const client = new Client({ name: "reload-test", version: "0" });
let listChanged = 0;
client.setNotificationHandler(ToolListChangedNotificationSchema, () => { listChanged++; });
await client.connect(transport);
const call = async (name, args = {}) => (await client.callTool({ name, arguments: args })).content[0].text;

const opened = call("open_board", { title: "Reload test", fresh: true });
const browser = await chromium.launch();
const page = await browser.newPage();
await sleep(300);
await page.goto("http://localhost:3795/");
await opened;
await call("add_component", { id: "api", label: "API" });

// 1. New server code.
const core = "plugins/whiteboard/dist/core.mjs";
const now = new Date();
fs.utimesSync(core, now, now);
await sleep(2500);
check(stderr.includes("reloaded the board code"), "server code reloaded after a rebuild");
check(listChanged > 0, "Claude was told the tool list changed");
const tools = (await client.listTools()).tools.map((t) => t.name);
check(tools.includes("add_component") && tools.includes("draw"), `tools still there after reload (${tools.length})`);
check((await call("read_board")).includes("api"), "board kept across the reload");
await call("add_component", { id: "db", label: "DB", kind: "database" });
check((await call("read_board")).includes("db"), "drawing works with the new code");

// 2. New page.
let reloaded = false;
page.on("framenavigated", () => { reloaded = true; });
const html = "plugins/whiteboard/dist/web/index.html";
fs.utimesSync(html, new Date(), new Date());
await sleep(3500);
check(reloaded, "board tab reloaded itself after a page rebuild");
const shown = await page.evaluate(() => window.__wbApi?.getSceneElements().filter((e) => e.customData?.wb === "component").length);
check(shown === 2, `reloaded tab shows the board (${shown} boxes)`);

console.log("failures:", failures);
await browser.close();
await client.close();
process.exit(failures ? 1 : 0);
