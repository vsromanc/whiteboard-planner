// Local web server: serves the board page and talks to it over a WebSocket.
//
// Every drawing step and every caption is sent to the page, which animates it
// and replies when it has finished. Tool calls wait for that reply, so Claude
// cannot run ahead of what the person sees on the board.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import WebSocket, { WebSocketServer } from "ws";
import * as voice from "./voice.js";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

export class Hub {
  constructor({ webRoot, onMessage, getSnapshot, getMetrics, onApiMetric, log }) {
    this.webRoot = webRoot;
    this.onMessage = onMessage;
    this.getSnapshot = getSnapshot;
    this.getMetrics = getMetrics;
    this.onApiMetric = onApiMetric;
    this.log = log;
    this.clients = new Set();
    this.pending = new Map(); // seq -> resolve
    this.seq = 0;
    this.port = null;
    this.starting = null;
    this.mode = null; // "relay" | "local"
    this.remoteUrl = null;
    this.relayWs = null;
    this.remoteClientCount = 0;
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

  get url() {
    return this.mode === "relay" ? this.remoteUrl : (this.port ? `http://localhost:${this.port}/` : null);
  }

  get connected() {
    return this.mode === "relay" ? this.remoteClientCount > 0 : this.clients.size > 0;
  }

  _wantLocal() {
    return (
      process.env.SKISS_LOCAL === "1" ||
      process.env.WHITEBOARD_LOCAL === "1" ||
      (Boolean(process.env.WHITEBOARD_PORT) && !process.env.SKISS_URL)
    );
  }

  closeLocal() {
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

  async start({ retryRelay = false } = {}) {
    if (!this.starting) {
      this.starting = this._listen();
      return this.starting;
    }
    await this.starting;
    if (retryRelay && this.mode === "local" && !this._wantLocal()) {
      if (!this._retryingRelay) {
        this._retryingRelay = this._upgradeToRelay().finally(() => {
          this._retryingRelay = null;
        });
      }
      return this._retryingRelay;
    }
    return this.url;
  }

  async _upgradeToRelay() {
    const baseUrl = (process.env.SKISS_URL || "https://skiss.dev").replace(/\/+$/, "");
    try {
      await this._connectRelay(baseUrl);
      this.closeLocal();
      this.mode = "relay";
      this.remoteUrl = `${baseUrl}/s/${this.sessionId}#${this.viewToken}`;
      this.starting = Promise.resolve(this.remoteUrl);
      this.log(`board relay on ${baseUrl}/s/${this.sessionId}`);
      return this.remoteUrl;
    } catch (err) {
      this.log(`relay ${baseUrl} still unavailable (${err.message}); staying on localhost`);
      return this.url;
    }
  }

  async _listen() {
    if (!this._wantLocal()) {
      const baseUrl = (process.env.SKISS_URL || "https://skiss.dev").replace(/\/+$/, "");
      try {
        await this._connectRelay(baseUrl);
        this.mode = "relay";
        this.remoteUrl = `${baseUrl}/s/${this.sessionId}#${this.viewToken}`;
        this.log(`board relay on ${baseUrl}/s/${this.sessionId}`);
        return this.remoteUrl;
      } catch (err) {
        this.log(`relay ${baseUrl} unavailable (${err.message}); falling back to localhost`);
      }
    }
    return this._listenLocal();
  }

  async _listenLocal() {
    const first = Number(process.env.WHITEBOARD_PORT || 3737);
    for (let port = first; port < first + 20; port++) {
      try {
        await this._tryPort(port);
        this.mode = "local";
        this.port = port;
        this.log(`board server on ${this.url}`);
        return this.url;
      } catch (err) {
        if (err.code !== "EADDRINUSE") throw err;
      }
    }
    throw new Error("No free port for the whiteboard server");
  }

  _connectRelay(baseUrl, { initial = true } = {}) {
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

      let pingTimer = null;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        if (pingTimer) clearInterval(pingTimer);
      };

      const fail = (err) => {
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

      ws.on("message", (raw) => {
        let msg;
        try { msg = JSON.parse(raw); } catch { return; }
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

      ws.on("error", (err) => {
        fail(err);
      });

      ws.on("close", (code) => {
        cleanup();
        if (this.relayWs === ws) this.relayWs = null;
        if (!settled) {
          fail(new Error(`closed (${code})`));
          return;
        }
        if (!this.closing && this.mode === "relay" && code !== 4000 && code !== 4404) {
          this._scheduleRelayReconnect(baseUrl);
        }
      });
    });
  }

  _scheduleRelayReconnect(baseUrl) {
    if (this._relayReconnectTimer || this.closing) return;
    const wait = this._relayRetry;
    this._relayRetry = Math.min(5000, this._relayRetry * 1.5);
    this._relayReconnectTimer = setTimeout(() => {
      this._relayReconnectTimer = null;
      if (this.closing) return;
      this._connectRelay(baseUrl, { initial: false }).catch(() => {
        this._scheduleRelayReconnect(baseUrl);
      });
    }, wait);
    this._relayReconnectTimer.unref();
  }

  _tryPort(port) {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this._serve(req, res));
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => {
        server.removeListener("error", reject);
        const wss = new WebSocketServer({ server, path: "/ws" });
        wss.on("connection", (ws) => this._onConnection(ws));
        this.wss = wss;
        this.server = server;
        resolve();
      });
    });
  }

  _serve(req, res) {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.startsWith("/api/")) {
      this._api(req, res, p).catch((err) => {
        this.log(`voice api ${p}: ${err.message}`);
        if (!res.headersSent) json(res, err.status === 401 ? 401 : 502, { error: err.message });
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
  async _api(req, res, p) {
    const clip = p.match(/^\/api\/tts\/([0-9a-f]{24})$/);
    if (req.method === "GET" && clip) { voice.streamClip(clip[1], res); return; }
    const origin = req.headers.origin;
    const okOrigin = !origin || origin === `http://localhost:${this.port}` || origin === `http://127.0.0.1:${this.port}`;
    if (!okOrigin || req.headers["x-wb"] !== "1") { res.writeHead(403).end(); return; }

    if (req.method === "GET" && p === "/api/voice") { json(res, 200, voice.voiceStatus()); return; }
    if (req.method === "GET" && p === "/api/metrics") { json(res, 200, this.getMetrics ? this.getMetrics() : { turns: [] }); return; }
    if (req.method === "GET" && p === "/api/voices") {
      let list = [];
      try { list = await voice.listElevenVoices(); } catch (err) { this.log(`voices: ${err.message}`); }
      json(res, 200, { voices: list });
      return;
    }
    if (req.method !== "POST") { res.writeHead(405).end(); return; }
    const body = await readBody(req, 25 * 1024 * 1024);

    if (p === "/api/voice/key") {
      const { provider, key } = JSON.parse(body.toString("utf8"));
      if (key) await voice.testKey(provider, key);
      voice.saveKey(provider, key || "");
      json(res, 200, voice.voiceStatus());
      return;
    }
    if (p === "/api/voice/eleven-voice") {
      const { id } = JSON.parse(body.toString("utf8"));
      voice.setElevenVoice(String(id || ""));
      json(res, 200, voice.voiceStatus());
      return;
    }
    if (p === "/api/tts") {
      const { provider, text, voice: v, previous, rate } = JSON.parse(body.toString("utf8"));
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
      const q = new URL(req.url, "http://x").searchParams;
      const meta = JSON.parse(q.get("meta") || "{}");
      const t0 = Date.now();
      const text = await voice.transcribe(q.get("provider"), body, req.headers["content-type"] || "audio/webm", meta);
      const ms = Date.now() - t0;
      this.log(`stt ${q.get("provider")} ${body.length} bytes in ${ms} ms`);
      this.onApiMetric?.({ kind: "stt_api", provider: q.get("provider"), bytes: body.length, ms });
      json(res, 200, { text });
      return;
    }
    res.writeHead(404).end();
  }

  _onConnection(ws) {
    this.clients.add(ws);
    this.log(`page connected (${this.clients.size})`);
    ws.send(JSON.stringify({ type: "snapshot", ...this.getSnapshot() }));
    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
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
    });
  }

  interruptPending() {
    for (const [seq, entry] of this.pending) {
      if (entry.type === "say" || entry.type === "step") {
        this.pending.delete(seq);
        entry.done({ seq, interrupted: true });
      }
    }
  }

  broadcast(msg) {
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
  request(msg, timeoutMs = 60000) {
    if (!this.connected) return Promise.resolve({ noPage: true });
    const seq = ++this.seq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(seq);
        resolve({ seq, timeout: true });
      }, timeoutMs);
      this.pending.set(seq, { type: msg.type, done: (m) => { clearTimeout(timer); resolve(m); } });
      this.broadcast({ ...msg, seq });
    });
  }
}

function json(res, status, obj) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(new Error("too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
