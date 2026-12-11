// Integration test for multi-drawing side-by-side workspace, navigator metadata,
// cross-drawing collision protection, #drawing:<id> links, and Board state persistence.
// Usage: node scripts/drawings-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const PORT = 3795;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wb-drawings-test-"));

const transport = new StdioClientTransport({
  command: "node",
  args: ["plugins/skiss/dist/server.mjs"],
  env: {
    ...process.env,
    SKISS_NO_OPEN: "1",
    SKISS_LOCAL: "1",
    SKISS_PORT: String(PORT),
    SKISS_SINGLE_TOOL: "0",
  },
  stderr: "pipe",
});

const client = new Client({ name: "drawings-test", version: "1.0.0" });
await client.connect(transport);

const call = async (name, args = {}) => {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content?.[0]?.text || "";
  assert.ok(!res.isError, `${name} failed: ${text}`);
  return text;
};

let ws = null;
try {
  await call("open", { title: "System Overview", fresh: true, project_dir: tmpDir });

  // Connect a WebSocket client simulating the browser page.
  ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  const inbox = [];
  let latestSnapshot = null;
  let latestLayout = null;
  const focusEvents = [];
  const transcriptEvents = [];

  ws.on("message", (raw) => {
    const msg = JSON.parse(raw.toString());
    inbox.push(msg);
    if (msg.type === "snapshot") {
      latestSnapshot = msg;
      latestLayout = msg.layout;
    } else if (msg.type === "step") {
      latestLayout = msg.layout;
      if (msg.seq > 0) ws.send(JSON.stringify({ type: "ack", seq: msg.seq, timing: {} }));
    } else if (msg.type === "say") {
      transcriptEvents.push(msg.entry);
      if (msg.seq > 0) ws.send(JSON.stringify({ type: "ack", seq: msg.seq, started: true, timing: {} }));
    } else if (msg.type === "focus_drawing") {
      focusEvents.push(msg.id);
    } else if (msg.type === "export") {
      ws.send(JSON.stringify({
        type: "ack",
        seq: msg.seq,
        scene: { type: "excalidraw", version: 2, elements: [], appState: {}, files: {} },
        png: null,
      }));
    }
  });

  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  await new Promise((r) => setTimeout(r, 150));

  // 1. Single implicit drawing backwards-compatibility.
  await call("draw", { id: "client", label: "Web App", kind: "client" });
  await call("draw", { id: "api", label: "API Gateway", importance: "core" });
  await call("draw", { id: "auth", label: "Auth Service" });
  await call("connect", { from: "client", to: "api", label: "HTTPS" });
  await call("connect", { from: "api", to: "auth", label: "verify" });

  assert.equal(latestLayout.drawings.length, 1);
  assert.equal(latestLayout.drawings[0].id, "main");
  assert.equal(latestLayout.drawings[0].explicit, false);
  assert.equal(latestLayout.drawings[0].title, "System Overview");

  // 2. Create Drawing 2 side-by-side (TB direction) with link_from="auth" and auto-scoped collision check.
  const d2Res = await call("canvas", { op: "new", title: "Auth Flow", direction: "TB", link_from: "auth" });
  assert.match(d2Res, /id: auth-flow/);
  assert.equal(latestLayout.activeDrawing, "auth-flow");
  assert.equal(latestLayout.drawings.length, 2);
  assert.equal(focusEvents[focusEvents.length - 1], "auth-flow");

  // Verify link_from attached #drawing:auth-flow to "auth" and updated linkedTo on main.
  const authComp = latestLayout.components.find((c) => c.id === "auth");
  assert.equal(authComp?.look?.link, "#drawing:auth-flow");
  assert.deepEqual(latestLayout.drawings[0].linkedTo, ["auth-flow"]);

  // Adding id "client" in Drawing 2 must NOT overwrite Drawing 1's "client".
  const dupRes = await call("draw", { id: "client", label: "Mobile App", kind: "client" });
  assert.match(dupRes, /auth-flow-client/);
  await call("draw", { id: "oauth", label: "OAuth Provider", kind: "external" });
  // Connecting using "client" resolves within active Drawing 2!
  await call("connect", { from: "client", to: "oauth", label: "PKCE" });
  await call("edit", { id: "oauth", label: "OAuth 2.0", look: { color: "violet" }, mark: "check" });
  const oauthComp = latestLayout.components.find((c) => c.id === "oauth");
  assert.equal(oauthComp?.label, "OAuth 2.0");
  assert.equal(oauthComp?.look?.color, "violet");
  assert.ok(latestLayout.marks.some((m) => m.target === "oauth" && m.mark === "check"), "edit should support multi-field + mark in one step");
  await call("say", { text: "Here is the OAuth flow in Auth Flow." });

  assert.ok(latestLayout.components.some((c) => c.id === "client" && c.drawing === "main"));
  assert.ok(latestLayout.components.some((c) => c.id === "auth-flow-client" && c.drawing === "auth-flow"));
  assert.ok(latestLayout.edges.some((e) => e.from === "auth-flow-client" && e.to === "oauth"));
  const lastTranscript = transcriptEvents[transcriptEvents.length - 1];
  assert.equal(lastTranscript?.drawingId, "auth-flow");
  assert.equal(lastTranscript?.drawingTitle, "Auth Flow");

  // 3. Create Drawing 3 side-by-side.
  await call("canvas", { op: "new", title: "Data Model", direction: "LR" });
  await call("draw", { id: "users-tbl", label: "Users Table", kind: "database" });
  await call("draw", { id: "tokens-tbl", label: "Tokens Table", kind: "database" });
  await call("connect", { from: "users-tbl", to: "tokens-tbl", label: "1:N" });

  assert.equal(latestLayout.drawings.length, 3);
  for (let i = 0; i < latestLayout.drawings.length - 1; i++) {
    const a = latestLayout.drawings[i];
    const b = latestLayout.drawings[i + 1];
    assert.ok(a.x + a.w < b.x, `Expected drawing ${a.id} (${a.x}+${a.w}) to be strictly left of ${b.id} (${b.x})`);
  }

  // 4. Switch back to Drawing 1 and verify independent directions preserved.
  await call("canvas", { op: "switch", id: "main" });
  assert.equal(latestLayout.activeDrawing, "main");
  assert.equal(latestLayout.direction, "LR");
  assert.equal(latestLayout.drawings.find((d) => d.id === "auth-flow")?.direction, "TB");

  // 5. Client-initiated focus_drawing & create_drawing via WebSocket.
  ws.send(JSON.stringify({ type: "focus_drawing", id: "data-model" }));
  await new Promise((r) => setTimeout(r, 80));
  const summary = await call("read");
  assert.match(summary, /Drawings \(side-by-side, left to right\):/);
  assert.match(summary, /User is currently viewing drawing: data-model/);

  ws.send(JSON.stringify({ type: "create_drawing", title: "Deployment" }));
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(latestLayout.drawings.length, 4);
  assert.equal(latestLayout.activeDrawing, "deployment");

  // 6. Save state and verify multi-drawing persistence + remove(drawingId) + canvas(clear).
  const savePath = path.join(tmpDir, "multi");
  await call("save", { path: savePath });
  const savedState = JSON.parse(fs.readFileSync(`${savePath}-state.json`, "utf8"));
  assert.equal(savedState.drawings.length, 4);
  assert.equal(savedState.activeDrawing, "deployment");

  await call("remove", { id: "deployment" });
  assert.equal(latestLayout.drawings.length, 3);

  console.log("ALL MULTI-DRAWING TESTS PASSED");
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  await client.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
