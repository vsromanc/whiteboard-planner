// Exercises the freeform drawing tools: lists under boxes, icons, stickies,
// shapes, lines, freehand, images, frames, marks, styles, moves and raw
// elements. Screenshots each stage.
// Usage: node scripts/draw-demo.mjs <screenshot dir>
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

const out = process.argv[2] || ".";
const transport = new StdioClientTransport({
  command: "node",
  args: ["plugins/skiss/dist/server.mjs"],
  env: { ...process.env, SKISS_NO_OPEN: "1", SKISS_LOCAL: "1", SKISS_PORT: "3797" },
  stderr: "inherit",
});
const client = new Client({ name: "draw-demo", version: "0" });
await client.connect(transport);
let failures = 0;
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const t = r.content[0].text;
  if (r.isError) { failures++; console.log("ERROR", name, JSON.stringify(args).slice(0, 120), "->", t); }
  return t;
};
const opened = call("open", { title: "Draw anything", fresh: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 850 } });
page.on("console", (m) => m.type() === "error" && console.log("PAGE:", m.text()));
page.on("pageerror", (e) => console.log("PAGEERROR:", e.message));
await new Promise((r) => setTimeout(r, 300));
await page.goto("http://localhost:3797/");
await opened;
await page.evaluate(() => localStorage.setItem("wb-speed", "2"));
let shot = 0;
const snap = async (name) => {
  const bad = await page.evaluate(() => window.__wbApi.getSceneElements()
    .filter((e) => ![e.x, e.y, e.width, e.height].every(Number.isFinite)).map((e) => `${e.id} ${e.type} ${e.x},${e.y} ${e.width}x${e.height}`));
  if (bad.length) { failures++; console.log("BAD GEOMETRY at", name, bad); }
  return snapRaw(name);
};
const snapRaw = async (name) => page.screenshot({ path: `${out}/${String(++shot).padStart(2, "0")}-${name}.png` });

// The case from the real session: a list of events under the content script box.
await call("draw", { id: "cs", label: "Content script", icon: "browser" });
await call("draw", { type: "list", id: "events", title: "Captures:", items: ["upload", "copy", "paste"], place: { relative_to: "cs", side: "below" } });
await snap("list-under-box");
await call("draw", { id: "bg", label: "Background\nservice worker", importance: "core" });
await call("connect", { from: "cs", to: "bg", label: "runtime message" });
await call("draw", { type: "text", id: "heading", text: "Upload monitor", place: { relative_to: "bg", side: "above" }, look: { font: "heading", font_size: "xl", text_color: "blue" } });
await call("draw", { type: "icon", id: "user", icon: "user", text: "Employee", place: { relative_to: "cs", side: "left" } });
await call("connect", { from: "user", to: "cs", label: "pastes" });
await call("draw", { type: "sticky", id: "q1", text: "Do we block or just report?", place: { relative_to: "bg", side: "right" } });
await snap("icon-heading-sticky");
await call("draw", { type: "group", id: "browser", label: "Browser", members: ["cs", "bg", "user"], look: { stroke_color: "purple", stroke_style: "dotted" } });
await call("draw", { type: "ellipse", id: "server", text: "Event server", look: { color: "green", fill: "cross-hatch" } });
await call("connect", { from: "bg", to: "server", label: "HTTPS", look: { start_arrowhead: "dot", end_arrowhead: "triangle", color: "red" } });
await call("draw", { type: "freedraw", id: "squiggle", points: [[0, 0], [20, -15], [40, 0], [60, 15], [80, 0], [100, -15]], place: { relative_to: "server", side: "below" } });
await call("draw", { type: "line", id: "divider", points: [[0, 0], [300, 0]], place: { relative_to: "events", side: "below", gap: 30 }, look: { stroke_style: "dashed" } });
await call("draw", { type: "image", id: "logo", src: "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><rect width="100" height="60" rx="10" fill="#ffd43b"/><text x="50" y="38" font-size="22" text-anchor="middle">LOGO</text></svg>'), width: 120, place: { relative_to: "server", side: "right" } });
await snap("group-shapes-lines-image");
await call("edit", { id: "q1", mark: "circle" });
await call("edit", { id: "events", mark: "check" });
await call("edit", { id: "squiggle", mark: "strike" });
await call("edit", { id: "cs", look: { color: "orange", fill: "solid", sloppiness: "architect", edges: "sharp" } });
await call("edit", { id: "q1", place: { relative_to: "server", side: "above" } });
await call("draw", { type: "raw", id: "lane", relative_to: "server", elements: [
  { type: "rectangle", x: 0, y: 140, width: 160, height: 50, strokeColor: "#0c8599", backgroundColor: "#99e9f2", fillStyle: "solid", label: { text: "raw box" } },
  { type: "arrow", x: 80, y: 120, points: [[0, 0], [0, 18]] },
] });
await call("edit", { id: "browser", layer: "back" });
await call("edit", { id: "events", items: ["upload", "copy", "cut", "paste"] });
await snap("marks-style-move-raw");
await call("remove", { id: "squiggle" });
await call("focus", { ids: ["events"], highlight: true, pan: false });
await snap("erase-highlight");
console.log(await call("read"));
console.log("failures:", failures);
await browser.close();
await client.close();
