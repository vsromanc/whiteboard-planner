// Hosted Skiss server: serves the landing page, the Excalidraw board UI,
// a WebSocket relay between the user's browser and their local MCP server,
// and session-authenticated hosted voice (TTS/STT) with rate limits.

process.env.SKISS_HOSTED = "1";

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import WebSocket, { WebSocketServer, type RawData } from "ws";
import * as voice from "../server/voice.js";
import type {
  ElevenVoice,
  HttpError,
  RelayHostToCloudMessage,
  VoiceQuota,
} from "../shared/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

const envNum = (name: string, fallback: number): number => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
};

function safeEq(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function clientIp(req: http.IncomingMessage): string {
  const realIp = req.headers["x-real-ip"];
  if (typeof realIp === "string" && realIp.trim()) return realIp.trim();
  const fly = req.headers["fly-client-ip"];
  if (typeof fly === "string" && fly.trim()) return fly.trim();
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) return xff.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

function json(res: http.ServerResponse, status: number, obj: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(obj));
}

function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        const err: HttpError = new Error("Payload too large");
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function serveFile(res: http.ServerResponse, filePath: string, cacheControl: string, fallbackMime = "application/octet-stream"): void {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(filePath).toLowerCase()] || fallbackMime,
      "cache-control": cacheControl,
    });
    res.end(data);
  });
}

const utcDay = (): string => new Date().toISOString().slice(0, 10);

export interface CloudServerOptions {
  webRoot?: string;
  landingFile?: string;
  demoGif?: string;
}

interface AliveWebSocket extends WebSocket {
  isAlive?: boolean;
}

export interface Room {
  id: string;
  hostSecret: string;
  viewToken: string;
  hostWs: AliveWebSocket | null;
  clients: Map<string, AliveWebSocket>;
  clipIds: Set<string>;
  elevenVoice: string | null;
  usage: { ttsChars: number; sttReqs: number };
  createdAt: number;
  lastActiveAt: number;
  hostDisconnectedAt: number | null;
  ip: string;
}

interface IpUsage {
  ttsChars: number;
  sttReqs: number;
}

interface DailyUsage {
  day: string;
  globalTtsChars: number;
  globalSttReqs: number;
  byIp: Map<string, IpUsage>;
}

export interface CloudServerHandle {
  server: http.Server;
  rooms: Map<string, Room>;
  close: () => Promise<void>;
}

