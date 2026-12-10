// Integration test for atomic add_component+connections, directed hubFlips
// stability, single-drawing coordinate anchoring, and multi-leaf balancing.
// Usage: node scripts/layout-stability-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const PORT = 3793;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wb-stability-test-"));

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

const client = new Client({ name: "layout-stability-test", version: "1.0.0" });
await client.connect(transport);

const call = async (name, args = {}) => {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content?.[0]?.text || "";
  assert.ok(!res.isError, `${name} failed: ${text}`);
  return text;
};

let ws = null;
try {
  await call("open_board", { title: "Chrome DLP Extension", fresh: true, project_dir: tmpDir });

  ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  let latestLayout = null;
  let stepCount = 0;

  ws.on("message", (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type === "snapshot") {
      latestLayout = msg.layout;
    } else if (msg.type === "step") {
      latestLayout = msg.layout;
      if (msg.seq > 0) {
        stepCount++;
        ws.send(JSON.stringify({ type: "ack", seq: msg.seq, timing: {} }));
      }
    }
  });

  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  await new Promise((r) => setTimeout(r, 100));

  const comp = (id) => latestLayout.components.find((c) => c.id === id);

  // 1. Draw core hub
  await call("add_component", {
    id: "sw",
    label: "Extension\nService Worker",
    kind: "service",
    importance: "core",
  });
  const sw0 = { x: comp("sw").x, y: comp("sw").y };
  const stepsAfterSw = stepCount;

  // 2. Add Content Script with inline connection -> sw in 1 atomic step
  const contentRes = await call("add_component", {
    id: "content",
    label: "Content Script",
    kind: "client",
    connections: [{ to: "sw", label: "pastes & uploads" }],
  });
  assert.match(contentRes, /e-content-sw/);
  assert.equal(stepCount, stepsAfterSw + 1, "add_component + connections should emit exactly 1 step");
  assert.equal(comp("sw").x, sw0.x, "sw.x should stay anchored when adding content to its left");
  assert.equal(comp("sw").y, sw0.y, "sw.y should stay anchored when adding content to its left");
  assert.ok(comp("content").x < comp("sw").x, "content should land left of sw");
  assert.ok(latestLayout.edges.some((e) => e.id === "e-content-sw"), "edge e-content-sw should exist");

  // 3. Add Cloud DLP API with inline connection <- sw
  await call("add_component", {
    id: "dlp-api",
    label: "Cloud DLP API",
    kind: "external",
    connections: [{ from: "sw", label: "inspect & verdict" }],
  });
  assert.equal(comp("sw").x, sw0.x, "sw.x should stay anchored when adding dlp-api");
  assert.equal(comp("sw").y, sw0.y, "sw.y should stay anchored when adding dlp-api");
  assert.ok(comp("dlp-api").x > comp("sw").x, "dlp-api should land right of sw");
  assert.ok(comp("content").x < comp("sw").x, "content should stay left of sw");

  // 4. Add Downloads API with inline connection -> sw
  await call("add_component", {
    id: "downloads",
    label: "Downloads API",
    kind: "client",
    importance: "detail",
    connections: [{ to: "sw", label: "download events" }],
  });
  assert.equal(comp("sw").x, sw0.x, "sw.x should stay anchored when adding downloads");
  assert.equal(comp("sw").y, sw0.y, "sw.y should stay anchored when adding downloads");
  assert.ok(comp("downloads").x < comp("sw").x, "downloads should land left of sw");
  assert.ok(comp("dlp-api").x > comp("sw").x, "dlp-api should stay right of sw");

  // 5. Add Chrome Identity with inline connection -> sw (3rd input): must stay on LEFT, not flip right!
  await call("add_component", {
    id: "identity",
    label: "Chrome Identity",
    kind: "generic",
    importance: "detail",
    connections: [{ to: "sw", label: "user email" }],
  });
  assert.equal(comp("sw").x, sw0.x, "sw.x should stay anchored when adding identity");
  assert.equal(comp("sw").y, sw0.y, "sw.y should stay anchored when adding identity");
  assert.ok(
    comp("identity").x < comp("sw").x,
    `identity (x=${comp("identity").x}) should stay left of sw (x=${comp("sw").x}) instead of flipping right`,
  );

  // 6. Pure 1-sided star hub rebalancing: 4+ outgoing leaves should balance the 4th onto the opposite side
  await call("open_board", { title: "Star Hub Balance", fresh: true, project_dir: tmpDir });
  await call("add_component", { id: "hub", label: "Core Hub", importance: "core" });
  await call("add_component", { id: "a", label: "Leaf A", connections: [{ from: "hub" }] });
  await call("add_component", { id: "b", label: "Leaf B", connections: [{ from: "hub" }] });
  await call("add_component", { id: "c", label: "Leaf C", connections: [{ from: "hub" }] });
  await call("add_component", { id: "d", label: "Leaf D", connections: [{ from: "hub" }] });

  const hubX = comp("hub").x;
  assert.ok(comp("a").x > hubX, "Leaf A should be on right");
  assert.ok(comp("b").x > hubX, "Leaf B should be on right");
  assert.ok(comp("c").x > hubX, "Leaf C should be on right");
  assert.ok(comp("d").x < hubX, "4th one-sided leaf D should balance onto left side (same - other >= 3)");

  console.log("ALL LAYOUT STABILITY TESTS PASSED");
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  await client.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
