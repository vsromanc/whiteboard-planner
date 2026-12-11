// Local web server: serves the board page and talks to it over a WebSocket.
//
// Every drawing step and every caption is sent to the page, which animates it
// and replies when it has finished. Tool calls wait for that reply, so Claude
// cannot run ahead of what the person sees on the board.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import WebSocket, { WebSocketServer, type RawData } from "ws";
import * as voice from "./voice.js";
import type {
  AckMessage,
  ApiMetricEvent,
  BoardSnapshot,
  ClientToServerMessage,
  HttpError,
  MetricsSnapshot,
  RelayCloudToHostMessage,
  ServerToClientMessage,
} from "../shared/types.js";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};

export type AckResult = Partial<AckMessage> & {
  seq?: number;
  noPage?: boolean;
  timeout?: boolean;
  dropped?: boolean;
  interrupted?: boolean;
};

interface PendingEntry {
  type: string;
  done: (msg: AckResult) => void;
}

export interface HubOptions {
  webRoot: string;
  onMessage: (msg: ClientToServerMessage, ws: WebSocket) => void;
  getSnapshot: () => BoardSnapshot;
  getMetrics?: () => MetricsSnapshot;
  onApiMetric?: (ev: ApiMetricEvent) => void;
  onClientChange?: (count: number) => void;
  log: (...args: unknown[]) => void;
}

export class Hub {
  webRoot: string;
  onMessage: (msg: ClientToServerMessage, ws: WebSocket) => void;
  getSnapshot: () => BoardSnapshot;
  getMetrics?: () => MetricsSnapshot;
  onApiMetric?: (ev: ApiMetricEvent) => void;
  onClientChange?: (count: number) => void;
  log: (...args: unknown[]) => void;
  clients: Set<WebSocket>;
  pending: Map<number, PendingEntry>;
  seq: number;
  port: number | null;
  starting: Promise<string | null> | null;
  mode: "relay" | "local" | null;
  remoteUrl: string | null;
  relayWs: WebSocket | null;
  remoteClientCount: number;
  preferredMode: "local" | "cloud" | null;
  preferredRelayUrl: string | null;
  activeRelayBaseUrl: string | null;
  _switching: Promise<string | null> | null;
  sessionId: string;
  hostSecret: string;
  viewToken: string;
  closing: boolean;
  _relayRetry: number;
  _relayReconnectTimer: ReturnType<typeof setTimeout> | null;
  _retryingRelay: Promise<string | null> | null;
  wss: WebSocketServer | null;
  server: http.Server | null;

  constructor({ webRoot, onMessage, getSnapshot, getMetrics, onApiMetric, onClientChange, log }: HubOptions) {
    this.webRoot = webRoot;
    this.onMessage = onMessage;
    this.getSnapshot = getSnapshot;
    this.getMetrics = getMetrics;
    this.onApiMetric = onApiMetric;
    this.onClientChange = onClientChange;
    this.log = log;
    this.clients = new Set();
    this.pending = new Map();
    this.seq = 0;
    this.port = null;
    this.starting = null;
    this.mode = null;
    this.remoteUrl = null;
    this.relayWs = null;
    this.remoteClientCount = 0;
    this.preferredMode = null;
    this.preferredRelayUrl = null;
    this.activeRelayBaseUrl = null;
    this._switching = null;
    this.sessionId = crypto.randomBytes(9).toString("base64url");
    this.hostSecret = crypto.randomBytes(24).toString("hex");
    this.viewToken = crypto.randomBytes(16).toString("hex");
    this.closing = false;
    this._relayRetry = 500;
    this._relayReconnectTimer = null;
    this._retryingRelay = null;
    this.wss = null;
    this.server = null;
  }

  get url(): string | null {
    return this.mode === "relay" ? this.remoteUrl : (this.port ? `http://localhost:${this.port}/` : null);
  }

  get connected(): boolean {
    return this.mode === "relay" ? this.remoteClientCount > 0 : this.clients.size > 0;
  }

  _wantLocal(): boolean {
    if (process.env.SKISS_LOCAL === "1" || process.env.WHITEBOARD_LOCAL === "1") return true;
    if (process.env.SKISS_LOCAL === "0" || process.env.SKISS_CLOUD === "1") return false;
    return !process.env.SKISS_URL?.trim();
  }

