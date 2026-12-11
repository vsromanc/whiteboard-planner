// Regression case from a real session: rebuild a saved board's model, lay it
// out with the current code and screenshot it with the transparent chat overlay.
// Usage: node scripts/fixture-render.mjs [fixture.json] [out dir]
import fs from "node:fs";
import { createRequire } from "node:module";
import { Board, Hub } from "../plugins/skiss/dist/core.mjs";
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

process.env.SKISS_LOCAL = "1";
process.env.SKISS_PORT = process.env.SKISS_PORT || process.env.WHITEBOARD_PORT || "3789";
const sampleTranscript = (snap.transcript && snap.transcript.length > 0)
  ? snap.transcript
  : [
      { who: "user", text: "add content script that runs on every frame" },
      { who: "claude", text: "Let me add the content script for every frame first, wired to the service worker." },
      { who: "user", text: "now lets draw second component which is local agent (dlp), that works with browser ext." },
      { who: "claude", text: "And now the local DLP agent connected to the service worker." },
      { who: "claude", text: "How do the service worker and local agent talk, native messaging or a local port?" },
      { who: "user", text: "native messaging" },
      { who: "claude", text: "Native messaging, nice. Let me label that link and group the extension pieces together." },
    ];

const hub = new Hub({
  webRoot: new URL("../plugins/skiss/dist/web", import.meta.url).pathname,
  log: () => {},
  getSnapshot: () => ({ layout: b.layout(), userElements: [], transcript: sampleTranscript, listening: true, title: snap.title }),
  onMessage: () => {},
});
await hub.start();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } });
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
console.log(`fixture zoom ${await page.evaluate(() => window.__wbApi.getAppState().zoom.value.toFixed(2))}, clipped texts: ${clipped.length ? clipped.join(" | ") : "none"}`);
await page.screenshot({ path: `${out}/fixture-chat-overlay.png` });
await page.close();
await browser.close();
process.exit(0);
