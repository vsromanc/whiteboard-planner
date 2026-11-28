// Regression case from a real session: rebuild a saved board's model, lay it
// out with the current code and screenshot it, with and without the chat.
// Usage: node scripts/fixture-render.mjs [fixture.json] [out dir]
import fs from "node:fs";
import { createRequire } from "node:module";
import { Board } from "../src/server/board.js";
import { Hub } from "../src/server/hub.js";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

const [file = "scripts/fixtures/browser-extension.json", out = "."] = process.argv.slice(2);
const snap = JSON.parse(fs.readFileSync(file, "utf8"));
const L = snap.layout;
const b = new Board();
const strip = ({ x, y, w, h, content, highlight, core, fontSize, strokeWidth, style, points, labelBox, elbow, ...rest }) => rest;
for (const c of L.components) {
  const r = strip(c);
  if (r.icon) r.label = r.label.split("\n").slice(1).join("\n");
  b.components.set(r.id, r);
}
for (const it of L.items || []) b.items.set(it.id, strip(it));
for (const e of L.edges) b.edges.set(e.id, strip(e));
for (const g of L.groups) b.groups.set(g.id, strip(g));
for (const n of L.notes) b.notes.set(n.id, strip(n));
for (const m of L.marks || []) b.marks.set(m.id, strip(m));
b.direction = L.direction || "LR";
b.root = L.root || null;
for (const f of L.files || []) b.files.set(f.id, f);

process.env.WHITEBOARD_PORT = process.env.WHITEBOARD_PORT || "3789";
const hub = new Hub({
  webRoot: new URL("../plugins/whiteboard/dist/web", import.meta.url).pathname,
  log: () => {},
  getSnapshot: () => ({ layout: b.layout(), userElements: [], transcript: [], listening: false, title: snap.title }),
  onMessage: () => {},
});
await hub.start();
const browser = await chromium.launch();
for (const chat of ["1", "0"]) {
  const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } });
  await page.addInitScript((c) => localStorage.setItem("wb-chat", c), chat);
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  await page.goto(hub.url);
  await new Promise((r) => setTimeout(r, 6000));
  // Text must not be clipped: every label as wide as the font draws it.
  const clipped = await page.evaluate(() => {
    const ctx = document.createElement("canvas").getContext("2d");
    return window.__wbApi.getSceneElements().filter((e) => e.type === "text").filter((t) => {
      ctx.font = `${t.fontSize}px Excalifont`;
      const widest = Math.max(...t.text.split("\n").map((l) => ctx.measureText(l).width));
      return t.fontFamily === 5 && widest > t.width + 2;
    }).map((t) => t.text.split("\n")[0]);
  });
  console.log(`chat ${chat === "1" ? "shown" : "hidden"}: zoom ${await page.evaluate(() => window.__wbApi.getAppState().zoom.value.toFixed(2))}, clipped texts: ${clipped.length ? clipped.join(" | ") : "none"}`);
  await page.screenshot({ path: `${out}/fixture-chat-${chat === "1" ? "shown" : "hidden"}.png` });
  await page.close();
}
await browser.close();
process.exit(0);
