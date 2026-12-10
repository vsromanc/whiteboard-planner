// Unit & integration tests for Annotate Mode:
// 1. Spatial classification & multi-drawing export scoping in web/src/annotate.ts
// 2. End-to-end MCP + WebSocket user_annotation handling (WHITEBOARD_SINGLE_TOOL=0 and 1)
// Usage: node scripts/annotate-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build as esbuild } from "esbuild";
import WebSocket from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wb-annotate-test-"));

// 1x1 transparent PNG in base64
const TINY_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

// ---- Part 1: Unit tests for web/src/annotate.ts ---------------------------
const bundledAnnotate = path.join(tmpDir, "annotate.mjs");
await esbuild({
  entryPoints: ["web/src/annotate.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: bundledAnnotate,
});
const { describeAnnotations, selectElementsForAnnotationExport } = await import(
  pathToFileURL(bundledAnnotate).href
);

{
  const claudeEls = [
    {
      id: "wb:c:client",
      type: "rectangle",
      x: 50,
      y: 100,
      width: 140,
      height: 60,
      isDeleted: false,
      customData: { wb: "component", key: "client" },
      boundElements: [{ id: "wb:c:client:label", type: "text" }],
    },
    {
      id: "wb:c:client:label",
      type: "text",
      x: 70,
      y: 120,
      width: 80,
      height: 20,
      text: "Web App",
      containerId: "wb:c:client",
      isDeleted: false,
    },
    {
      id: "wb:c:api",
      type: "rectangle",
      x: 300,
      y: 100,
      width: 160,
      height: 70,
      isDeleted: false,
      customData: { wb: "component", key: "api" },
      boundElements: [{ id: "wb:c:api:label", type: "text" }],
    },
    {
      id: "wb:c:api:label",
      type: "text",
      x: 320,
      y: 125,
      width: 120,
      height: 20,
      text: "API Gateway",
      containerId: "wb:c:api",
      isDeleted: false,
    },
    {
      id: "wb:c:cache",
      type: "rectangle",
      x: 560,
      y: 100,
      width: 140,
      height: 60,
      isDeleted: false,
      customData: { wb: "component", key: "cache" },
      boundElements: [{ id: "wb:c:cache:label", type: "text" }],
    },
    {
      id: "wb:c:cache:label",
      type: "text",
      x: 580,
      y: 120,
      width: 100,
      height: 20,
      text: "Redis cache",
      containerId: "wb:c:cache",
      isDeleted: false,
    },
    {
      id: "wb:c:db",
      type: "rectangle",
      x: 300,
      y: 280,
      width: 150,
      height: 60,
      isDeleted: false,
      customData: { wb: "component", key: "db" },
      boundElements: [{ id: "wb:c:db:label", type: "text" }],
    },
    {
      id: "wb:c:db:label",
      type: "text",
      x: 330,
      y: 300,
      width: 80,
      height: 20,
      text: "Postgres",
      containerId: "wb:c:db",
      isDeleted: false,
    },
  ];

  // Loop enclosing "api" (280..480, 80..190)
  const loopPts = [];
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    loopPts.push([Math.cos(a) * 105 + 105, Math.sin(a) * 60 + 60]);
  }
  const redLoop = {
    id: "ann-loop",
    type: "freedraw",
    x: 275,
    y: 75,
    width: 210,
    height: 120,
    strokeColor: "#e03131",
    points: loopPts,
    isDeleted: false,
  };

  // Straight red stroke crossing "cache"
  const redStrike = {
    id: "ann-strike",
    type: "freedraw",
    x: 550,
    y: 130,
    width: 160,
    height: 10,
    strokeColor: "#e03131",
    points: [
      [0, 0],
      [80, 5],
      [160, 10],
    ],
    isDeleted: false,
  };

  // Blue arrow from "client" to "db"
  const blueArrow = {
    id: "ann-arrow",
    type: "arrow",
    x: 120,
    y: 155,
    width: 240,
    height: 145,
    strokeColor: "#1971c2",
    points: [
      [0, 0],
      [240, 145],
    ],
    isDeleted: false,
  };

  const summary = describeAnnotations([...claudeEls, redLoop, redStrike, blueArrow], [redLoop, redStrike, blueArrow], null);
  assert.equal(summary.items.length, 3);
  assert.match(summary.items[0], /red circled\/looped markup.*enclosing api \("API Gateway"\)/);
  assert.match(summary.items[1], /red line\/strike markup.*overlapping cache \("Redis cache"\)/);
  assert.match(summary.items[2], /blue arrow from client \("Web App"\) to db \("Postgres"\)/);
  assert.ok(summary.targets.includes('api ("API Gateway")'));
  assert.ok(summary.targets.includes('cache ("Redis cache")'));
  assert.ok(summary.targets.includes('client ("Web App")'));
  assert.ok(summary.targets.includes('db ("Postgres")'));

  // Multi-drawing scoping test
  const layout = {
    rev: 1,
    direction: "LR",
    root: null,
    activeDrawing: "d2",
    drawings: [
      { id: "d1", title: "Drawing 1", direction: "LR", root: null, x: 0, y: 0, w: 500, h: 400, elementCount: 2, active: false, explicit: true },
      { id: "d2", title: "Drawing 2", direction: "LR", root: null, x: 1000, y: 0, w: 500, h: 400, elementCount: 2, active: true, explicit: true },
    ],
    components: [],
    edges: [],
    groups: [],
    notes: [],
    items: [],
    marks: [],
    order: {},
    files: [],
  };
  const d1Box = { id: "wb:c:d1box", type: "rectangle", x: 100, y: 100, width: 120, height: 60, isDeleted: false, customData: { wb: "component", key: "d1box" } };
  const d2Box = { id: "wb:c:d2box", type: "rectangle", x: 1100, y: 100, width: 120, height: 60, isDeleted: false, customData: { wb: "component", key: "d2box" } };
  const d2Ann = { id: "ann-d2", type: "freedraw", x: 1090, y: 90, width: 140, height: 80, strokeColor: "#e03131", points: [[0, 0], [140, 80]], isDeleted: false };

  const scoped = selectElementsForAnnotationExport([d1Box, d2Box, d2Ann], [d2Ann], layout);
  const scopedIds = new Set(scoped.map((e) => e.id));
  assert.ok(!scopedIds.has("wb:c:d1box"), "Drawing 1 element should be excluded when annotating Drawing 2");
  assert.ok(scopedIds.has("wb:c:d2box"), "Drawing 2 element should be included");
  assert.ok(scopedIds.has("ann-d2"), "Annotation element should be included");

  const d2Summary = describeAnnotations([d1Box, d2Box, d2Ann], [d2Ann], layout);
  assert.deepEqual(d2Summary.drawingIds, ["d2"]);
  console.log("Unit tests passed: describeAnnotations & selectElementsForAnnotationExport");
}

