// Tests the voice path end to end with mock speech providers (no keys, no cost):
// say() returns once speech starts, drawing runs while Claude talks, push-to-talk
// goes through cloud speech-to-text, talking over Claude cuts it off, keys are
// saved privately, and other sites can't use the speech endpoints.
// Usage: node scripts/voice-test.mjs <screenshot dir>
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

const out = process.argv[2] || ".";
const cfg = path.join(out, "voice.json");
fs.rmSync(cfg, { force: true });
const FIRST_PORT = 3850 + Math.floor(Math.random() * 100);
let PORT = FIRST_PORT;
const transport = new StdioClientTransport({
  command: "node",
  args: ["plugins/whiteboard/dist/server.mjs"],
  env: { ...process.env, WHITEBOARD_NO_OPEN: "1", WHITEBOARD_PORT: String(FIRST_PORT), WHITEBOARD_VOICE_MOCK: "1", WHITEBOARD_VOICE_CONFIG: cfg },
  stderr: "inherit",
});
const client = new Client({ name: "voice-test", version: "0" });
await client.connect(transport);
let failures = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures++; };
const call = async (name, args = {}) => {
  const t0 = Date.now();
  const r = await client.callTool({ name, arguments: args });
  const ms = Date.now() - t0;
  console.log(`  ${name} -> ${r.content[0].text.split("\n")[0]} (${ms} ms)`);
  return { text: r.content[0].text, ms };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const opened = call("open_board", { title: "Voice test", fresh: true });
// The server picks the next free port if the first is taken; wait for its log line.
const browser = await chromium.launch({
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
const ctx = await browser.newContext({ viewport: { width: 1400, height: 850 }, permissions: ["microphone"] });
await ctx.addInitScript(() => {
  // No browser recognizer here, so cloud speech-to-text must do the work.
  delete window.SpeechRecognition;
  delete window.webkitSpeechRecognition;
  localStorage.setItem("wb-tts", "auto");
  localStorage.setItem("wb-stt", "auto");
});
const page = await ctx.newPage();
page.on("console", (m) => m.type() === "error" && console.log("PAGE:", m.text()));
for (let i = 0; i < 50; i++) {
  const ok = await fetch(`http://localhost:${PORT}/`).then((r) => r.ok, () => false);
  if (ok) break;
  await sleep(100);
  if (i % 10 === 9) PORT++;
}
await page.goto(`http://localhost:${PORT}/`);
await opened;
await page.waitForFunction(() => document.querySelector(".settingsbtn")?.getAttribute("data-voice") === "elevenlabs");
check(true, "page picks ElevenLabs when a key is available");

// 1. say() returns as soon as the voice starts, not when it ends.
const long = "So the browser hits an API first, and the API looks the short code up in a table.";
const s1 = await call("say", { text: long });
check(s1.ms < 2500 && /Saying/.test(s1.text), `say returns once speaking starts (${s1.ms} ms)`);
const playing = await page.evaluate(() => [...document.querySelectorAll("audio")].length >= 0);
void playing;
// 2. Drawing happens while the voice is still going.
const drawn = call("add_component", { id: "api", label: "API service", importance: "core" });
await sleep(400);
const st = await page.textContent(".status");
check(/drawing and talking|talking/.test(st), `status while drawing over speech: "${st}"`);
await page.screenshot({ path: `${out}/voice-1-drawing-while-talking.png` });
await drawn;
// 3. The next say waits for the first sentence to finish.
const s2 = await call("say", { text: "Where should the links live?" });
check(s2.ms > 300, `second say waited for the first to finish (${s2.ms} ms)`);

// 4. Push-to-talk through cloud speech-to-text.
const heard = call("listen", { timeout_seconds: 12 });
await page.waitForFunction(() => /Your turn/.test(document.querySelector(".status").textContent), null, { timeout: 15000 });
await page.mouse.click(300, 300);
await page.keyboard.down("Space");
await sleep(1500);
console.log("  while holding Space:", await page.textContent(".status"), "|", await page.textContent(".hint"));
await page.keyboard.up("Space");
await sleep(600);
console.log("  after release:", await page.textContent(".status"), "|", await page.textContent(".hint"));
const h = await heard;
check(/User \(spoke\): mock transcript of \d+ bytes/.test(h.text), "push-to-talk goes through cloud STT");

// 5. Talking over Claude cuts it off.
const s3 = await call("say", { text: "Okay, so for storage we have a few options, and each of them has a pretty different cost profile." });
await sleep(300);
await page.keyboard.down("Space");
await sleep(200);
const afterCut = await call("add_component", { id: "db", label: "Links table", kind: "database" });
check(/talking over you|cut in/.test(afterCut.text), "next tool call tells Claude the user cut in");
const s4 = await call("say", { text: "This sentence should not be spoken." });
check(/Not said/.test(s4.text), "say is refused until Claude listens");
const heard2 = call("listen", { timeout_seconds: 30 });
await sleep(900);
await page.keyboard.up("Space");
check(/spoke/.test((await heard2).text), "the cut-in speech reaches listen()");
void s3;

// 6. Keys: saved privately, readable status, other sites refused.
const saved = await page.evaluate(async () => {
  const r = await fetch("/api/voice/key", { method: "POST", headers: { "x-wb": "1", "content-type": "application/json" }, body: JSON.stringify({ provider: "deepgram", key: "test-key-123" }) });
  return r.status;
});
check(saved === 200 && fs.existsSync(cfg), "key saved");
check((fs.statSync(cfg).mode & 0o777) === 0o600, "key file is private (600)");
const noHeader = await fetch(`http://localhost:${PORT}/api/voice`);
check(noHeader.status === 403, "speech API refuses requests without the page's header");
const evil = await fetch(`http://localhost:${PORT}/api/tts`, { method: "POST", headers: { origin: "https://evil.example", "x-wb": "1", "content-type": "application/json" }, body: "{}" });
check(evil.status === 403, "speech API refuses other sites");

// 7. Settings modal renders.
await page.click(".settingsbtn");
await page.waitForSelector(".settings-modal");
await page.screenshot({ path: `${out}/voice-2-settings.png` });

await browser.close();
await client.close();
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