  _effectiveWantLocal(): boolean {
    if (this.preferredMode === "local") return true;
    if (this.preferredMode === "cloud") return false;
    return this._wantLocal();
  }

  _effectiveRelayBaseUrl(): string {
    return (this.preferredRelayUrl || process.env.SKISS_URL || "https://skiss.dev").replace(/\/+$/, "");
  }

  closeLocal(): void {
    for (const ws of this.clients) {
      try { ws.close(); } catch { /* ignore */ }
    }
    this.clients.clear();
    try { this.wss?.close(); } catch { /* ignore */ }
    try { this.server?.close(); } catch { /* ignore */ }
    this.wss = null;
    this.server = null;
    this.port = null;
  }

  closeRelay(): void {
    if (this._relayReconnectTimer) {
      clearTimeout(this._relayReconnectTimer);
      this._relayReconnectTimer = null;
    }
    const oldWs = this.relayWs;
    this.relayWs = null;
    this.remoteClientCount = 0;
    this.remoteUrl = null;
    this.activeRelayBaseUrl = null;
    for (const [seq, entry] of this.pending) {
      this.pending.delete(seq);
      entry.done({ seq, dropped: true });
    }
    if (oldWs) {
      try {
        if (oldWs.readyState === 1) oldWs.close(4000);
        else oldWs.terminate();
      } catch { /* ignore */ }
    }
  }

  closeAll(): void {
    this.closing = true;
    this.closeRelay();
    this.closeLocal();
  }

  async start({
    retryRelay = false,
    mode,
    url,
  }: { retryRelay?: boolean; mode?: "local" | "cloud"; url?: string } = {}): Promise<string | null> {
    if (typeof url === "string") {
      const trimmed = url.trim().replace(/\/+$/, "");
      if (trimmed) {
        this.preferredRelayUrl = trimmed;
        if (!mode) mode = "cloud";
      } else if (url === "") {
        this.preferredRelayUrl = null;
      }
    }
    if (mode === "local" || mode === "cloud") {
      this.preferredMode = mode;
    }
    if (!this.starting) {
      this.starting = this._listen();
      return this.starting;
    }
    await this.starting;
    if (this._switching) await this._switching;
    if (this._effectiveWantLocal()) {
      if (this.mode !== "local") {
        this._switching = this._switchToLocal().finally(() => {
          this._switching = null;
        });
        return this._switching;
      }
    } else {
      const targetBase = this._effectiveRelayBaseUrl();
      if (this.mode === "local" && (retryRelay || mode === "cloud" || Boolean(url && url.trim()))) {
        this._switching = this._upgradeToRelay(targetBase).finally(() => {
          this._switching = null;
        });
        return this._switching;
      }
      if (this.mode === "relay" && this.activeRelayBaseUrl !== targetBase) {
        this._switching = this._switchRelay(targetBase).finally(() => {
          this._switching = null;
        });
        return this._switching;
      }
    }
    return this.url;
  }

  async _upgradeToRelay(baseUrl = this._effectiveRelayBaseUrl()): Promise<string | null> {
    try {
      await this._connectRelay(baseUrl);
      this.closeLocal();
      this.mode = "relay";
      this.activeRelayBaseUrl = baseUrl;
      this.remoteUrl = `${baseUrl}/s/${this.sessionId}#${this.viewToken}`;
      this.starting = Promise.resolve(this.remoteUrl);
      this.log(`board relay on ${baseUrl}/s/${this.sessionId}`);
      return this.remoteUrl;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.log(`relay ${baseUrl} still unavailable (${msg}); staying on localhost`);
      return this.url;
    }
  }

  async _switchToLocal(): Promise<string | null> {
    this.closeRelay();
    const url = await this._listenLocal();
    this.starting = Promise.resolve(url);
    return url;
  }

  async _switchRelay(baseUrl: string): Promise<string | null> {
    this.closeRelay();
    try {
      await this._connectRelay(baseUrl);
      this.mode = "relay";
      this.activeRelayBaseUrl = baseUrl;
      this.remoteUrl = `${baseUrl}/s/${this.sessionId}#${this.viewToken}`;
      this.starting = Promise.resolve(this.remoteUrl);
      this.log(`board relay on ${baseUrl}/s/${this.sessionId}`);
      return this.remoteUrl;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.log(`relay ${baseUrl} unavailable (${msg}); falling back to localhost`);
      const url = await this._listenLocal();
      this.starting = Promise.resolve(url);
      return url;
    }
  }

