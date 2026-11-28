// Round trip against the real speech provider with the key saved on this
// machine: Claude's voice says a sentence, speech-to-text hears it back, and
// we time both. Costs a few cents of credits. Saves the audio to <dir>.
// Usage: node scripts/voice-live.mjs <dir> [provider]
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import fs from "node:fs";

const out = process.argv[2] || ".";
const provider = process.argv[3] || "elevenlabs";
const port = 3900 + Math.floor(Math.random() * 50);
const transport = new StdioClientTransport({
  command: "node",
  args: ["plugins/whiteboard/dist/server.mjs"],
  env: { ...process.env, WHITEBOARD_NO_OPEN: "1", WHITEBOARD_PORT: String(port) },
  stderr: "inherit",
});
const client = new Client({ name: "voice-live", version: "0" });
await client.connect(transport);
const opened = await client.callTool({ name: "open_board", arguments: { title: "Voice live test" } });
const base = opened.content[0].text.match(/http:\/\/localhost:\d+\//)[0];
const H = { "x-wb": "1" };

const status = await (await fetch(`${base}api/voice`, { headers: H })).json();
console.log("keys:", JSON.stringify(status.keys), "tts:", status.tts, "stt:", status.stt);
if (!status.keys[provider]) { console.log(`No ${provider} key saved.`); process.exit(2); }

const sentences = [
  "So every URL, like a pattern, gets a short code, and we store it in Postgres.",
  "Hmm, let me think about the write path. Kafka might be overkill here.",
];
let ok = true;
for (const [i, text] of sentences.entries()) {
  const t0 = Date.now();
  const r = await fetch(`${base}api/tts`, { method: "POST", headers: { ...H, "content-type": "application/json" }, body: JSON.stringify({ provider, text }) });
  const j = await r.json();
  if (!r.ok) { console.log("TTS failed:", j.error); ok = false; continue; }
  const firstByte = Date.now() - t0;
  const audio = Buffer.from(await (await fetch(`${base}${j.url.slice(1)}`)).arrayBuffer());
  const total = Date.now() - t0;
  fs.writeFileSync(`${out}/say-${i + 1}.mp3`, audio);
  console.log(`TTS ${i + 1}: first audio ${firstByte} ms, whole clip ${total} ms, ${audio.length} bytes`);

  const t1 = Date.now();
  const meta = JSON.stringify({ hints: ["URL", "short code", "Postgres"], title: "URL shortener", lang: "en-US" });
  const s = await fetch(`${base}api/stt?provider=${provider}&meta=${encodeURIComponent(meta)}`, { method: "POST", headers: { ...H, "content-type": "audio/mpeg" }, body: audio });
  const sj = await s.json();
  if (!s.ok) { console.log("STT failed:", sj.error); ok = false; continue; }
  console.log(`STT ${i + 1}: ${Date.now() - t1} ms -> "${sj.text}"`);
}
await client.close();
process.exit(ok ? 0 : 1);
