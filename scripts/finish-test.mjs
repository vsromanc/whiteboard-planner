// Unit & integration tests for the Done button & finish handoff modal:
// 1. Topic inference and default prompt generation in web/src/finish.ts
// 2. End-to-end MCP + WebSocket finish handling (with and without instruction)
// Usage: node scripts/finish-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build as esbuild } from "esbuild";
import WebSocket from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wb-finish-test-"));

// ---- Part 1: Unit tests for web/src/finish.ts -----------------------------
const bundledFinish = path.join(tmpDir, "finish.mjs");
await esbuild({
  entryPoints: ["web/src/finish.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: bundledFinish,
});
const { inferBoardTopic, buildDefaultFinishPrompt } = await import(
  pathToFileURL(bundledFinish).href
);

function makeLayout(overrides = {}) {
  return {
    rev: 1,
    direction: "LR",
    root: null,
    activeDrawing: "main",
    drawings: [],
    components: [],
    edges: [],
    groups: [],
    notes: [],
    items: [],
    marks: [],
    order: {},
    files: [],
    ...overrides,
  };
}

{
  // Named board title
  const ctx = {
    title: "User Schema API",
    drawings: [{ id: "main", title: "Overview", direction: "LR", root: null, x: 0, y: 0, w: 400, h: 300, elementCount: 3, active: true, explicit: false }],
    layout: makeLayout(),
  };
  assert.equal(inferBoardTopic(ctx), "User Schema API");
  assert.equal(
    buildDefaultFinishPrompt(ctx, "plan"),
    "Create a plan for User Schema API based on this drawing.",
  );
  assert.equal(
    buildDefaultFinishPrompt(ctx, "implement"),
    "Implement User Schema API based on this drawing.",
  );
  assert.equal(
    buildDefaultFinishPrompt(ctx, "spec"),
    "Write a technical spec for User Schema API based on this drawing.",
  );
  assert.equal(
    buildDefaultFinishPrompt(ctx, "summarize"),
    "Summarize the architecture and key decisions for User Schema API from this drawing.",
  );

  // Multiple drawings
  const multiCtx = {
    title: "User Schema API",
    drawings: [
      { id: "main", title: "API Flow", direction: "LR", root: null, x: 0, y: 0, w: 400, h: 300, elementCount: 3, active: true, explicit: true },
      { id: "d2", title: "Data Model", direction: "TB", root: null, x: 600, y: 0, w: 400, h: 300, elementCount: 2, active: false, explicit: true },
    ],
    layout: makeLayout(),
  };
  assert.equal(
    buildDefaultFinishPrompt(multiCtx, "plan"),
    "Create a plan for User Schema API based on these drawings.",
  );

  // Generic title falls back to non-generic drawing title
  const drawingFallbackCtx = {
    title: "Whiteboard",
    drawings: [
      { id: "main", title: "Overview", direction: "LR", root: null, x: 0, y: 0, w: 400, h: 300, elementCount: 1, active: false, explicit: false },
      { id: "d2", title: "Auth Flow", direction: "LR", root: null, x: 500, y: 0, w: 400, h: 300, elementCount: 2, active: true, explicit: true },
    ],
    layout: makeLayout(),
  };
  assert.equal(inferBoardTopic(drawingFallbackCtx), "Auth Flow");

  // Generic title and drawings fall back to core/normal component labels
  const compFallbackCtx = {
    title: "Skiss",
    drawings: [{ id: "main", title: "Overview", direction: "LR", root: null, x: 0, y: 0, w: 400, h: 300, elementCount: 3, active: true, explicit: false }],
    layout: makeLayout({
      components: [
        { id: "db", label: "Users DB", kind: "database", importance: "normal", icon: "", look: {}, x: 0, y: 0, w: 120, h: 60, core: false, fontSize: 16, strokeWidth: 2, style: { shape: "rectangle", bg: "#fff", stroke: "#000" }, highlight: false },
        { id: "api", label: "User\nSchema API", kind: "service", importance: "core", icon: "", look: {}, x: 0, y: 0, w: 120, h: 60, core: true, fontSize: 16, strokeWidth: 2, style: { shape: "rectangle", bg: "#fff", stroke: "#000" }, highlight: false },
      ],
    }),
  };
  assert.equal(inferBoardTopic(compFallbackCtx), "User Schema API, Users DB");

  // Completely empty board falls back cleanly
  const emptyCtx = { title: "Skiss", drawings: [], layout: null };
  assert.equal(inferBoardTopic(emptyCtx), null);
  assert.equal(
    buildDefaultFinishPrompt(emptyCtx, "plan"),
    "Create an implementation plan based on this drawing.",
  );
  assert.equal(
    buildDefaultFinishPrompt(emptyCtx, "implement"),
    "Implement the design from this drawing.",
  );
  assert.equal(
    buildDefaultFinishPrompt(emptyCtx, "spec"),
    "Write a technical spec based on this drawing.",
  );
  assert.equal(
    buildDefaultFinishPrompt(emptyCtx, "summarize"),
    "Summarize the architecture and key decisions from this drawing.",
  );

  console.log("Unit tests passed: inferBoardTopic & buildDefaultFinishPrompt");
}

// ---- Part 2: E2E MCP + WebSocket tests ----------------------------------
async function runMcpTest({ singleTool, port, instruction }) {
  const transport = new StdioClientTransport({
    command: "node",
    args: ["plugins/skiss/dist/server.mjs"],
    env: {
      ...process.env,
      SKISS_NO_OPEN: "1",
      SKISS_LOCAL: "1",
      SKISS_PORT: String(port),
      SKISS_SINGLE_TOOL: singleTool ? "1" : "0",
      SKISS_CLOSE_GRACE_MS: "0",
    },
    stderr: "pipe",
  });

  const client = new Client({ name: `finish-test-${port}`, version: "1.0.0" });
  await client.connect(transport);

  const call = async (name, args = {}) => {
    const res = singleTool
      ? await client.callTool({ name: "skiss", arguments: { action: name, params: args } })
      : await client.callTool({ name: name, arguments: args });
    assert.ok(!res.isError, `${name} failed: ${res.content?.[0]?.text}`);
    return res;
  };

  let ws = null;
  try {
    const boardDir = path.join(tmpDir, `board-${port}`);
    // Seed a legacy whiteboard/ saved board to verify backwards-compatible Resume discovery.
    const legacyDir = path.join(boardDir, "whiteboard");
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(path.join(legacyDir, "legacy-demo.excalidraw"), JSON.stringify({ type: "excalidraw", version: 2, elements: [], appState: {}, files: {} }));
    fs.writeFileSync(path.join(legacyDir, "legacy-demo-state.json"), JSON.stringify({ version: 1, title: "Legacy Board" }));

    const openRes = await call("open", { title: "User Schema API", fresh: true, project_dir: boardDir });
    assert.match(openRes.content[0].text, /Legacy Board/, "open should discover legacy whiteboard/ saved boards");

    ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const transcripts = [];
    let isListening = false;
    let planMsg = null;

    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === "step" && msg.seq > 0) {
        ws.send(JSON.stringify({ type: "ack", seq: msg.seq, timing: {} }));
      } else if (msg.type === "say" && msg.seq > 0) {
        ws.send(JSON.stringify({ type: "ack", seq: msg.seq, started: true, timing: {} }));
      } else if (msg.type === "export" && msg.seq > 0) {
        ws.send(JSON.stringify({
          type: "ack",
          seq: msg.seq,
          scene: { type: "excalidraw", version: 2, elements: [], appState: {}, files: {} },
          png: null,
        }));
      } else if (msg.type === "transcript") {
        transcripts.push(msg.entry);
      } else if (msg.type === "listening") {
        isListening = !!msg.on;
      } else if (msg.type === "plan") {
        planMsg = msg;
      }
    });

    await new Promise((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    await new Promise((r) => setTimeout(r, 100));

    await call("draw", { id: "api", label: "User Schema API", kind: "service" });
    await call("draw", { id: "tmp1", label: "Temp 1" });
    await call("draw", { id: "tmp2", label: "Temp 2" });
    await call("remove", { ids: ["tmp1", "tmp2"] });

    const metricsRes = await call("read", { metrics: true });
    assert.match(metricsRes.content[0].text, /Skiss timing metrics/, "read(metrics: true) should return Skiss timing metrics");
    assert.match(metricsRes.content[0].text, /remove \(tmp1,tmp2\)/, "read(metrics: true) should include batch remove step");
    assert.ok(metricsRes.content[0].text.includes(`${path.sep}skiss${path.sep}metrics-`), "metrics log path should live in skiss/");

    const listenP = call("listen", { timeout_seconds: 15 });
    for (let i = 0; i < 30 && !isListening; i++) await new Promise((r) => setTimeout(r, 30));

    ws.send(JSON.stringify(instruction ? { type: "finish", instruction } : { type: "finish" }));

    const listenRes = await listenP;
    const listenText = listenRes.content[0].text;
    if (instruction) {
      assert.ok(listenText.includes(instruction), `listen should include instruction "${instruction}", got: ${listenText}`);
      assert.ok(listenText.includes("finish()"), "listen should prompt calling finish()");
      assert.equal(transcripts[0]?.text, `Done: ${instruction}`);
    } else {
      assert.ok(listenText.includes("pressed Done"), `listen should mention Done, got: ${listenText}`);
      assert.equal(transcripts[0]?.text, "(pressed Done)");
    }

    const finishRes = await call("finish", {
      plan: "# User Schema API\n\n## Goal\nBuild the user schema API.",
      project_dir: boardDir,
    });
    const finishText = finishRes.content[0].text;
    if (instruction) {
      assert.ok(
        finishText.includes(`The user's handoff instruction is: "${instruction}"`),
        `finish should include handoff instruction, got: ${finishText}`,
      );
    } else {
      assert.ok(
        finishText.includes("show the user the plan in full"),
        `finish without instruction should keep default guidance, got: ${finishText}`,
      );
    }
    assert.ok(planMsg && planMsg.files?.plan && fs.existsSync(planMsg.files.plan), "plan file should be saved");
    assert.ok(planMsg.files.plan.includes(`${path.sep}skiss${path.sep}`), `plan file should save into skiss/, got: ${planMsg.files.plan}`);

    console.log(`E2E MCP finish test passed (singleTool=${singleTool}, instruction=${Boolean(instruction)})`);
  } finally {
    try { ws?.close(); } catch { /* ignore */ }
    await client.close();
  }
}

try {
  await runMcpTest({
    singleTool: false,
    port: 3794,
    instruction: "Create a plan for User Schema API based on this drawing.",
  });
  await runMcpTest({
    singleTool: true,
    port: 3795,
    instruction: null,
  });
  console.log("All finish tests passed!");
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
