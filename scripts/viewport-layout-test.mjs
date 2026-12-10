// Integration test for viewport reporting, compact layout spacing, serpentine
// horizontal chain folding, overflow [Space note] hints, and focus_view tool.
// Usage: node scripts/viewport-layout-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const PORT = 3794;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wb-viewport-test-"));

const transport = new StdioClientTransport({
  command: "node",
  args: ["plugins/whiteboard/dist/server.mjs"],
  env: {
    ...process.env,
    WHITEBOARD_NO_OPEN: "1",
    WHITEBOARD_LOCAL: "1",
    WHITEBOARD_PORT: String(PORT),
    WHITEBOARD_SINGLE_TOOL: "0",
  },
  stderr: "pipe",
});

const client = new Client({ name: "viewport-layout-test", version: "1.0.0" });
await client.connect(transport);

const call = async (name, args = {}) => {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content?.[0]?.text || "";
  assert.ok(!res.isError, `${name} failed: ${text}`);
  return text;
};

let ws = null;
try {
  await call("open_board", { title: "Viewport Test", fresh: true, project_dir: tmpDir });

  ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  let latestLayout = null;
  let simulatedViewport = { width: 1080, height: 740, zoom: 1 };
  const focusViewMsgs = [];

  ws.on("message", (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type === "snapshot") {
      latestLayout = msg.layout;
    } else if (msg.type === "step") {
      latestLayout = msg.layout;
      if (msg.seq > 0) {
        ws.send(JSON.stringify({ type: "ack", seq: msg.seq, timing: {}, viewport: simulatedViewport }));
      }
    } else if (msg.type === "focus_view") {
      focusViewMsgs.push(msg);
      if (typeof msg.zoom === "number") {
        simulatedViewport = { ...simulatedViewport, zoom: msg.zoom };
      }
      if (msg.seq > 0) {
        ws.send(JSON.stringify({ type: "ack", seq: msg.seq, viewport: simulatedViewport }));
      }
    }
  });

  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });

  // 1. Report viewport via WebSocket -> appears in read_board & open_board.
  ws.send(JSON.stringify({ type: "viewport", width: 1050, height: 740, zoom: 1 }));
  simulatedViewport = { width: 1050, height: 740, zoom: 1 };
  await new Promise((r) => setTimeout(r, 80));

  const boardSummaryEmpty = await call("read_board");
  assert.match(boardSummaryEmpty, /Viewport: 1050×740 px \(zoom 100%\)/);

  const openAgain = await call("open_board", { title: "Viewport Test" });
  assert.match(openAgain, /Canvas viewport: 1050×740 px/);

  // 2. 3-node labelled chain on 1080x740 viewport should be compact (< 1200px)
  //    and fit comfortably (>= 80% zoom) with NO [Space note].
  simulatedViewport = { width: 1080, height: 740, zoom: 1 };
  ws.send(JSON.stringify({ type: "viewport", ...simulatedViewport }));
  await new Promise((r) => setTimeout(r, 60));

  await call("new_drawing", { title: "Browser Extension (Helper)", direction: "LR" });
  await call("add_component", { id: "cs", label: "Content Script", kind: "client", icon: "browser" });
  await call("add_component", { id: "bg", label: "Background Worker", kind: "service", icon: "browser" });
  await call("add_component", { id: "nmh", label: "Native Messaging Host", kind: "external", icon: "lock" });
  const c1 = await call("connect", { from: "cs", to: "bg", label: "upload + context" });
  const c2 = await call("connect", { from: "bg", to: "nmh", label: "native messaging" });

  assert.ok(!c1.includes("[Space note:"), `Unexpected space note on 3-node chain: ${c1}`);
  assert.ok(!c2.includes("[Space note:"), `Unexpected space note on 3-node chain: ${c2}`);

  const d3 = latestLayout.drawings.find((d) => d.id === "browser-extension-helper");
  assert.ok(d3 && d3.w < 1200, `Expected compact 3-node drawing width < 1200, got ${d3?.w}`);
  const fit3 = Math.min(1, (1080 - 72) / d3.w, (740 - 124) / d3.h);
  assert.ok(fit3 >= 0.80, `Expected 3-node fitZoom >= 0.80, got ${fit3.toFixed(3)}`);

  // 3. 5-node and 6-node LR chain on 950x740 -> serpentine folding activates,
  //    row 0 flows L->R, row 1 flows R->L below row 0, and boxes 1-3 stay stable
  //    when adding box 6.
  simulatedViewport = { width: 950, height: 740, zoom: 1 };
  ws.send(JSON.stringify({ type: "viewport", ...simulatedViewport }));
  await new Promise((r) => setTimeout(r, 60));

  await call("new_drawing", { title: "Pipeline", direction: "LR" });
  await call("add_component", { id: "n1", label: "Step One" });
  await call("add_component", { id: "n2", label: "Step Two" });
  await call("add_component", { id: "n3", label: "Step Three" });
  await call("add_component", { id: "n4", label: "Step Four" });
  await call("add_component", { id: "n5", label: "Step Five" });
  await call("connect", { from: "n1", to: "n2", label: "ingest" });
  await call("connect", { from: "n2", to: "n3", label: "parse" });
  await call("connect", { from: "n3", to: "n4", label: "validate" });
  await call("connect", { from: "n4", to: "n5", label: "persist" });

  const pipe5 = latestLayout.drawings.find((d) => d.id === "pipeline");
  assert.ok(pipe5.w < 1200, `Expected folded 5-node width < 1200, got ${pipe5.w}`);

  const comps5 = new Map(latestLayout.components.filter((c) => c.drawing === "pipeline").map((c) => [c.id, c]));
  const distinctY5 = new Set([...comps5.values()].map((c) => Math.round(c.y / 40)));
  assert.ok(distinctY5.size >= 2, `Expected >= 2 rows in folded 5-node chain, got ${distinctY5.size}`);

  // Row 0 flows L->R; row 1 sits below row 0 and flows R->L.
  assert.ok(comps5.get("n1").x < comps5.get("n2").x, "n1 should be left of n2");
  assert.ok(comps5.get("n2").x < comps5.get("n3").x, "n2 should be left of n3");
  assert.ok(comps5.get("n5").y > comps5.get("n1").y + comps5.get("n1").h, "n5 should be on lower row");
  assert.ok(comps5.get("n5").x < comps5.get("n4").x, "row 1 should flow right-to-left (n5 left of n4)");

  const turnEdge5 = latestLayout.edges.find((e) => e.from === "n3" && e.to === "n4");
  assert.ok(turnEdge5?.elbow && (turnEdge5.points?.length ?? 0) >= 3, "turn edge should have elbow points");

  const snap123 = {
    n1: { x: comps5.get("n1").x, y: comps5.get("n1").y },
    n2: { x: comps5.get("n2").x, y: comps5.get("n2").y },
    n3: { x: comps5.get("n3").x, y: comps5.get("n3").y },
  };

  // Add 6th node -> boxes 1-3 keep same relative spacing & row y inside pipeline drawing.
  await call("add_component", { id: "n6", label: "Step Six" });
  await call("connect", { from: "n5", to: "n6", label: "notify" });
  const comps6 = new Map(latestLayout.components.filter((c) => c.drawing === "pipeline").map((c) => [c.id, c]));
  const pipe6 = latestLayout.drawings.find((d) => d.id === "pipeline");
  assert.ok(pipe6.w < 1200, `Expected folded 6-node width < 1200, got ${pipe6.w}`);
  assert.ok(comps6.get("n6").x < comps6.get("n5").x, "n6 should continue R->L on row 1");
  assert.equal(comps6.get("n2").x - comps6.get("n1").x, snap123.n2.x - snap123.n1.x, "n1->n2 spacing should stay stable");
  assert.equal(comps6.get("n3").x - comps6.get("n2").x, snap123.n3.x - snap123.n2.x, "n2->n3 spacing should stay stable");
  for (const id of ["n1", "n2", "n3"]) {
    assert.equal(comps6.get(id).y - pipe6.y, snap123[id].y - pipe5.y, `${id} y should stay stable`);
  }

  // 4. Groups are never torn across a fold boundary.
  await call("group", { id: "tail-grp", label: "Tail", members: ["n3", "n4", "n5", "n6"] });
  const compsGrouped = new Map(latestLayout.components.filter((c) => c.drawing === "pipeline").map((c) => [c.id, c]));
  const grpYSet = new Set(["n3", "n4", "n5", "n6"].map((id) => Math.round(compsGrouped.get(id).y / 40)));
  assert.equal(grpYSet.size, 1, "Grouped members [n3..n6] must stay on the same row and never be split");

  // Remove group and switch to wide 2200x800 viewport -> chain unfolds to 1 row.
  await call("remove", { id: "tail-grp" });
  simulatedViewport = { width: 2200, height: 800, zoom: 1 };
  ws.send(JSON.stringify({ type: "viewport", ...simulatedViewport }));
  await new Promise((r) => setTimeout(r, 60));
  await call("set_direction", { direction: "LR" });
  const compsWide = new Map(latestLayout.components.filter((c) => c.drawing === "pipeline").map((c) => [c.id, c]));
  const wideYSet = new Set(["n1", "n2", "n3", "n4", "n5", "n6"].map((id) => Math.round(compsWide.get(id).y / 40)));
  assert.equal(wideYSet.size, 1, "Wide 2200x800 viewport should keep 6-node chain on 1 horizontal row");

  // 5. Overflowing / dense drawing on narrow viewport emits [Space note:], fitting does not.
  simulatedViewport = { width: 800, height: 500, zoom: 1 };
  ws.send(JSON.stringify({ type: "viewport", ...simulatedViewport }));
  await new Promise((r) => setTimeout(r, 60));
  const overflowRes = await call("group", { id: "all-grp", label: "Everything", members: ["n1", "n2", "n3", "n4", "n5", "n6"] });
  assert.match(overflowRes, /\[Space note:/, "Expected [Space note:] when drawing overflows narrow viewport");

  // 6. Test focus_view with ids, drawing, drawing: "all", and explicit zoom.
  focusViewMsgs.length = 0;
  const fvIds = await call("focus_view", { ids: ["n1", "n2"] });
  assert.match(fvIds, /Focused view on n1, n2/);
  assert.equal(focusViewMsgs.at(-1)?.type, "focus_view");
  assert.ok(focusViewMsgs.at(-1)?.bounds, "focus_view(ids) should send bounds");

  const fvDrawing = await call("focus_view", { drawing: "browser-extension-helper", zoom: 0.9 });
  assert.match(fvDrawing, /Focused view on drawing "Browser Extension \(Helper\)" \(90% zoom\)/);
  assert.equal(focusViewMsgs.at(-1)?.zoom, 0.9);
  assert.ok(focusViewMsgs.at(-1)?.bounds, "focus_view(drawing) should send bounds");

  const fvAll = await call("focus_view", { drawing: "all" });
  assert.match(fvAll, /Zoomed out to show all drawings/);
  assert.equal(focusViewMsgs.at(-1)?.all, true);

  console.log("ALL VIEWPORT & LAYOUT TESTS PASSED");
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  await client.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
