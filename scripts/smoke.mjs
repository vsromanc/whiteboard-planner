// Drives the MCP server like Claude would and drives the page with Playwright.
// Usage: node scripts/smoke.mjs <screenshot dir>
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

const out = process.argv[2] || ".";
const transport = new StdioClientTransport({
  command: "node",
  args: ["plugins/whiteboard/dist/server.mjs"],
  env: { ...process.env, WHITEBOARD_NO_OPEN: "1", WHITEBOARD_PORT: "3799" },
  stderr: "inherit",
});
const client = new Client({ name: "smoke", version: "0" });
await client.connect(transport);
const call = async (name, args = {}) => {
  const t0 = Date.now();
  const r = await client.callTool({ name, arguments: args });
  console.log(`${name} ${JSON.stringify(args)} -> ${r.content[0].text.split("\n")[0]} (${Date.now() - t0} ms)`);
  return r.content[0].text;
};
console.log((await client.listTools()).tools.map((t) => t.name).join(", "));

const opened = call("open_board", { title: "URL shortener" });
const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1400, height: 850 },
  ...(process.env.RECORD ? { recordVideo: { dir: `${out}/video`, size: { width: 1400, height: 850 } } } : {}),
});
// Fake speech recognition so push-to-talk can be tested headless.
await ctx.addInitScript(() => {
  window.SpeechRecognition = class {
    start() {
      this.stopped = false;
      setTimeout(() => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: "can we also show the hashing options" }], { isFinal: true })] }), 200);
    }
    stop() { this.stopped = true; setTimeout(() => this.onend?.(), 10); }
  };
});
const page = await ctx.newPage();
page.on("console", (m) => m.type() === "error" && console.log("PAGE:", m.text()));
await new Promise((r) => setTimeout(r, 300));
await page.goto("http://localhost:3799/");
await opened;
await call("say", { text: "Hi! Let's sketch the URL shortener. Who uses it first, people clicking links or people creating them?" });
const reply = call("listen", { timeout_seconds: 30 });
await page.fill("textarea", "mostly clicks, like 100x more reads than writes");
await page.keyboard.press("Enter");
console.log(await reply);
await call("add_component", { id: "client", label: "Browser", kind: "client" });
await page.screenshot({ path: `${out}/1.png` });
await call("add_component", { id: "api", label: "API service" });
const p = call("connect", { from: "client", to: "api", label: "GET /abc" });
await new Promise((r) => setTimeout(r, 250));
await page.screenshot({ path: `${out}/2-mid-arrow.png` });
await p;
await call("add_component", { id: "db", label: "URL table", kind: "database" });
await call("connect", { from: "api", to: "db", label: "reads" });
const c = call("add_component", { id: "cache", label: "Redis cache", kind: "cache", near: "api" });
await new Promise((r) => setTimeout(r, 900));
await page.screenshot({ path: `${out}/3-mid-trace.png` });
await c;
await call("connect", { from: "api", to: "cache", label: "hot keys", style: "dashed" });
await call("annotate", { target: "cache", text: "100:1 reads, so cache the hot links" });
await call("group", { label: "Backend", members: ["api", "cache", "db"] });
await call("highlight", { ids: ["cache"] });
await call("update", { id: "db", label: "URLs (Postgres)" });
await page.screenshot({ path: `${out}/4.png` });

// Push-to-talk: hold Space, release, and listen() gets the spoken words.
const heard = call("listen", { timeout_seconds: 30 });
await page.mouse.click(300, 700);
await page.keyboard.down("Space");
await new Promise((r) => setTimeout(r, 900));
await page.screenshot({ path: `${out}/5-talking.png` });
await page.keyboard.up("Space");
console.log(await heard);

// Literal \n in a label, bullet notes, decision diamond wired to options.
await call("add_component", { id: "codegen", label: "Short code\\ngeneration", kind: "decision", near: "api" });
await call("connect", { from: "api", to: "codegen" });
await call("add_component", { id: "hash", label: "Hash + truncate", kind: "generic" });
await call("connect", { from: "codegen", to: "hash", label: "dedupes, collides", style: "dashed" });
await call("annotate", { target: "codegen", text: "- A: hash the URL and truncate\n- B: counter ID in base62\n- C: random base62 plus a collision check" });
await page.screenshot({ path: `${out}/6.png` });

// Drag Claude's API box: its arrows must follow.
const before = await page.evaluate(() => window.__wbArrow?.());
console.log("arrow bindings:", await page.evaluate(() => {
  const api = window.__wbApi;
  const els = api.getSceneElements();
  return els.filter((e) => e.type === "arrow").map((e) => `${e.id}: ${e.startBinding?.elementId || "-"} -> ${e.endBinding?.elementId || "-"}`).join("\n");
}));
// User draws a box
await page.mouse.click(700, 760);
console.log(await call("read_board"));
console.log(await call("save_board", { path: `${out}/saved/board` }));
await ctx.close();
await browser.close();
await client.close();
