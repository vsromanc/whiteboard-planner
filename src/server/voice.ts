// Cloud speech for the board page: speech-to-text and text-to-speech through
// ElevenLabs, OpenAI or Deepgram. API keys stay on this machine, in
// ~/.config/whiteboard/voice.json (or environment variables), and only this
// local server talks to the providers. The page never sees a key.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import type http from "node:http";
import type { ElevenVoice, HttpError, SttMode, TtsMode, VoiceProvider, VoiceStatus } from "../shared/types.js";

const CONFIG_FILE = process.env.WHITEBOARD_VOICE_CONFIG || path.join(os.homedir(), ".config", "whiteboard", "voice.json");
const ENV_KEYS: Record<VoiceProvider, string> = {
  elevenlabs: "ELEVENLABS_API_KEY",
  openai: "OPENAI_API_KEY",
  deepgram: "DEEPGRAM_API_KEY",
};
export const PROVIDERS = Object.keys(ENV_KEYS) as VoiceProvider[];
const isHosted = (): boolean => process.env.SKISS_HOSTED === "1";

// Speech-to-text knows these words better when we tell it to expect them.
const TECH_TERMS = [
  "URL", "API", "REST", "gRPC", "HTTP", "HTTPS", "WebSocket", "JSON", "CDN", "DNS", "S3", "SQL", "NoSQL",
  "Postgres", "MySQL", "Redis", "Kafka", "RabbitMQ", "SQS", "DynamoDB", "Cassandra", "MongoDB", "Elasticsearch",
  "Kubernetes", "Docker", "Lambda", "load balancer", "cache", "queue", "shard", "replica", "microservice",
  "OAuth", "JWT", "SDK", "CLI", "UI", "latency", "throughput", "QPS", "idempotent", "webhook", "cron",
];

const OPENAI_VOICES = ["ash", "coral", "ballad", "sage", "verse", "alloy", "echo", "shimmer", "nova", "onyx", "fable"];
const DEFAULT_ELEVEN_VOICE = "JBFqnCBsd6RMkjVDRZzb"; // "George", a warm, natural male voice from the default library

interface VoiceConfig {
  keys?: Partial<Record<VoiceProvider, string>>;
  elevenlabs_voice?: string;
}

function readConfig(): VoiceConfig {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")) as VoiceConfig;
  } catch {
    return {};
  }
}

function writeConfig(cfg: VoiceConfig): void {
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true, mode: 0o700 });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
  try { fs.chmodSync(CONFIG_FILE, 0o600); } catch { /* ignore */ }
}

// For headless tests: pretend every provider works, with a beep for speech.
const MOCK = !!process.env.WHITEBOARD_VOICE_MOCK;

function mockWav(text: string): Buffer {
  const rate = 16000;
  const secs = Math.min(6, 0.4 + text.length / 16);
  const n = Math.round(rate * secs);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(i / 8) * 600), 44 + i * 2);
  return buf;
}

function keyFor(provider: VoiceProvider): string {
  if (MOCK) return "mock";
  if (isHosted()) return process.env[ENV_KEYS[provider]] || "";
  return process.env[ENV_KEYS[provider]] || readConfig().keys?.[provider] || "";
}

function hostedForbidden(): HttpError {
  const e: HttpError = new Error("Voice keys are managed by Skiss.");
  e.status = 403;
  return e;
}

export interface VoiceStatusOptions {
  defaultTts?: string;
  defaultStt?: string;
  elevenVoice?: string | null;
}

