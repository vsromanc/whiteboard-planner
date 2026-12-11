// Draws a hub-shaped design step by step and screenshots the board, to check
// the layout: core box in the middle, parallel arrows apart, notes beside
// their box, drawing centred in view.
// Usage: node scripts/layout-demo.mjs <screenshot dir>
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

const out = process.argv[2] || ".";
const transport = new StdioClientTransport({
  command: "node",
  args: ["plugins/skiss/dist/server.mjs"],
  env: { ...process.env, SKISS_NO_OPEN: "1", SKISS_LOCAL: "1", SKISS_PORT: "3798" },
  stderr: "inherit",
});
const client = new Client({ name: "layout-demo", version: "0" });
await client.connect(transport);
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  if (r.isError) console.log("ERROR", name, r.content[0].text);
  return r.content[0].text;
};
const opened = call("open", { title: "Upload & paste monitoring extension", fresh: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 850 } });
page.on("console", (m) => m.type() === "error" && console.log("PAGE:", m.text()));
await new Promise((r) => setTimeout(r, 300));
await page.goto("http://localhost:3798/");
await opened;
await page.evaluate(() => localStorage.setItem("wb-speed", "2"));
let shot = 0;
const snap = async (name) => page.screenshot({ path: `${out}/${String(++shot).padStart(2, "0")}-${name}.png` });

await call("draw", { id: "bg", label: "Background\nservice worker", importance: "core" });
await call("draw", { id: "cs-top", label: "Content script\n(top frame)" });
await call("connect", { from: "cs-top", to: "bg", label: "event + page data" });
await snap("two");
await call("draw", { id: "cs-iframe", label: "Content script\n(iframe)" });
await call("connect", { from: "cs-iframe", to: "bg", label: "runtime message" });
await call("connect", { from: "bg", to: "cs-top", label: "getPageData(frameId 0)" });
await snap("bidirectional");
await call("draw", { id: "server", label: "Event server", kind: "external" });
await call("connect", { from: "bg", to: "server", label: "HTTPS POST" });
await call("draw", { id: "store", label: "chrome.storage", kind: "storage", importance: "detail" });
await call("connect", { from: "bg", to: "store", label: "queue offline" });
await call("draw", { id: "popup", label: "Popup", kind: "client", importance: "detail" });
await call("connect", { from: "bg", to: "popup", label: "status" });
await snap("hub");
await call("draw", { type: "note", target: "cs-iframe", text: "sends only event + frame URL" });
await call("draw", { type: "note", target: "bg", text: "- merge top-frame data\n- retry with backoff" });
await call("draw", { type: "note", target: "server", text: "what counts as page data?" });
await snap("notes");
await call("draw", { type: "group", label: "Every frame", members: ["cs-top", "cs-iframe"] });
await snap("group");
const layout = await page.evaluate(() => {
  const els = window.__wbApi.getSceneElements();
  return els.filter((e) => e.type === "arrow" && e.customData?.wb === "edge").map((e) => `${e.id}: ${e.points.length} pts, start ${e.startBinding?.elementId}`);
});
console.log(layout.join("\n"));
// Finish: the page should switch to a short "done" screen.
await call("finish", { plan: "# Demo\n\n## Goal\nCheck the layout." });
await new Promise((r) => setTimeout(r, 400));
await snap("done");
await browser.close();
await client.close();
