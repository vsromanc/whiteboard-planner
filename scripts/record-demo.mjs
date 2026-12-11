// Records an up-to-date animated GIF of Skiss (live pen drawing, Annotate mode
// hand-drawn markup + prompt, and the assistant adapting the diagram).
//
// Usage: node scripts/record-demo.mjs [--keyframes <dir>] [--out docs/demo.gif]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import WebSocket from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const VIEWPORT_W = 1280;
const VIEWPORT_H = 776;
const GIF_W = 900;
const GIF_H = 546;
const PORT = 3799;

const args = process.argv.slice(2);
const argVal = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};
const outGif = path.resolve(argVal("--out") || "docs/demo.gif");
const keyframesDir = argVal("--keyframes") ? path.resolve(argVal("--keyframes")) : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const pwCache = path.join(os.homedir(), "Library/Caches/ms-playwright");
  if (fs.existsSync(pwCache)) {
    const dirs = fs.readdirSync(pwCache)
      .filter((d) => d.startsWith("chromium-"))
      .sort()
      .reverse();
    for (const d of dirs) {
      const candidate = path.join(
        pwCache,
        d,
        "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
      );
      if (fs.existsSync(candidate)) return candidate;
      const x64 = path.join(
        pwCache,
        d,
        "chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
      );
      if (fs.existsSync(x64)) return x64;
    }
  }
  const sysChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (fs.existsSync(sysChrome)) return sysChrome;
  throw new Error("Could not find Chrome/Chromium binary. Set CHROME_PATH.");
}

async function launchChrome(userDataDir) {
  const bin = findChrome();
  const proc = spawn(
    bin,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--window-size=${VIEWPORT_W},${VIEWPORT_H}`,
      "--force-device-scale-factor=1",
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = "";
    const timer = setTimeout(() => reject(new Error(`Chrome DevTools timeout: ${stderr}`)), 15000);
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}): ${stderr}`));
    });
  });

  const base = wsUrl.replace(/^ws:/, "http:").replace(/\/devtools\/browser\/.*$/, "");
  const targets = await (await fetch(`${base}/json/list`)).json();
  let pageTarget = targets.find((t) => t.type === "page");
  if (!pageTarget) {
    pageTarget = await (await fetch(`${base}/json/new?about:blank`, { method: "PUT" })).json();
  }
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });

  let nextId = 0;
  const inflight = new Map();
  ws.on("message", (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.id && inflight.has(msg.id)) {
      const { resolve, reject } = inflight.get(msg.id);
      inflight.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
      else resolve(msg.result);
    }
  });

  const cdp = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      inflight.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const evalJs = async (expression) => {
    const res = await cdp("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Page eval error: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  };

  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: VIEWPORT_W,
    height: VIEWPORT_H,
    deviceScaleFactor: 1,
    mobile: false,
  });

  return {
    cdp,
    evalJs,
    close: async () => {
      try { ws.close(); } catch { /* ignore */ }
      try { proc.kill("SIGKILL"); } catch { /* ignore */ }
    },
  };
}

function assembleGif(frameMetaPath, outPath) {
  const swiftSrc = `
import AppKit
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
let metaPath = args[1]
let outPath = args[2]
let targetW = Int(args[3])!
let targetH = Int(args[4])!

struct FrameMeta: Decodable {
  let path: String
  let delay: Double
}

let metaData = try Data(contentsOf: URL(fileURLWithPath: metaPath))
let frames = try JSONDecoder().decode([FrameMeta].self, from: metaData)
if frames.isEmpty { fatalError("No frames to encode") }

let outUrl = URL(fileURLWithPath: outPath) as CFURL
guard let dest = CGImageDestinationCreateWithURL(outUrl, UTType.gif.identifier as CFString, frames.count, nil) else {
  fatalError("Failed to create GIF destination")
}

let fileProps: [CFString: Any] = [
  kCGImagePropertyGIFDictionary: [
    kCGImagePropertyGIFLoopCount: 0
  ]
]
CGImageDestinationSetProperties(dest, fileProps as CFDictionary)

let colorSpace = CGColorSpaceCreateDeviceRGB()
let bitmapInfo = CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue

for f in frames {
  guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: f.path) as CFURL, nil),
        let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
    continue
  }
  guard let ctx = CGContext(
    data: nil,
    width: targetW,
    height: targetH,
    bitsPerComponent: 8,
    bytesPerRow: targetW * 4,
    space: colorSpace,
    bitmapInfo: bitmapInfo
  ) else {
    fatalError("Failed to create CGContext")
  }
  ctx.interpolationQuality = .high
  ctx.draw(cg, in: CGRect(x: 0, y: 0, width: targetW, height: targetH))
  guard let scaled = ctx.makeImage() else { continue }
  let frameProps: [CFString: Any] = [
    kCGImagePropertyGIFDictionary: [
      kCGImagePropertyGIFDelayTime: f.delay,
      kCGImagePropertyGIFUnclampedDelayTime: f.delay,
    ]
  ]
  CGImageDestinationAddImage(dest, scaled, frameProps as CFDictionary)
}

if !CGImageDestinationFinalize(dest) {
  fatalError("Failed to finalize GIF")
}
`;
  const swiftFile = path.join(path.dirname(frameMetaPath), "make_gif.swift");
  fs.writeFileSync(swiftFile, swiftSrc);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  execFileSync("swift", [swiftFile, frameMetaPath, outPath, String(GIF_W), String(GIF_H)], {
    stdio: "inherit",
  });
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "skiss-demo-"));
const userDataDir = path.join(tmpDir, "chrome-profile");
const framesDir = path.join(tmpDir, "frames");
fs.mkdirSync(framesDir, { recursive: true });
if (keyframesDir) fs.mkdirSync(keyframesDir, { recursive: true });