export function createCloudServer(opts: CloudServerOptions = {}): CloudServerHandle {
  const webRoot = path.resolve(opts.webRoot || process.env.SKISS_WEB_ROOT || path.join(repoRoot, "plugins/skiss/dist/web"));
  const defaultLanding = fs.existsSync(path.join(here, "landing.html"))
    ? path.join(here, "landing.html")
    : path.join(repoRoot, "src/cloud/landing.html");
  const landingFile = path.resolve(opts.landingFile || process.env.SKISS_LANDING_FILE || defaultLanding);
  const demoGif = path.resolve(opts.demoGif || process.env.SKISS_DEMO_GIF || path.join(repoRoot, "docs/demo.gif"));

  const limits = {
    maxSessionsPerIp: envNum("SKISS_MAX_SESSIONS_PER_IP", 10),
    maxTtsCharsPerSession: envNum("SKISS_MAX_TTS_CHARS_PER_SESSION", 40000),
    maxSttReqPerSession: envNum("SKISS_MAX_STT_REQ_PER_SESSION", 200),
    maxTtsCharsPerIpDay: envNum("SKISS_MAX_TTS_CHARS_PER_IP_DAY", 120000),
    maxSttReqPerIpDay: envNum("SKISS_MAX_STT_REQ_PER_IP_DAY", 500),
    maxDailyTtsChars: envNum("SKISS_MAX_DAILY_TTS_CHARS", 2000000),
    maxDailySttReq: envNum("SKISS_MAX_DAILY_STT_REQ", 5000),
  };

  let daily: DailyUsage = { day: utcDay(), globalTtsChars: 0, globalSttReqs: 0, byIp: new Map() };
  function getDaily(): DailyUsage {
    const today = utcDay();
    if (daily.day !== today) daily = { day: today, globalTtsChars: 0, globalSttReqs: 0, byIp: new Map() };
    return daily;
  }
  function getIpUsage(ip: string): IpUsage {
    const d = getDaily();
    let entry = d.byIp.get(ip);
    if (!entry) {
      entry = { ttsChars: 0, sttReqs: 0 };
      d.byIp.set(ip, entry);
    }
    return entry;
  }

  let elevenVoicesCache: { at: number; voices: ElevenVoice[] } = { at: 0, voices: [] };
  const rooms = new Map<string, Room>();

  function sendHost(room: Room | undefined, msg: unknown): void {
    if (room?.hostWs && room.hostWs.readyState === 1) {
      room.hostWs.send(JSON.stringify(msg));
    }
  }

  function roomAlive(room: Room | undefined): room is Room {
    if (!room) return false;
    if (room.hostWs) return true;
    return room.hostDisconnectedAt !== null && Date.now() - room.hostDisconnectedAt < 120_000;
  }

  function quotaSnapshot(room: Room, ip: string): VoiceQuota {
    const d = getDaily();
    const ipU = getIpUsage(ip);
    return {
      ttsCharsRemaining: Math.max(
        0,
        Math.min(
          limits.maxTtsCharsPerSession - room.usage.ttsChars,
          limits.maxTtsCharsPerIpDay - ipU.ttsChars,
          limits.maxDailyTtsChars - d.globalTtsChars,
        ),
      ),
      sttRemaining: Math.max(
        0,
        Math.min(
          limits.maxSttReqPerSession - room.usage.sttReqs,
          limits.maxSttReqPerIpDay - ipU.sttReqs,
          limits.maxDailySttReq - d.globalSttReqs,
        ),
      ),
    };
  }

  async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, urlObj: URL): Promise<void> {
    const p = urlObj.pathname;

    // Audio clip streaming uses query auth so <audio src="..."> works without custom headers.
    const clip = p.match(/^\/api\/tts\/([0-9a-f]{24})$/);
    if (req.method === "GET" && clip) {
      const sid = urlObj.searchParams.get("session") || "";
      const tok = urlObj.searchParams.get("token") || "";
      const room = rooms.get(sid);
      if (!room || !safeEq(tok, room.viewToken) || !room.clipIds.has(clip[1])) {
        res.writeHead(403).end();
        return;
      }
      voice.streamClip(clip[1], res);
      return;
    }

    const sid = typeof req.headers["x-skiss-session"] === "string" ? req.headers["x-skiss-session"] : "";
    const tok = typeof req.headers["x-skiss-token"] === "string" ? req.headers["x-skiss-token"] : "";
    const room = rooms.get(sid);
    if (req.headers["x-wb"] !== "1" || !roomAlive(room) || !safeEq(tok, room.viewToken)) {
      res.writeHead(403).end();
      return;
    }
    room.lastActiveAt = Date.now();
    const ip = clientIp(req);

    if (req.method === "GET" && p === "/api/voice") {
      json(res, 200, {
        ...voice.voiceStatus({ elevenVoice: room.elevenVoice }),
        hosted: true,
        quota: quotaSnapshot(room, ip),
      });
      return;
    }

    if (req.method === "GET" && p === "/api/voices") {
      if (Date.now() - elevenVoicesCache.at > 10 * 60 * 1000) {
        try {
          elevenVoicesCache = { at: Date.now(), voices: await voice.listElevenVoices() };
        } catch {
          elevenVoicesCache = { at: Date.now(), voices: elevenVoicesCache.voices };
        }
      }
      json(res, 200, { voices: elevenVoicesCache.voices });
      return;
    }

    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }

    if (p === "/api/voice/key") {
      json(res, 403, { error: "Voice keys are managed by Skiss." });
      return;
    }

    if (p === "/api/voice/eleven-voice") {
      const body = await readBody(req, 64 * 1024);
      const { id } = JSON.parse(body.toString("utf8")) as { id?: string };
      room.elevenVoice = String(id || "");
      json(res, 200, {
        ...voice.voiceStatus({ elevenVoice: room.elevenVoice }),
        hosted: true,
        quota: quotaSnapshot(room, ip),
      });
      return;
    }

    if (p === "/api/tts") {
      const body = await readBody(req, 64 * 1024);
      const { provider, text, voice: v, previous, rate } = JSON.parse(body.toString("utf8")) as {
        provider: string;
        text?: string;
        voice?: string;
        previous?: string;
        rate?: number;
      };
      const cleanText = String(text || "").slice(0, 1000);
      const chars = cleanText.length;
      const d = getDaily();
      const ipU = getIpUsage(ip);
      if (
        room.usage.ttsChars + chars > limits.maxTtsCharsPerSession ||
        ipU.ttsChars + chars > limits.maxTtsCharsPerIpDay ||
        d.globalTtsChars + chars > limits.maxDailyTtsChars
      ) {
        json(res, 429, { error: "Daily voice limit reached — using browser voice for now." });
        return;
      }
      room.usage.ttsChars += chars;
      ipU.ttsChars += chars;
      d.globalTtsChars += chars;

      const t0 = Date.now();
      const id = voice.prepareClip(provider, cleanText, { voice: v, previous, rate });
      room.clipIds.add(id);
      const ready = await voice.clipReady(id);
      sendHost(room, {
        type: "relay:api_metric",
        ev: { kind: "tts_api", provider, textLen: chars, ms: Date.now() - t0, error: ready.error || null },
      });
      if (ready.error) {
        json(res, 502, { error: ready.error });
        return;
      }
      const q = `session=${encodeURIComponent(room.id)}&token=${encodeURIComponent(room.viewToken)}`;
      json(res, 200, { id, url: `/api/tts/${id}?${q}` });
      return;
    }

    if (p === "/api/stt") {
      const d = getDaily();
      const ipU = getIpUsage(ip);
      if (
        room.usage.sttReqs + 1 > limits.maxSttReqPerSession ||
        ipU.sttReqs + 1 > limits.maxSttReqPerIpDay ||
        d.globalSttReqs + 1 > limits.maxDailySttReq
      ) {
        json(res, 429, { error: "Daily voice limit reached — using browser speech recognition for now." });
        return;
      }
      const body = await readBody(req, 10 * 1024 * 1024);
      room.usage.sttReqs += 1;
      ipU.sttReqs += 1;
      d.globalSttReqs += 1;

      const q = urlObj.searchParams;
      let meta: voice.TranscribeOptions = {};
      try { meta = JSON.parse(q.get("meta") || "{}") as voice.TranscribeOptions; } catch { /* ignore */ }
      const provider = q.get("provider");
      const t0 = Date.now();
      const text = await voice.transcribe(provider, body, req.headers["content-type"] || "audio/webm", meta);
      const ms = Date.now() - t0;
      sendHost(room, {
        type: "relay:api_metric",
        ev: { kind: "stt_api", provider: provider || "", bytes: body.length, ms },
      });
      json(res, 200, { text });
      return;
    }

    res.writeHead(404).end();
  }

  const server = http.createServer((req, res) => {
    let urlObj: URL;
    try {
      urlObj = new URL(req.url ?? "/", "http://x");
    } catch {
      res.writeHead(400).end();
      return;
    }
    const p = decodeURIComponent(urlObj.pathname);

    if (p.startsWith("/api/")) {
      handleApi(req, res, urlObj).catch((err: unknown) => {
        const he = err as HttpError;
        const status = he.status === 401 ? 401 : he.status === 403 ? 403 : he.status === 413 ? 413 : 502;
        const message = err instanceof Error ? err.message : String(err);
        if (!res.headersSent) json(res, status, { error: message });
        else res.end();
      });
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405).end();
      return;
    }

    if (p === "/health") {
      json(res, 200, { ok: true, sessions: rooms.size });
      return;
    }

    if (p === "/") {
      serveFile(res, landingFile, "no-cache", "text/html; charset=utf-8");
      return;
    }

    if (p === "/demo.gif") {
      serveFile(res, demoGif, "public, max-age=86400", "image/gif");
      return;
    }

    if (/^\/s\/[A-Za-z0-9_-]{6,64}\/?$/.test(p)) {
      serveFile(res, path.join(webRoot, "index.html"), "no-cache", "text/html; charset=utf-8");
      return;
    }

    const file = path.normalize(path.join(webRoot, p));
    if (file !== webRoot && !file.startsWith(webRoot + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    const cache = path.basename(file) === "index.html" ? "no-cache" : "public, max-age=3600";
    serveFile(res, file, cache);
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });

  server.on("upgrade", (req, socket, head) => {
    let urlObj: URL;
    try {
      urlObj = new URL(req.url ?? "/", "http://x");
    } catch {
      socket.destroy();
      return;
    }
    const p = urlObj.pathname;

    if (p === "/ws/host") {
      const sessionId = urlObj.searchParams.get("session") || "";
      const hostSecret = req.headers["x-skiss-host-secret"];
      const viewToken = req.headers["x-skiss-view-token"];
      if (
        !/^[A-Za-z0-9_-]{8,64}$/.test(sessionId) ||
        typeof hostSecret !== "string" || hostSecret.length < 16 || hostSecret.length > 128 ||
        typeof viewToken !== "string" || viewToken.length < 16 || viewToken.length > 128
      ) {
        socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
        socket.destroy();
        return;
      }
      const ip = clientIp(req);
      const existing = rooms.get(sessionId);
      if (existing) {
        if (!safeEq(hostSecret, existing.hostSecret)) {
          socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
          socket.destroy();
          return;
        }
      } else {
        let countForIp = 0;
        for (const r of rooms.values()) if (r.ip === ip) countForIp++;
        if (countForIp >= limits.maxSessionsPerIp) {
          socket.write("HTTP/1.1 429 Too Many Requests\r\n\r\n");
          socket.destroy();
          return;
        }
      }

      wss.handleUpgrade(req, socket, head, (rawWs) => {
        const ws = rawWs as AliveWebSocket;
        ws.isAlive = true;
        ws.on("pong", () => { ws.isAlive = true; });
        let room = rooms.get(sessionId);
        if (!room) {
          room = {
            id: sessionId,
            hostSecret,
            viewToken,
            hostWs: ws,
            clients: new Map(),
            clipIds: new Set(),
            elevenVoice: null,
            usage: { ttsChars: 0, sttReqs: 0 },
            createdAt: Date.now(),
            lastActiveAt: Date.now(),
            hostDisconnectedAt: null,
            ip,
          };
          rooms.set(sessionId, room);
        } else {
          if (room.hostWs && room.hostWs !== ws) {
            try { room.hostWs.close(4000, "Replaced by new host connection"); } catch { /* ignore */ }
          }
          room.hostWs = ws;
          room.hostDisconnectedAt = null;
          room.lastActiveAt = Date.now();
        }

        ws.send(JSON.stringify({ type: "relay:ready", sessionId }));
        for (const [clientId, clientWs] of room.clients) {
          if (clientWs.readyState === 1) {
            ws.send(JSON.stringify({ type: "relay:client_joined", clientId, count: room.clients.size }));
          }
        }

        ws.on("message", (raw: RawData) => {
          let msg: RelayHostToCloudMessage;
          try { msg = JSON.parse(raw.toString()) as RelayHostToCloudMessage; } catch { return; }
          room.lastActiveAt = Date.now();
          if (msg.type === "relay:broadcast" && msg.payload) {
            const data = JSON.stringify(msg.payload);
            for (const c of room.clients.values()) {
              if (c.readyState === 1) c.send(data);
            }
          } else if (msg.type === "relay:to_client" && msg.clientId && msg.payload) {
            const c = room.clients.get(msg.clientId);
            if (c && c.readyState === 1) c.send(JSON.stringify(msg.payload));
          }
        });

        ws.on("close", () => {
          if (room.hostWs === ws) {
            room.hostWs = null;
            room.hostDisconnectedAt = Date.now();
          }
        });
      });
      return;
    }

    if (p === "/ws/client") {
      const sessionId = urlObj.searchParams.get("session") || "";
      const token = urlObj.searchParams.get("token") || "";
      wss.handleUpgrade(req, socket, head, (rawWs) => {
        const ws = rawWs as AliveWebSocket;
        ws.isAlive = true;
        ws.on("pong", () => { ws.isAlive = true; });
        const room = rooms.get(sessionId);
        if (!room) {
          ws.close(4404, "Session not found");
          return;
        }
        if (!safeEq(token, room.viewToken)) {
          ws.close(4403, "Invalid session token");
          return;
        }
        const clientId = crypto.randomBytes(8).toString("hex");
        room.clients.set(clientId, ws);
        room.lastActiveAt = Date.now();
        sendHost(room, { type: "relay:client_joined", clientId, count: room.clients.size });

        ws.on("message", (raw: RawData) => {
          let payload: unknown;
          try { payload = JSON.parse(raw.toString()); } catch { return; }
          room.lastActiveAt = Date.now();
          sendHost(room, { type: "relay:from_client", clientId, payload });
        });

        ws.on("close", () => {
          room.clients.delete(clientId);
          sendHost(room, { type: "relay:client_left", clientId, count: room.clients.size });
        });
      });
      return;
    }

    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
  });

  const pingInterval = setInterval(() => {
    for (const room of rooms.values()) {
      for (const ws of [room.hostWs, ...room.clients.values()]) {
        if (!ws) continue;
        if (ws.isAlive === false) {
          ws.terminate();
          continue;
        }
        ws.isAlive = false;
        try { ws.ping(); } catch { /* ignore */ }
      }
    }
  }, 25_000);
  pingInterval.unref();

  const reapInterval = setInterval(() => {
    const now = Date.now();
    for (const [id, room] of rooms) {
      const hostGone = room.hostDisconnectedAt !== null && now - room.hostDisconnectedAt > 120_000;
      const stale = now - room.lastActiveAt > 6 * 60 * 60 * 1000;
      if (hostGone || stale) {
        for (const c of room.clients.values()) {
          try { c.close(4404, "Session ended"); } catch { /* ignore */ }
        }
        try { room.hostWs?.close(4404, "Session expired"); } catch { /* ignore */ }
        rooms.delete(id);
      }
    }
  }, 30_000);
  reapInterval.unref();

  return {
    server,
    rooms,
    close(): Promise<void> {
      clearInterval(pingInterval);
      clearInterval(reapInterval);
      for (const room of rooms.values()) {
        for (const c of room.clients.values()) try { c.close(); } catch { /* ignore */ }
        try { room.hostWs?.close(); } catch { /* ignore */ }
      }
      rooms.clear();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080);
  const host = process.env.HOST || "0.0.0.0";
  const cloud = createCloudServer();
  cloud.server.listen(port, host, () => {
    console.log(`[skiss-cloud] listening on http://${host}:${port}`);
  });
  const shutdown = (): void => {
    cloud.close().then(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