  async _listen(): Promise<string | null> {
    if (!this._effectiveWantLocal()) {
      const baseUrl = this._effectiveRelayBaseUrl();
      try {
        await this._connectRelay(baseUrl);
        this.mode = "relay";
        this.activeRelayBaseUrl = baseUrl;
        this.remoteUrl = `${baseUrl}/s/${this.sessionId}#${this.viewToken}`;
        this.log(`board relay on ${baseUrl}/s/${this.sessionId}`);
        return this.remoteUrl;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.log(`relay ${baseUrl} unavailable (${msg}); falling back to localhost`);
      }
    }
    return this._listenLocal();
  }

  async _listenLocal(): Promise<string | null> {
    const first = Number(process.env.SKISS_PORT || process.env.WHITEBOARD_PORT || 3737);
    for (let port = first; port < first + 20; port++) {
      try {
        await this._tryPort(port);
        this.mode = "local";
        this.port = port;
        this.log(`board server on ${this.url}`);
        return this.url;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EADDRINUSE") throw err;
      }
    }
    throw new Error("No free port for the Skiss server");
  }

  _connectRelay(baseUrl: string, { initial = true }: { initial?: boolean } = {}): Promise<void> {
    const wsBase = baseUrl.replace(/^http/i, "ws");
    const wsUrl = `${wsBase}/ws/host?session=${encodeURIComponent(this.sessionId)}`;
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(wsUrl, {
        headers: {
          "x-skiss-host-secret": this.hostSecret,
          "x-skiss-view-token": this.viewToken,
        },
      });

      const timer = initial
        ? setTimeout(() => {
            if (settled) return;
            settled = true;
            try { ws.terminate(); } catch { /* ignore */ }
            reject(new Error("timeout"));
          }, 4000)
        : null;

      let pingTimer: ReturnType<typeof setInterval> | null = null;
      const cleanup = (): void => {
        if (timer) clearTimeout(timer);
        if (pingTimer) clearInterval(pingTimer);
      };

      const fail = (err: Error): void => {
        cleanup();
        if (!settled) {
          settled = true;
          reject(err);
        }
      };

      ws.on("open", () => {
        this.relayWs = ws;
        pingTimer = setInterval(() => {
          if (ws.readyState === 1) try { ws.ping(); } catch { /* ignore */ }
        }, 25_000);
        pingTimer.unref();
      });

      ws.on("message", (raw: RawData) => {
        let msg: RelayCloudToHostMessage;
        try { msg = JSON.parse(raw.toString()) as RelayCloudToHostMessage; } catch { return; }
        if (msg.type === "relay:ready") {
          if (timer) clearTimeout(timer);
          this._relayRetry = 500;
          if (!settled) {
            settled = true;
            resolve();
          }
          return;
        }
        if (msg.type === "relay:client_joined") {
          this.remoteClientCount = typeof msg.count === "number" ? msg.count : this.remoteClientCount + 1;
          this.log(`remote page connected (${this.remoteClientCount})`);
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({
              type: "relay:to_client",
              clientId: msg.clientId,
              payload: { type: "snapshot", ...this.getSnapshot() },
            }));
          }
          if (!this.closing) this.onClientChange?.(this.remoteClientCount);
          return;
        }
        if (msg.type === "relay:client_left") {
          this.remoteClientCount = typeof msg.count === "number" ? msg.count : Math.max(0, this.remoteClientCount - 1);
          this.log(`remote page disconnected (${this.remoteClientCount})`);
          if (this.remoteClientCount === 0) {
            for (const [seq, entry] of this.pending) {
              this.pending.delete(seq);
              entry.done({ seq, dropped: true });
            }
          }
          if (!this.closing) this.onClientChange?.(this.remoteClientCount);
          return;
        }
        if (msg.type === "relay:from_client") {
          const payload = msg.payload;
          if (!payload) return;
          if (payload.type === "ack") {
            const entry = this.pending.get(payload.seq);
            if (entry) { this.pending.delete(payload.seq); entry.done(payload); }
            return;
          }
          this.onMessage(payload, ws);
          return;
        }
        if (msg.type === "relay:api_metric") {
          this.onApiMetric?.(msg.ev);
        }
      });

      ws.on("error", (err: Error) => {
        fail(err);
      });

      ws.on("close", (code: number) => {
        cleanup();
        const isCurrent = this.relayWs === ws;
        if (isCurrent) this.relayWs = null;
        if (!settled) {
          fail(new Error(`closed (${code})`));
          return;
        }
        if (isCurrent && code === 4404 && this.remoteClientCount > 0) {
          this.remoteClientCount = 0;
          if (!this.closing) this.onClientChange?.(0);
        }
        if (isCurrent && !this.closing && this.mode === "relay" && code !== 4000 && code !== 4404) {
          this._scheduleRelayReconnect(baseUrl);
        }
      });
    });
  }

  _scheduleRelayReconnect(baseUrl: string): void {
    if (this._relayReconnectTimer || this.closing) return;
    const wait = this._relayRetry;
    this._relayRetry = Math.min(5000, this._relayRetry * 1.5);
    this._relayReconnectTimer = setTimeout(() => {
      this._relayReconnectTimer = null;
      if (this.closing || this.mode !== "relay" || this.activeRelayBaseUrl !== baseUrl) return;
      this._connectRelay(baseUrl, { initial: false }).catch(() => {
        this._scheduleRelayReconnect(baseUrl);
      });
    }, wait);
    this._relayReconnectTimer.unref();
  }

  _tryPort(port: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this._serve(req, res));
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => {
        server.removeListener("error", reject);
        const wss = new WebSocketServer({ server, path: "/ws" });
        wss.on("connection", (ws: WebSocket) => this._onConnection(ws));
        this.wss = wss;
        this.server = server;
        resolve();
      });
    });
  }

  _serve(req: http.IncomingMessage, res: http.ServerResponse): void {
    let p = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    if (p.startsWith("/api/")) {
      this._api(req, res, p).catch((err: unknown) => {
        const he = err as HttpError;
        const msg = err instanceof Error ? err.message : String(err);
        this.log(`voice api ${p}: ${msg}`);
        if (!res.headersSent) json(res, he.status === 401 ? 401 : 502, { error: msg });
        else res.end();
      });
      return;
    }
    if (p === "/") p = "/index.html";
    const file = path.normalize(path.join(this.webRoot, p));
    if (!file.startsWith(this.webRoot)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end("not found"); return; }
      res.writeHead(200, {
        "content-type": MIME[path.extname(file)] || "application/octet-stream",
        "cache-control": p === "/index.html" ? "no-cache" : "max-age=3600",
      });
      res.end(data);
    });
  }

  // Speech for the page. Only this page may call it: a request from any other
  // site carries a different Origin, and can't add the x-wb header without a
  // CORS preflight, which this server never approves.
  async _api(req: http.IncomingMessage, res: http.ServerResponse, p: string): Promise<void> {
    const clip = p.match(/^\/api\/tts\/([0-9a-f]{24})$/);
    if (req.method === "GET" && clip) { voice.streamClip(clip[1], res); return; }
    const origin = req.headers.origin;
    const okOrigin = !origin || origin === `http://localhost:${this.port}` || origin === `http://127.0.0.1:${this.port}`;
    if (!okOrigin || req.headers["x-wb"] !== "1") { res.writeHead(403).end(); return; }

    if (req.method === "GET" && p === "/api/voice") { json(res, 200, voice.voiceStatus()); return; }
    if (req.method === "GET" && p === "/api/metrics") { json(res, 200, this.getMetrics ? this.getMetrics() : { turns: [] }); return; }
    if (req.method === "GET" && p === "/api/voices") {
      let list: unknown[] = [];
      try { list = await voice.listElevenVoices(); } catch (err) {
        this.log(`voices: ${err instanceof Error ? err.message : String(err)}`);
      }
      json(res, 200, { voices: list });
      return;
    }
    if (req.method !== "POST") { res.writeHead(405).end(); return; }
    const body = await readBody(req, 25 * 1024 * 1024);

    if (p === "/api/voice/key") {
      const { provider, key } = JSON.parse(body.toString("utf8")) as { provider: string; key?: string };
      if (key) await voice.testKey(provider, key);
      voice.saveKey(provider, key || "");
      json(res, 200, voice.voiceStatus());
      return;
    }
    if (p === "/api/voice/eleven-voice") {
      const { id } = JSON.parse(body.toString("utf8")) as { id?: string };
      voice.setElevenVoice(String(id || ""));
      json(res, 200, voice.voiceStatus());
      return;
    }
    if (p === "/api/tts") {
      const { provider, text, voice: v, previous, rate } = JSON.parse(body.toString("utf8")) as {
        provider: string;
        text?: string;
        voice?: string;
        previous?: string;
        rate?: number;
      };
      const t0 = Date.now();
      const id = voice.prepareClip(provider, String(text || "").slice(0, 1000), { voice: v, previous, rate });
      const ready = await voice.clipReady(id);
      this.onApiMetric?.({
        kind: "tts_api",
        provider,
        textLen: String(text || "").length,
        ms: Date.now() - t0,
        error: ready.error || null,
      });
      if (ready.error) { json(res, 502, { error: ready.error }); return; }
      json(res, 200, { id, url: `/api/tts/${id}` });
      return;
    }
    if (p === "/api/stt") {
      const q = new URL(req.url ?? "/", "http://x").searchParams;
      const meta = JSON.parse(q.get("meta") || "{}") as voice.TranscribeOptions;
      const provider = q.get("provider");
      const t0 = Date.now();
      const text = await voice.transcribe(provider, body, req.headers["content-type"] || "audio/webm", meta);
      const ms = Date.now() - t0;
      this.log(`stt ${provider} ${body.length} bytes in ${ms} ms`);
      this.onApiMetric?.({ kind: "stt_api", provider: provider || "", bytes: body.length, ms });
      json(res, 200, { text });
      return;
    }
    res.writeHead(404).end();
  }

  _onConnection(ws: WebSocket): void {
    this.clients.add(ws);
    this.log(`page connected (${this.clients.size})`);
    ws.send(JSON.stringify({ type: "snapshot", ...this.getSnapshot() }));
    if (!this.closing && this.mode !== "relay") this.onClientChange?.(this.clients.size);
    ws.on("message", (raw: RawData) => {
      let msg: ClientToServerMessage;
      try { msg = JSON.parse(raw.toString()) as ClientToServerMessage; } catch { return; }
      if (msg.type === "ack") {
        const entry = this.pending.get(msg.seq);
        if (entry) { this.pending.delete(msg.seq); entry.done(msg); }
        return;
      }
      this.onMessage(msg, ws);
    });
    ws.on("close", () => {
      this.clients.delete(ws);
      this.log(`page disconnected (${this.clients.size})`);
      // Nothing left to wait for if the last page went away.
      if (this.clients.size === 0) {
        for (const [seq, entry] of this.pending) { this.pending.delete(seq); entry.done({ seq, dropped: true }); }
      }
      if (!this.closing && this.mode !== "relay") this.onClientChange?.(this.clients.size);
    });
  }

  interruptPending(): void {
    for (const [seq, entry] of this.pending) {
      if (entry.type === "say" || entry.type === "step") {
        this.pending.delete(seq);
        entry.done({ seq, interrupted: true });
      }
    }
  }

  broadcast(msg: ServerToClientMessage): void {
    if (this.mode === "relay") {
      if (this.relayWs && this.relayWs.readyState === 1) {
        this.relayWs.send(JSON.stringify({ type: "relay:broadcast", payload: msg }));
      }
      return;
    }
    const data = JSON.stringify(msg);
    for (const ws of this.clients) ws.send(data);
  }

  // Send a message and wait until a page reports it has finished showing it.
  request(msg: Record<string, unknown> & { type: string }, timeoutMs = 60000): Promise<AckResult> {
    if (!this.connected) return Promise.resolve({ noPage: true });
    const seq = ++this.seq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(seq);
        resolve({ seq, timeout: true });
      }, timeoutMs);
      this.pending.set(seq, { type: msg.type, done: (m) => { clearTimeout(timer); resolve(m); } });
      this.broadcast({ ...msg, seq } as ServerToClientMessage);
    });
  }
}

function json(res: http.ServerResponse, status: number, obj: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(obj));
}

function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limit) { reject(new Error("too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