let chrome;
let client;

try {
  const transport = new StdioClientTransport({
    command: "node",
    args: ["plugins/skiss/dist/server.mjs"],
    env: {
      ...process.env,
      SKISS_NO_OPEN: "1",
      SKISS_LOCAL: "1",
      SKISS_PORT: String(PORT),
      SKISS_HOST: "Assistant",
      SKISS_SINGLE_TOOL: "0",
    },
    stderr: "inherit",
  });

  client = new Client({ name: "record-demo", version: "0.1.0" });
  await client.connect(transport);

  const call = async (name, toolArgs = {}) => {
    const r = await client.callTool({ name, arguments: toolArgs });
    const txt = r.content?.[0]?.text || "";
    if (r.isError) throw new Error(`Tool ${name} failed: ${txt}`);
    return txt;
  };

  chrome = await launchChrome(userDataDir);
  const { cdp, evalJs } = chrome;

  // Configure demo settings & subtle visual cursor before page scripts execute.
  await cdp("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      try {
        localStorage.setItem("wb-tts", "off");
        localStorage.setItem("wb-speed", "2");
        localStorage.setItem("wb-theme", "light");
      } catch {}
      window.addEventListener("DOMContentLoaded", () => {
        const dot = document.createElement("div");
        dot.id = "skiss-demo-cursor";
        dot.style.cssText = [
          "position:fixed",
          "left:0",
          "top:0",
          "width:14px",
          "height:14px",
          "margin:-7px 0 0 -7px",
          "border-radius:50%",
          "background:rgba(224,49,49,0.85)",
          "border:2px solid #ffffff",
          "box-shadow:0 2px 6px rgba(0,0,0,0.28)",
          "pointer-events:none",
          "z-index:99999",
          "opacity:0",
          "transition:transform 60ms ease-out",
        ].join(";");
        document.body.appendChild(dot);
        const move = (e) => {
          dot.style.opacity = "1";
          dot.style.left = e.clientX + "px";
          dot.style.top = e.clientY + "px";
        };
        window.addEventListener("mousemove", move, true);
        window.addEventListener("mousedown", (e) => {
          move(e);
          dot.style.transform = "scale(0.82)";
        }, true);
        window.addEventListener("mouseup", () => {
          dot.style.transform = "scale(1)";
        }, true);
      });
    `,
  });

  const opened = call("open", { fresh: true, project_dir: tmpDir });
  await sleep(300);
  await cdp("Page.navigate", { url: `http://localhost:${PORT}/` });
  await opened;

  // Wait until Excalidraw API & React UI are mounted.
  for (let i = 0; i < 40; i++) {
    const ready = await evalJs("Boolean(window.__wbApi && document.querySelector('.annotatebtn') && document.querySelector('.chat textarea'))");
    if (ready) break;
    await sleep(100);
  }
  await sleep(500);

  // Continuous serialized frame capture (~10 fps).
  const rawFrames = [];
  let recording = true;
  let lastB64 = "";
  const captureLoop = (async () => {
    let idx = 0;
    while (recording) {
      const t0 = Date.now();
      try {
        const { data } = await cdp("Page.captureScreenshot", { format: "png" });
        if (data !== lastB64 || rawFrames.length === 0) {
          const p = path.join(framesDir, `f-${String(++idx).padStart(4, "0")}.png`);
          fs.writeFileSync(p, Buffer.from(data, "base64"));
          rawFrames.push({ path: p, ts: t0 });
          lastB64 = data;
        }
      } catch {
        break;
      }
      const elapsed = Date.now() - t0;
      if (elapsed < 95) await sleep(95 - elapsed);
    }
  })();

  const saveKeyframe = async (name) => {
    if (!keyframesDir) return;
    const { data } = await cdp("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(keyframesDir, `${name}.png`), Buffer.from(data, "base64"));
  };

  const hideCursor = async () => {
    await evalJs(`(() => {
      const d = document.getElementById("skiss-demo-cursor");
      if (d) d.style.opacity = "0";
    })()`);
  };

  let curX = 640;
  let curY = 380;
  const moveMouse = async (tx, ty, steps = 12, stepMs = 18) => {
    const sx = curX;
    const sy = curY;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      curX = sx + (tx - sx) * ease;
      curY = sy + (ty - sy) * ease;
      await cdp("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: curX,
        y: curY,
        button: "none",
      });
      await sleep(stepMs);
    }
  };

  const clickAt = async (x, y) => {
    await moveMouse(x, y, 12, 16);
    await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await sleep(45);
    await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  };

  const rectOf = async (sel) =>
    evalJs(`(() => {
      const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null;
    })()`);

  // --- Act 0: User opens /skiss and starts speaking/typing ----------------
  const firstHeard = call("listen", { timeout_seconds: 30 });
  await sleep(600);
  await saveKeyframe("00-act0-open");

  const chatBox = await rectOf(".chat textarea");
  await clickAt(chatBox.x, chatBox.y);
  await hideCursor();
  const initialPrompt = "Let's design a URL shortener — fast redirects and Postgres for writes.";
  for (const ch of initialPrompt) {
    await cdp("Input.insertText", { text: ch });
    await sleep(22);
  }
  await sleep(250);
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  const act0Result = await firstHeard;
  console.log("act0 listen() received:\n" + act0Result);

  // --- Act 1: Live Pen Drawing --------------------------------------------
  await call("say", {
    text: "Let's start with the core path — Client hits the Shortener API, checks Redis first, and persists to Postgres.",
  });
  await call("draw", { id: "client", label: "Client", icon: "browser" });
  await call("draw", {
    id: "api",
    label: "Shortener API",
    importance: "core",
    connections: [{ from: "client", label: "POST / GET" }],
  });
  await call("draw", {
    id: "cache",
    label: "Redis Cache",
    icon: "cache",
    connections: [{ from: "api", label: "cache lookup" }],
  });
  await call("draw", {
    id: "db",
    label: "Postgres",
    icon: "database",
    connections: [{ from: "api", label: "read / write" }],
  });

  const heard = call("listen", { timeout_seconds: 30 });
  await sleep(650);
  await saveKeyframe("01-act1-initial");

  // --- Act 2: Annotate Mode Markup ----------------------------------------
  const annBtn = await rectOf(".annotatebtn");
  await clickAt(annBtn.x, annBtn.y);
  await sleep(250);

  // Measure target boxes in screen coords + ensure room below .annotate-bar.
  const bar = await rectOf(".annotate-bar");
  let targets = await evalJs(`(() => {
    const els = window.__wbApi.getSceneElements().filter((e) => !e.isDeleted);
    const s = window.__wbApi.getAppState();
    const z = s.zoom.value;
    const pick = ["wb:c:api", "wb:c:db"];
    const box = els.filter((e) => pick.includes(e.id));
    if (!box.length) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const e of box) {
      const sx1 = (e.x + s.scrollX) * z + s.offsetLeft;
      const sy1 = (e.y + s.scrollY) * z + s.offsetTop;
      const sx2 = (e.x + e.width + s.scrollX) * z + s.offsetLeft;
      const sy2 = (e.y + e.height + s.scrollY) * z + s.offsetTop;
      minX = Math.min(minX, sx1); minY = Math.min(minY, sy1);
      maxX = Math.max(maxX, sx2); maxY = Math.max(maxY, sy2);
    }
    return { minX, minY, maxX, maxY, scrollX: s.scrollX, scrollY: s.scrollY, z };
  })()`);

  // If the boxes sit too high (near .annotate-bar), nudge canvas slightly down.
  if (bar && targets && targets.minY - 34 < bar.bottom + 14) {
    const dyScreen = bar.bottom + 48 - targets.minY;
    const dyScene = dyScreen / targets.z;
    await evalJs(`(() => {
      const s = window.__wbApi.getAppState();
      window.__wbApi.updateScene({ appState: { scrollY: s.scrollY + ${dyScene} } });
    })()`);
    await sleep(160);
    targets = await evalJs(`(() => {
      const els = window.__wbApi.getSceneElements().filter((e) => !e.isDeleted);
      const s = window.__wbApi.getAppState();
      const z = s.zoom.value;
      const box = els.filter((e) => e.id === "wb:c:api" || e.id === "wb:c:db");
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const e of box) {
        const sx1 = (e.x + s.scrollX) * z + s.offsetLeft;
        const sy1 = (e.y + s.scrollY) * z + s.offsetTop;
        const sx2 = (e.x + e.width + s.scrollX) * z + s.offsetLeft;
        const sy2 = (e.y + e.height + s.scrollY) * z + s.offsetTop;
        minX = Math.min(minX, sx1); minY = Math.min(minY, sy1);
        maxX = Math.max(maxX, sx2); maxY = Math.max(maxY, sy2);
      }
      return { minX, minY, maxX, maxY };
    })()`);
  }

  // Draw a natural red hand-drawn loop around Shortener API + Postgres.
  const cx = (targets.minX + targets.maxX) / 2;
  const cy = (targets.minY + targets.maxY) / 2;
  const rx = (targets.maxX - targets.minX) / 2 + 26;
  const ry = (targets.maxY - targets.minY) / 2 + 24;
  const loopPts = [];
  const totalSteps = 34;
  for (let i = 0; i <= totalSteps; i++) {
    const a = -Math.PI * 0.65 + (i / totalSteps) * (Math.PI * 2 + 0.22);
    const wob = 1 + 0.025 * Math.sin(i * 0.9);
    loopPts.push([cx + Math.cos(a) * rx * wob, cy + Math.sin(a) * ry * wob]);
  }
  await moveMouse(loopPts[0][0], loopPts[0][1], 10, 16);
  await cdp("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: loopPts[0][0],
    y: loopPts[0][1],
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  for (let i = 1; i < loopPts.length; i++) {
    const [px, py] = loopPts[i];
    curX = px;
    curY = py;
    await cdp("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: px,
      y: py,
      button: "left",
      buttons: 1,
    });
    await sleep(24);
  }
  await cdp("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: curX,
    y: curY,
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
  await sleep(220);

  // Type the annotation prompt smoothly (hide cursor so it never covers text).
  const promptInput = await rectOf(".annotate-prompt");
  await clickAt(promptInput.x, promptInput.y);
  await hideCursor();
  const promptText = "Add rate limiting + async click analytics";
  for (const ch of promptText) {
    await cdp("Input.insertText", { text: ch });
    await sleep(28);
  }
  await sleep(750);
  await saveKeyframe("02-act2-annotating");

  // Click "Done & send"
  const sendBtn = await rectOf(".annotate-send");
  await clickAt(sendBtn.x, sendBtn.y);
  await hideCursor();
  const listenResult = await heard;
  console.log("listen() received:\n" + listenResult);
  await sleep(450);
  await saveKeyframe("03-act2-submitted");

  // --- Act 3: Assistant Adapts the Diagram --------------------------------
  await call("say", {
    text: "Got it — adding a Rate Limiter in front of writes and an async Kafka → Analytics pipeline.",
  });
  await call("draw", {
    id: "rl",
    label: "Rate Limiter",
    icon: "shield",
    place: { relative_to: "api", side: "above", align: "start", gap: 58 },
    connections: [{ to: "api", label: "rate limit" }],
  });
  await call("draw", {
    id: "analytics",
    label: "Kafka →\nAnalytics",
    icon: "queue",
    connections: [{ from: "api", label: "click event (async)" }],
  });

  // Return UI status to "Your turn" cleanly without waiting for user input.
  call("listen", { timeout_seconds: 10 }).catch(() => {});
  await sleep(2200);
  await saveKeyframe("04-act3-adapted");

  // Hide cursor dot slightly before stopping capture? Keep it at rest on last frame.
  recording = false;
  await captureLoop;

  // Build frame list with realistic per-frame delays.
  const endTs = Date.now();
  const frameMeta = rawFrames.map((f, i) => {
    const nextTs = i + 1 < rawFrames.length ? rawFrames[i + 1].ts : endTs;
    const rawDelay = (nextTs - f.ts) / 1000;
    const delay = Math.max(0.08, Math.min(2.4, Math.round(rawDelay * 100) / 100));
    return { path: f.path, delay };
  });

  const metaPath = path.join(tmpDir, "frames.json");
  fs.writeFileSync(metaPath, JSON.stringify(frameMeta, null, 2));
  assembleGif(metaPath, outGif);

  const stat = fs.statSync(outGif);
  console.log(`Recorded ${frameMeta.length} unique frames -> ${outGif} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
} finally {
  await chrome?.close().catch(() => {});
  await client?.close().catch(() => {});
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