export function voiceStatus(opts: VoiceStatusOptions = {}): VoiceStatus {
  const hosted = isHosted();
  const cfg = hosted ? {} : readConfig();
  const keys = Object.fromEntries(PROVIDERS.map((p) => [p, !!keyFor(p)])) as Record<VoiceProvider, boolean>;
  const fromEnv = Object.fromEntries(PROVIDERS.map((p) => [p, !!process.env[ENV_KEYS[p]]])) as Record<VoiceProvider, boolean>;
  const reqTts = opts.defaultTts || process.env.SKISS_DEFAULT_TTS || "";
  const reqStt = opts.defaultStt || process.env.SKISS_DEFAULT_STT || "";
  const defaultTts: TtsMode = keys.elevenlabs ? "elevenlabs" : keys.openai ? "openai" : "browser";
  const defaultStt: SttMode = keys.elevenlabs ? "elevenlabs" : keys.openai ? "openai" : keys.deepgram ? "deepgram" : "browser";
  const tts: TtsMode =
    reqTts === "browser" || ((reqTts === "elevenlabs" || reqTts === "openai") && keys[reqTts])
      ? (reqTts as TtsMode)
      : defaultTts;
  const stt: SttMode =
    reqStt === "browser" || (PROVIDERS.includes(reqStt as VoiceProvider) && keys[reqStt as VoiceProvider])
      ? (reqStt as SttMode)
      : defaultStt;
  const out: VoiceStatus = {
    keys,
    fromEnv,
    // What the page uses unless the person picked something else.
    tts,
    stt,
    voices: { openai: OPENAI_VOICES },
    elevenVoice: opts.elevenVoice || cfg.elevenlabs_voice || DEFAULT_ELEVEN_VOICE,
  };
  if (hosted) out.hosted = true;
  else out.configFile = CONFIG_FILE.replace(os.homedir(), "~");
  return out;
}

export function saveKey(provider: string, key: string): void {
  if (isHosted()) throw hostedForbidden();
  if (!PROVIDERS.includes(provider as VoiceProvider)) throw new Error(`Unknown provider ${provider}`);
  const p = provider as VoiceProvider;
  const cfg = readConfig();
  cfg.keys = { ...(cfg.keys || {}) };
  if (key) cfg.keys[p] = key.trim();
  else delete cfg.keys[p];
  writeConfig(cfg);
}

async function providerError(res: Response, provider: string): Promise<HttpError> {
  let detail = "";
  try { detail = (await res.text()).slice(0, 300); } catch { /* ignore */ }
  const e: HttpError = new Error(`${provider} said ${res.status}${detail ? `: ${detail}` : ""}`);
  e.status = res.status;
  return e;
}

// Check a key with a cheap call before saving it.
export async function testKey(provider: string, key: string): Promise<void> {
  const k = key.trim();
  let res: Response;
  if (MOCK) return;
  if (provider === "elevenlabs") res = await fetch("https://api.elevenlabs.io/v1/models", { headers: { "xi-api-key": k } });
  else if (provider === "openai") res = await fetch("https://api.openai.com/v1/models", { headers: { authorization: `Bearer ${k}` } });
  else if (provider === "deepgram") res = await fetch("https://api.deepgram.com/v1/projects", { headers: { authorization: `Token ${k}` } });
  else throw new Error("Unknown provider");
  // A key restricted to speech only may not list models; anything but "unauthorized" is good enough.
  if (res.status === 401) throw await providerError(res, provider);
}

interface ElevenApiVoice {
  voice_id: string;
  name: string;
  labels?: {
    accent?: string;
    gender?: string;
    description?: string;
    descriptive?: string;
  };
}

export async function listElevenVoices(): Promise<ElevenVoice[]> {
  const key = keyFor("elevenlabs");
  if (!key) return [];
  const res = await fetch("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": key } });
  if (!res.ok) throw await providerError(res, "elevenlabs");
  const data = (await res.json()) as { voices?: ElevenApiVoice[] };
  return (data.voices || []).map((v) => ({
    id: v.voice_id,
    name: v.name,
    desc: [v.labels?.accent, v.labels?.gender, v.labels?.description || v.labels?.descriptive].filter(Boolean).join(", "),
  }));
}

export function setElevenVoice(id: string): void {
  if (isHosted()) throw hostedForbidden();
  const cfg = readConfig();
  cfg.elevenlabs_voice = id;
  writeConfig(cfg);
}

