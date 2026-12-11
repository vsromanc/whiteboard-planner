// End-to-end test for hosted Skiss relay mode, hosted voice & rate limits,
// auth rejection, and automatic fallback to localhost when offline.
// Usage: node scripts/relay-test.mjs
import { spawn } from "node:child_process";
import WebSocket from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createCloudServer } from "../dist/cloud/server.mjs";

let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures++;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLOUD_PORT = 8789;
const BASE = `http://127.0.0.1:${CLOUD_PORT}`;

const cloud = spawn("node", ["dist/cloud/server.mjs"], {
  env: {
    ...process.env,
    PORT: String(CLOUD_PORT),
    HOST: "127.0.0.1",
    SKISS_VOICE_MOCK: "1",
    OPENAI_API_KEY: "mock-key",
    SKISS_MAX_TTS_CHARS_PER_SESSION: "150",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

cloud.stderr.on("data", (d) => process.stderr.write(`[cloud-err] ${d}`));

let client1 = null;
let client2 = null;
let clientDefault = null;
let cloud2 = null;
let wsBadToken = null;
let wsMissing = null;
let wsClient = null;
let wsClient2 = null;
let wsClient3 = null;
let wsLocal = null;

try {
  // Wait for cloud server readiness.
  let healthy = false;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) {
        const j = await r.json();
        healthy = j.ok === true;
        break;
      }
    } catch { /* retry */ }
    await sleep(100);
  }
  check(healthy, "cloud server /health returns { ok: true }");

  // Landing page & demo gif
  const landingRes = await fetch(`${BASE}/`);
  const landingHtml = await landingRes.text();
  check(landingRes.status === 200 && landingHtml.includes("Skiss") && landingHtml.includes("/demo.gif"), "GET / returns 200 with Skiss landing page");

  const gifRes = await fetch(`${BASE}/demo.gif`);
  check(gifRes.status === 200 && (gifRes.headers.get("content-type") || "").includes("image/gif"), "GET /demo.gif returns 200 GIF");

  // Unauthenticated /api/voice -> 403
  const unauthRes = await fetch(`${BASE}/api/voice`, { headers: { "x-wb": "1" } });
  check(unauthRes.status === 403, "unauthenticated GET /api/voice returns 403");

  // Start MCP server pointed at local cloud relay
  const t1 = new StdioClientTransport({
    command: "node",
    args: ["plugins/skiss/dist/server.mjs"],
    env: {
      ...process.env,
      SKISS_URL: BASE,
      SKISS_NO_OPEN: "1",
      SKISS_NO_WATCH: "1",
      SKISS_CLOSE_GRACE_MS: "250",
    },
    stderr: "pipe",
  });
  client1 = new Client({ name: "relay-test-1", version: "0" });
  await client1.connect(t1);
  const call1 = async (name, args = {}) => (await client1.callTool({ name, arguments: args })).content[0].text;

  // Call open -> verify URL matches http://127.0.0.1:8789/s/<id>#<token>
  const openText = await call1("open", { title: "Relay test", fresh: true });
  const m = openText.match(/http:\/\/127\.0\.0\.1:8789\/s\/([A-Za-z0-9_-]+)#([A-Za-z0-9]+)/);
  check(Boolean(m), `open returned relay URL (${openText.split("\n")[0]})`);
  const sessionId = m?.[1] || "";
  const viewToken = m?.[2] || "";

  // GET /s/<id> returns Excalidraw page
  const pageRes = await fetch(`${BASE}/s/${sessionId}`);
  const pageHtml = await pageRes.text();
  check(pageRes.status === 200 && pageHtml.includes("EXCALIDRAW_ASSET_PATH"), "GET /s/<id> returns 200 with Excalidraw page");

  // Bad token -> close 4403
  const badCode = await new Promise((resolve) => {
    wsBadToken = new WebSocket(`ws://127.0.0.1:${CLOUD_PORT}/ws/client?session=${encodeURIComponent(sessionId)}&token=wrongtoken`);
    wsBadToken.on("close", (code) => resolve(code));
    wsBadToken.on("error", () => resolve(-1));
  });
  check(badCode === 4403, `bad token closes /ws/client with 4403 (got ${badCode})`);

  // Missing session -> close 4404
  const missingCode = await new Promise((resolve) => {
    wsMissing = new WebSocket(`ws://127.0.0.1:${CLOUD_PORT}/ws/client?session=missing_session_id&token=abc`);
    wsMissing.on("close", (code) => resolve(code));
    wsMissing.on("error", () => resolve(-1));
  });
  check(missingCode === 4404, `missing session closes /ws/client with 4404 (got ${missingCode})`);

  // Valid client WS connection
  const messages = [];
  let waiter = null;
  const nextMsg = (pred, timeoutMs = 5000) =>
    new Promise((resolve, reject) => {
      const existing = messages.findIndex(pred);
      if (existing >= 0) {
        resolve(messages.splice(existing, 1)[0]);
        return;
      }
      const timer = setTimeout(() => reject(new Error("timeout waiting for ws message")), timeoutMs);
      waiter = (msg) => {
        if (pred(msg)) {
          clearTimeout(timer);
          waiter = null;
          resolve(msg);
          return true;
        }
        return false;
      };
    });

  wsClient = new WebSocket(`ws://127.0.0.1:${CLOUD_PORT}/ws/client?session=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(viewToken)}`);
  wsClient.on("message", (raw) => {
    const msg = JSON.parse(raw);
    if (waiter && waiter(msg)) return;
    messages.push(msg);
  });

  const snap = await nextMsg((msg) => msg.type === "snapshot");
  check(snap.type === "snapshot" && snap.title === "Relay test", "client receives initial snapshot");

  // draw(box) -> step -> ack -> resolves
  const addPromise = call1("draw", { id: "api", label: "API" });
  const step = await nextMsg((msg) => msg.type === "step");
  check(typeof step.seq === "number" && step.layout?.components?.length === 1, "client receives step with seq");
  wsClient.send(JSON.stringify({ type: "ack", seq: step.seq }));
  const addResult = await addPromise;
  check(addResult.includes("Drew api") && !addResult.includes("No board tab"), `draw(box) resolves cleanly after ack (${addResult})`);

  // user_message -> listen resolves
  const listenPromise = call1("listen", { timeout_seconds: 10 });
  await sleep(100);
  wsClient.send(JSON.stringify({ type: "user_message", text: "add a redis cache", source: "typed" }));
  const listenResult = await listenPromise;
  check(listenResult.includes("add a redis cache"), "listen receives relayed user_message");

  // Voice API checks
  const sessHeaders = { "x-wb": "1", "x-skiss-session": sessionId, "x-skiss-token": viewToken };
  const vRes = await fetch(`${BASE}/api/voice`, { headers: sessHeaders });
  const vJson = await vRes.json();
  check(
    vRes.status === 200 && vJson.hosted === true && vJson.keys?.openai === true && vJson.configFile === undefined,
    "GET /api/voice returns hosted=true, openai=true, no configFile",
  );

  const keyRes = await fetch(`${BASE}/api/voice/key`, {
    method: "POST",
    headers: { ...sessHeaders, "content-type": "application/json" },
    body: JSON.stringify({ provider: "openai", key: "sk-test" }),
  });
  check(keyRes.status === 403, "POST /api/voice/key returns 403 in hosted mode");

  const ttsRes1 = await fetch(`${BASE}/api/tts`, {
    method: "POST",
    headers: { ...sessHeaders, "content-type": "application/json" },
    body: JSON.stringify({ provider: "openai", text: "Hello from Skiss hosted voice." }),
  });
  const ttsJson1 = await ttsRes1.json();
  check(ttsRes1.status === 200 && typeof ttsJson1.url === "string", "POST /api/tts returns 200 with clip url");

  const audioRes = await fetch(`${BASE}${ttsJson1.url}`);
  const audioBuf = Buffer.from(await audioRes.arrayBuffer());
  check(audioRes.status === 200 && audioBuf.length > 44, `GET clip url returns audio bytes (${audioBuf.length})`);

  // Exceed 150-char per-session cap -> 429
  await fetch(`${BASE}/api/tts`, {
    method: "POST",
    headers: { ...sessHeaders, "content-type": "application/json" },
    body: JSON.stringify({ provider: "openai", text: "x".repeat(100) }),
  });
  const ttsOver = await fetch(`${BASE}/api/tts`, {
    method: "POST",
    headers: { ...sessHeaders, "content-type": "application/json" },
    body: JSON.stringify({ provider: "openai", text: "y".repeat(60) }),
  });
  check(ttsOver.status === 429, `POST /api/tts returns 429 when session char cap exceeded (got ${ttsOver.status})`);

  // STT check
  const sttRes = await fetch(`${BASE}/api/stt?provider=openai&meta=${encodeURIComponent("{}")}`, {
    method: "POST",
    headers: { ...sessHeaders, "content-type": "audio/wav" },
    body: Buffer.alloc(128, 1),
  });
  const sttJson = await sttRes.json();
  check(sttRes.status === 200 && typeof sttJson.text === "string" && sttJson.text.includes("128"), `POST /api/stt returns transcript (${sttJson.text})`);

  // cancel -> cancelled broadcast + listen resolves cleanly
  const cancelListenPromise = call1("listen", { timeout_seconds: 10 });
  await sleep(100);
  const cancelledMsgPromise = nextMsg((msg) => msg.type === "cancelled");
  wsClient.send(JSON.stringify({ type: "cancel" }));
  const cancelledMsg = await cancelledMsgPromise;
  const cancelListenResult = await cancelListenPromise;
  check(cancelledMsg.type === "cancelled", "client receives cancelled broadcast after cancel");
  check(
    cancelListenResult.includes("cancelled") &&
      cancelListenResult.includes("Do not call say(), finish(), or listen()"),
    `listen resolves immediately on cancel (${cancelListenResult})`,
  );

  const connectAndWaitSnapshot = (url) =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => {
        try { ws.close(); } catch { /* ignore */ }
        reject(new Error(`timeout waiting for snapshot on ${url}`));
      }, 5000);
      ws.on("message", function onMsg(raw) {
        const msg = JSON.parse(raw);
        if (msg.type === "snapshot") {
          clearTimeout(timer);
          ws.off("message", onMsg);
          resolve(ws);
        }
      });
      ws.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

  // Reopen fresh session so sessionActive is true for close tests
  await call1("open", { title: "Reload & Close test", fresh: true });
  const clientWsUrl = `ws://127.0.0.1:${CLOUD_PORT}/ws/client?session=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(viewToken)}`;

  // 1. Relay reload / reconnect within grace period does not close session
  const reloadListenPromise = call1("listen", { timeout_seconds: 10 });
  await sleep(50);
  wsClient.close();
  await sleep(50);
  wsClient2 = await connectAndWaitSnapshot(clientWsUrl);
  wsClient2.send(JSON.stringify({ type: "user_message", text: "still here after reload", source: "typed" }));
  const reloadListenResult = await reloadListenPromise;
  check(reloadListenResult.includes("still here after reload"), `reconnect within grace keeps session alive (${reloadListenResult})`);

  // 2. Multi-tab: closing one of two tabs does not close session
  wsClient3 = await connectAndWaitSnapshot(clientWsUrl);
  const multiListenPromise = call1("listen", { timeout_seconds: 10 });
  await sleep(50);
  wsClient3.close();
  await sleep(400);
  wsClient2.send(JSON.stringify({ type: "user_message", text: "second tab still open", source: "typed" }));
  const multiListenResult = await multiListenPromise;
  check(multiListenResult.includes("second tab still open"), `closing one of two tabs keeps session alive (${multiListenResult})`);

  // 3. Relay tab close ends listen() promptly
  const closeListenPromise = call1("listen", { timeout_seconds: 10 });
  const tClose0 = Date.now();
  await sleep(50);
  wsClient2.close();
  const closeListenResult = await closeListenPromise;
  const closeElapsed = Date.now() - tClose0;
  check(
    closeElapsed < 3000 &&
      closeListenResult.includes("closed the Skiss tab") &&
      closeListenResult.includes("Do not call say(), finish(), listen(), or open()"),
    `relay tab close ends listen() in ${closeElapsed}ms (${closeListenResult})`,
  );

  // 4. Subsequent listen() after close does not block
  const tRepeat0 = Date.now();
  const repeatListenResult = await call1("listen", { timeout_seconds: 10 });
  const repeatElapsed = Date.now() - tRepeat0;
  check(
    repeatElapsed < 500 && repeatListenResult.includes("closed the Skiss tab"),
    `repeated listen() after close returns immediately in ${repeatElapsed}ms`,
  );

  // Fallback to localhost when relay is unreachable, then upgrade to relay once available
  const t2 = new StdioClientTransport({
    command: "node",
    args: ["plugins/skiss/dist/server.mjs"],
    env: {
      ...process.env,
      SKISS_URL: "http://127.0.0.1:8790",
      SKISS_PORT: "3798",
      SKISS_NO_OPEN: "1",
      SKISS_NO_WATCH: "1",
      SKISS_CLOSE_GRACE_MS: "250",
    },
    stderr: "pipe",
  });
  client2 = new Client({ name: "relay-test-2", version: "0" });
  await client2.connect(t2);
  const fallbackText = (await client2.callTool({ name: "open", arguments: { title: "Fallback" } })).content[0].text;
  check(fallbackText.includes("http://localhost:3798/"), `unreachable relay falls back to localhost (${fallbackText.split("\n")[0]})`);

  // 5. Local mode tab close ends listen() promptly, then open reopens cleanly
  wsLocal = await connectAndWaitSnapshot("ws://127.0.0.1:3798/ws");
  const localListenPromise = client2.callTool({ name: "listen", arguments: { timeout_seconds: 10 } });
  const tLocal0 = Date.now();
  await sleep(50);
  wsLocal.close();
  const localListenResult = (await localListenPromise).content[0].text;
  const localElapsed = Date.now() - tLocal0;
  check(
    localElapsed < 3000 && localListenResult.includes("closed the Skiss tab"),
    `local mode tab close ends listen() in ${localElapsed}ms (${localListenResult})`,
  );

  cloud2 = createCloudServer();
  await new Promise((resolve) => cloud2.server.listen(8790, "127.0.0.1", resolve));
  const recoveredText = (await client2.callTool({ name: "open", arguments: { title: "Recovered", fresh: true } })).content[0].text;
  check(
    /http:\/\/127\.0\.0\.1:8790\/s\/[A-Za-z0-9_-]+#[A-Za-z0-9]+/.test(recoveredText),
    `fresh open upgrades from localhost fallback to relay (${recoveredText.split("\n")[0]})`,
  );

  // 6. Runtime mode switching between local and cloud (with optional custom url)
  const switchedLocalText = (await client2.callTool({ name: "open", arguments: { title: "Switch Local", fresh: true, mode: "local" } })).content[0].text;
  check(
    switchedLocalText.includes("http://localhost:3798/"),
    `open(mode: "local") switches back to localhost (${switchedLocalText.split("\n")[0]})`,
  );

  const switchedCloudText = (await client2.callTool({ name: "open", arguments: { title: "Switch Cloud", fresh: true, mode: "cloud", url: BASE } })).content[0].text;
  check(
    /http:\/\/127\.0\.0\.1:8789\/s\/[A-Za-z0-9_-]+#[A-Za-z0-9]+/.test(switchedCloudText),
    `open(mode: "cloud", url) switches to target relay (${switchedCloudText.split("\n")[0]})`,
  );

  // 7. Default mode without env vars opens localhost
  const defaultEnv = { ...process.env, SKISS_NO_OPEN: "1", SKISS_NO_WATCH: "1" };
  delete defaultEnv.SKISS_URL;
  delete defaultEnv.SKISS_LOCAL;
  delete defaultEnv.WHITEBOARD_LOCAL;
  delete defaultEnv.SKISS_CLOUD;
  delete defaultEnv.SKISS_PORT;
  delete defaultEnv.WHITEBOARD_PORT;
  const tDefault = new StdioClientTransport({
    command: "node",
    args: ["plugins/skiss/dist/server.mjs"],
    env: defaultEnv,
    stderr: "pipe",
  });
  clientDefault = new Client({ name: "relay-test-default", version: "0" });
  await clientDefault.connect(tDefault);
  const defaultOpenText = (await clientDefault.callTool({ name: "open", arguments: { title: "Default Local", fresh: true } })).content[0].text;
  check(
    /http:\/\/localhost:\d+\//.test(defaultOpenText),
    `default mode without env vars opens localhost (${defaultOpenText.split("\n")[0]})`,
  );
} finally {
  try { wsClient?.close(); } catch { /* ignore */ }
  try { wsClient2?.close(); } catch { /* ignore */ }
  try { wsClient3?.close(); } catch { /* ignore */ }
  try { wsLocal?.close(); } catch { /* ignore */ }
  try { wsBadToken?.close(); } catch { /* ignore */ }
  try { wsMissing?.close(); } catch { /* ignore */ }
  try { await client1?.close(); } catch { /* ignore */ }
  try { await client2?.close(); } catch { /* ignore */ }
  try { await clientDefault?.close(); } catch { /* ignore */ }
  try { await cloud2?.close(); } catch { /* ignore */ }
  try { cloud.kill("SIGTERM"); } catch { /* ignore */ }
}

console.log("failures:", failures);
process.exit(failures ? 1 : 0);
