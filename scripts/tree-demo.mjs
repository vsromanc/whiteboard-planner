// Recreates a real session's board (Apache Superset features with lists under
// each branch), then redraws it as a tree. Checks that no arrow crosses a
// list, note or label, and screenshots before and after.
// Usage: node scripts/tree-demo.mjs <screenshot dir>
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

const out = process.argv[2] || ".";
const transport = new StdioClientTransport({
  command: "node",
  args: ["plugins/whiteboard/dist/server.mjs"],
  env: { ...process.env, WHITEBOARD_NO_OPEN: "1", WHITEBOARD_PORT: "3796", WHITEBOARD_TTS: "off" },
  stderr: "inherit",
});
const client = new Client({ name: "tree-demo", version: "0" });
await client.connect(transport);
let failures = 0;
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const t = r.content[0].text;
  if (r.isError) { failures++; console.log("ERROR", name, "->", t); }
  return t;
};
const opened = call("open_board", { title: "Apache Superset", fresh: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.on("pageerror", (e) => console.log("PAGEERROR:", e.message));
await new Promise((r) => setTimeout(r, 300));
await page.goto("http://localhost:3796/");
await opened;
await page.evaluate(() => localStorage.setItem("wb-speed", "2"));

// Does any arrow pass through a text, list, sticky or another arrow's label?
const crossings = () => page.evaluate(() => {
  const els = window.__wbApi.getSceneElements().filter((e) => !e.isDeleted);
  const boxes = els.filter((e) => (e.type === "text" || (e.type === "rectangle" && e.customData?.wb === "item") || e.customData?.wb === "note") && !(e.containerId && els.find((c) => c.id === e.containerId)?.type === "arrow" && false));
  const hits = [];
  const segHits = (p, q, r) => {
    let t0 = 0, t1 = 1; const dx = q[0] - p[0], dy = q[1] - p[1];
    for (const [pp, qq] of [[-dx, p[0] - r.x], [dx, r.x + r.w - p[0]], [-dy, p[1] - r.y], [dy, r.y + r.h - p[1]]]) {
      if (pp === 0) { if (qq < 0) return false; continue; }
      const t = qq / pp;
      if (pp < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return true;
  };
  for (const a of els.filter((e) => e.type === "arrow" && e.customData?.wb === "edge")) {
    const pts = a.points.map(([x, y]) => [a.x + x, a.y + y]);
    for (const b of boxes) {
      if (b.containerId === a.id) continue;
      const cont = b.containerId && els.find((c) => c.id === b.containerId);
      if (cont && (cont.id === a.startBinding?.elementId || cont.id === a.endBinding?.elementId)) continue;
      const r = { x: b.x + 4, y: b.y + 4, w: b.width - 8, h: b.height - 8 };
      for (let i = 1; i < pts.length; i++) if (segHits(pts[i - 1], pts[i], r)) { hits.push(`${a.id} crosses ${b.id}`); break; }
    }
  }
  return hits;
});

await call("add_component", { id: "superset", label: "Apache Superset", icon: "chart", importance: "core" });
await call("add_component", { id: "data", label: "Data & datasets", kind: "generic" });
await call("connect", { from: "superset", to: "data" });
await call("draw", { type: "list", id: "data-list", items: ["Connect 70+ databases", "Auto-discover tables & columns", "Physical & virtual datasets", "Saved metrics, calculated columns", "CSV / Excel upload", "Query caching"], place: { relative_to: "data", side: "below" } });
await call("add_component", { id: "export", label: "Getting data out", kind: "generic" });
await call("connect", { from: "superset", to: "export" });
await call("draw", { type: "list", id: "export-list", items: ["Chart → CSV / Excel / image", "SQL Lab → CSV", "Dashboard → PDF / image", "Config → YAML export / import"], place: { relative_to: "export", side: "below" } });
await call("add_component", { id: "sqllab", label: "SQL Lab", kind: "generic" });
await call("connect", { from: "superset", to: "sqllab" });
await call("draw", { type: "list", id: "sqllab-list", items: ["Editor with autocomplete", "Schema & table browser", "Saved queries & history", "Jinja templating", "Save result as dataset"], place: { relative_to: "sqllab", side: "below" } });
await call("add_component", { id: "bigquery", label: "BigQuery", kind: "external", icon: "cloud" });
await call("connect", { from: "data", to: "bigquery", label: "live SQL" });
await call("annotate", { target: "bigquery", side: "right", text: "- driver: sqlalchemy-bigquery\n- service account JSON key\n- URI: bigquery://your-project-id" });
await page.screenshot({ path: `${out}/1-flow.png` });
console.log("flow crossings:", await crossings());

console.log(await call("set_direction", { direction: "TB", root: "superset", reset_positions: true }));
await page.screenshot({ path: `${out}/2-tree.png` });
const tree = await crossings();
console.log("tree crossings:", tree);
if (tree.length) failures++;
// The root must be above all its branches.
const order = await page.evaluate(() => {
  const get = (k) => window.__wbApi.getSceneElements().find((e) => e.id === `wb:c:${k}`);
  const root = get("superset");
  return ["data", "export", "sqllab", "bigquery"].map((k) => [k, get(k).y > root.y + root.height]);
});
console.log("below root:", JSON.stringify(order));
if (order.some(([, ok]) => !ok)) failures++;
console.log("failures:", failures);
await browser.close();
await client.close();