// ---- text-to-speech ---------------------------------------------------------
// The page asks for a sentence as soon as it arrives, so the audio is fetched
// while earlier speech and drawing are still playing. The audio element then
// streams it from /api/tts/<id>, getting bytes as they come in.

interface Clip {
  chunks: Buffer[];
  done: boolean;
  error: Error | null;
  listeners: Set<() => void>;
  at: number;
  mime: string;
}

export interface TtsOptions {
  voice?: string;
  model?: string;
  previous?: string;
  rate?: number;
}

const clips = new Map<string, Clip>();

function sweepClips(): void {
  const old = Date.now() - 5 * 60 * 1000;
  for (const [id, c] of clips) if (c.at < old) clips.delete(id);
}

async function ttsFetch(provider: VoiceProvider, text: string, opts: TtsOptions): Promise<Response> {
  if (MOCK) return new Response(new Uint8Array(mockWav(text)), { headers: { "content-type": "audio/wav" } });
  if (provider === "elevenlabs") {
    const voice = opts.voice || (isHosted() ? DEFAULT_ELEVEN_VOICE : readConfig().elevenlabs_voice || DEFAULT_ELEVEN_VOICE);
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/stream?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": keyFor("elevenlabs"), "content-type": "application/json", accept: "audio/mpeg" },
      body: JSON.stringify({
        text,
        model_id: opts.model || "eleven_flash_v2_5",
        voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true, speed: opts.rate || 1.0 },
        // Earlier sentences help it keep the same tone across a turn.
        ...(opts.previous ? { previous_text: opts.previous.slice(-300) } : {}),
      }),
    });
    if (!res.ok) throw await providerError(res, "elevenlabs");
    return res;
  }
  if (provider === "openai") {
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { authorization: `Bearer ${keyFor("openai")}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: opts.model || "gpt-4o-mini-tts",
        voice: opts.voice && OPENAI_VOICES.includes(opts.voice) ? opts.voice : "ash",
        input: text,
        response_format: "mp3",
        instructions:
          "You are a friendly senior engineer thinking out loud at a whiteboard with a colleague. " +
          "Speak casually and warmly at a relaxed conversational pace, with natural pauses, like a real person, not an announcer.",
      }),
    });
    if (!res.ok) throw await providerError(res, "openai");
    return res;
  }
  throw new Error(`No text-to-speech for ${provider}`);
}

export function prepareClip(provider: string, text: string, opts: TtsOptions = {}): string {
  sweepClips();
  if (!PROVIDERS.includes(provider as VoiceProvider)) throw new Error(`No text-to-speech for ${provider}`);
  const p = provider as VoiceProvider;
  if (!keyFor(p)) throw new Error(`No ${p} key saved`);
  const id = crypto.randomBytes(12).toString("hex");
  const clip: Clip = { chunks: [], done: false, error: null, listeners: new Set(), at: Date.now(), mime: "audio/mpeg" };
  clips.set(id, clip);
  const notify = (): void => { for (const l of clip.listeners) l(); };
  void (async () => {
    try {
      const res = await ttsFetch(p, text, opts);
      clip.mime = res.headers.get("content-type") || "audio/mpeg";
      if (!res.body) throw new Error("Empty response body");
      for await (const chunk of res.body) {
        clip.chunks.push(Buffer.from(chunk));
        notify();
      }
    } catch (err) {
      clip.error = err instanceof Error ? err : new Error(String(err));
    }
    clip.done = true;
    notify();
  })();
  return id;
}

// Wait until the first audio arrives (or it failed), so the page can fall
// back to the browser voice before it starts speaking.
export function clipReady(id: string): Promise<{ ok: true; error?: undefined } | { ok?: undefined; error: string }> {
  const clip = clips.get(id);
  if (!clip) return Promise.resolve({ error: "gone" });
  return new Promise((resolve) => {
    const check = (): void => {
      if (clip.error) {
        clip.listeners.delete(check);
        resolve({ error: clip.error.message });
      } else if (clip.chunks.length || clip.done) {
        clip.listeners.delete(check);
        resolve({ ok: true });
      }
    };
    clip.listeners.add(check);
    check();
  });
}

export function streamClip(id: string, res: http.ServerResponse): void {
  const clip = clips.get(id);
  if (!clip) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": clip.mime, "cache-control": "no-store" });
  let sent = 0;
  const pump = (): void => {
    while (sent < clip.chunks.length) res.write(clip.chunks[sent++]);
    if (clip.done) { clip.listeners.delete(pump); res.end(); }
  };
  clip.listeners.add(pump);
  res.on("close", () => clip.listeners.delete(pump));
  pump();
}

// ---- speech-to-text ---------------------------------------------------------

function hintTerms(hints?: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of [...(hints || []), ...TECH_TERMS]) {
    const term = String(t).replace(/\s+/g, " ").trim();
    if (!term || term.length > 40 || term.split(" ").length > 4) continue;
    const k = term.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(term);
  }
  return out.slice(0, 80);
}

export interface TranscribeOptions {
  hints?: string[];
  title?: string;
  lang?: string;
}

export async function transcribe(
  provider: string | null,
  audio: Buffer,
  mime: string,
  { hints, title, lang }: TranscribeOptions = {},
): Promise<string> {
  if (!provider || !PROVIDERS.includes(provider as VoiceProvider)) {
    throw new Error(`No speech-to-text for ${provider}`);
  }
  const p = provider as VoiceProvider;
  const key = keyFor(p);
  if (!key) throw new Error(`No ${p} key saved`);
  const terms = hintTerms(hints);
  if (MOCK) return `mock transcript of ${audio.length} bytes`;
  const ext = mime.includes("wav") ? "wav" : mime.includes("mp4") ? "mp4" : mime.includes("ogg") ? "ogg" : "webm";
  const file = new Blob([new Uint8Array(audio)], { type: mime });
  const language = (lang || "").split("-")[0] || undefined;

  if (p === "elevenlabs") {
    const attempt = async (model: string, withTerms: boolean): Promise<Response> => {
      const form = new FormData();
      form.append("model_id", model);
      form.append("file", file, `speech.${ext}`);
      form.append("tag_audio_events", "false");
      if (language) form.append("language_code", language);
      if (withTerms) for (const t of terms) form.append("keyterms", t);
      return fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: form });
    };
    // Newest model first; older accounts or plans may only have scribe_v1.
    let res = await attempt("scribe_v2", true);
    if (res.status === 400 || res.status === 422) res = await attempt("scribe_v2", false);
    if (res.status === 400 || res.status === 422) res = await attempt("scribe_v1", false);
    if (!res.ok) throw await providerError(res, "elevenlabs");
    const data = (await res.json()) as { text?: string };
    return (data.text || "").trim();
  }

  if (p === "openai") {
    const form = new FormData();
    form.append("model", "gpt-4o-transcribe");
    form.append("file", file, `speech.${ext}`);
    if (language) form.append("language", language);
    form.append(
      "prompt",
      `A software engineer talking through a system design at a whiteboard${title ? `, about "${title}"` : ""}. ` +
        `Terms that may come up: ${terms.join(", ")}.`,
    );
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form });
    if (!res.ok) throw await providerError(res, "openai");
    const data = (await res.json()) as { text?: string };
    return (data.text || "").trim();
  }

  if (p === "deepgram") {
    const q = new URLSearchParams({ model: "nova-3", smart_format: "true", punctuate: "true" });
    if (language) q.set("language", language);
    for (const t of terms.slice(0, 50)) q.append("keyterm", t);
    const res = await fetch(`https://api.deepgram.com/v1/listen?${q}`, {
      method: "POST",
      headers: { authorization: `Token ${key}`, "content-type": mime },
      body: new Uint8Array(audio),
    });
    if (!res.ok) throw await providerError(res, "deepgram");
    const data = (await res.json()) as { results?: { channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> } };
    return (data.results?.channels?.[0]?.alternatives?.[0]?.transcript || "").trim();
  }

  throw new Error(`No speech-to-text for ${provider}`);
}