// ---- Part 2: E2E MCP + WebSocket tests ----------------------------------
async function runMcpTest({ singleTool, port }) {
  const transport = new StdioClientTransport({
    command: "node",
    args: ["plugins/whiteboard/dist/server.mjs"],
    env: {
      ...process.env,
      WHITEBOARD_NO_OPEN: "1",
      WHITEBOARD_LOCAL: "1",
      WHITEBOARD_PORT: String(port),
      WHITEBOARD_SINGLE_TOOL: singleTool ? "1" : "0",
    },
    stderr: "pipe",
  });

  const client = new Client({ name: `annotate-test-${singleTool ? "single" : "multi"}`, version: "1.0.0" });
  await client.connect(transport);

  const call = async (name, args = {}) => {
    const res = singleTool
      ? await client.callTool({ name: "whiteboard", arguments: { action: name, params: args } })
      : await client.callTool({ name: name, arguments: args });
    assert.ok(!res.isError, `${name} failed: ${res.content?.[0]?.text}`);
    return res;
  };

  let ws = null;
  try {
    await call("open_board", { title: "Annotate Test", fresh: true, project_dir: tmpDir });

    ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const transcripts = [];
    let isListening = false;

    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === "step" && msg.seq > 0) {
        ws.send(JSON.stringify({ type: "ack", seq: msg.seq, timing: {} }));
      } else if (msg.type === "say" && msg.seq > 0) {
        ws.send(JSON.stringify({ type: "ack", seq: msg.seq, started: true, timing: {} }));
      } else if (msg.type === "transcript") {
        transcripts.push(msg.entry);
      } else if (msg.type === "listening") {
        isListening = !!msg.on;
      }
    });

    await new Promise((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    await new Promise((r) => setTimeout(r, 100));

    await call("add_component", { id: "api", label: "API Service", kind: "service" });

    // Test 1: Annotation with prompt + summary + targets + png while listening
    const listenP = call("listen", { timeout_seconds: 15 });
    for (let i = 0; i < 30 && !isListening; i++) await new Promise((r) => setTimeout(r, 30));

    ws.send(JSON.stringify({
      type: "user_annotation",
      prompt: "Split auth out of API Service",
      summary: ['red circled/looped markup (enclosing api ("API Service"))'],
      targets: ['api ("API Service")'],
      drawingIds: ["main"],
      png: TINY_PNG_B64,
    }));

    const res1 = await listenP;
    assert.equal(res1.content[0].type, "text");
    assert.match(res1.content[0].text, /Split auth out of API Service/);
    assert.match(res1.content[0].text, /api \("API Service"\)/);
    assert.match(res1.content[0].text, /Annotate Test.*\(main\)/);
    assert.match(res1.content[0].text, /red circled\/looped markup/);
    assert.equal(res1.content[1].type, "image");
    assert.equal(res1.content[1].mimeType, "image/png");
    assert.equal(res1.content[1].data, TINY_PNG_B64);

    assert.equal(transcripts.length, 1);
    assert.equal(transcripts[0].isAnnotation, true);
    assert.equal(transcripts[0].text, "Split auth out of API Service");

    // Test 2: Visual-only annotation (no prompt)
    const listenP2 = call("listen", { timeout_seconds: 15 });
    for (let i = 0; i < 30 && !isListening; i++) await new Promise((r) => setTimeout(r, 30));

    ws.send(JSON.stringify({
      type: "user_annotation",
      summary: ['red line/strike markup (overlapping api ("API Service"))'],
      targets: ['api ("API Service")'],
      drawingIds: ["main"],
      png: TINY_PNG_B64,
    }));

    const res2 = await listenP2;
    assert.equal(res2.content[0].type, "text");
    assert.match(res2.content[0].text, /without an extra text prompt/);
    assert.match(res2.content[0].text, /red line\/strike markup/);
    assert.equal(res2.content[1].type, "image");
    assert.equal(res2.content[1].data, TINY_PNG_B64);
    assert.equal(transcripts[1].isAnnotation, true);
    assert.equal(transcripts[1].text, "(annotated the board)");

    // Test 3: Cut-in behavior when not listening
    ws.send(JSON.stringify({
      type: "user_annotation",
      prompt: "Hold on, look at this arrow",
      summary: ['blue arrow pointing toward api ("API Service")'],
      targets: ['api ("API Service")'],
      png: TINY_PNG_B64,
    }));
    await new Promise((r) => setTimeout(r, 120));

    const sayBlocked = await call("say", { text: "Should be blocked by cut-in" });
    assert.match(sayBlocked.content[0].text, /cut in/i);

    const res3 = await call("listen", { timeout_seconds: 10 });
    assert.equal(res3.content[0].type, "text");
    assert.match(res3.content[0].text, /Hold on, look at this arrow/);
    assert.equal(res3.content[1].type, "image");
    assert.equal(res3.content[1].data, TINY_PNG_B64);

    console.log(`E2E MCP test passed (singleTool=${singleTool})`);
  } finally {
    try { ws?.close(); } catch { /* ignore */ }
    await client.close();
  }
}

await runMcpTest({ singleTool: false, port: 3796 });
await runMcpTest({ singleTool: true, port: 3797 });
fs.rmSync(tmpDir, { recursive: true, force: true });
console.log("All annotate tests passed!");
