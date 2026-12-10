// Local web server: serves the board page and talks to it over a WebSocket.
//
// Every drawing step and every caption is sent to the page, which animates it
// and replies when it has finished. Tool calls wait for that reply, so Claude
// cannot run ahead of what the person sees on the board.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { WebSocketServer } from "ws";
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
  }

  get url() {
    return this.port ? `http://localhost:${this.port}/` : null;
  }

  get connected() {
    return this.clients.size > 0;
  }

  start() {
    if (this.starting) return this.starting;
    this.starting = this._listen();
    return this.starting;
  }

  async _listen() {
    const first = Number(process.env.WHITEBOARD_PORT || 3737);
    for (let port = first; port < first + 20; port++) {
      try {
        await this._tryPort(port);
        this.port = port;
        this.log(`board server on ${this.url}`);
        return this.url;
      } catch (err) {
        if (err.code !== "EADDRINUSE") throw err;
      }
    }
    throw new Error("No free port for the whiteboard server");
  }

  _tryPort(port) {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this._serve(req, res));
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => {
        server.removeListener("error", reject);
        const wss = new WebSocketServer({ server, path: "/ws" });
        wss.on("connection", (ws) => this._onConnection(ws));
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
        const done = this.pending.get(msg.seq);
        if (done) { this.pending.delete(msg.seq); done(msg); }
        return;
      }
      this.onMessage(msg, ws);
    });
    ws.on("close", () => {
      this.clients.delete(ws);
      this.log(`page disconnected (${this.clients.size})`);
      // Nothing left to wait for if the last page went away.
      if (this.clients.size === 0) {
        for (const [seq, done] of this.pending) { this.pending.delete(seq); done({ seq, dropped: true }); }
      }
    });
  }

  broadcast(msg) {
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
      this.pending.set(seq, (m) => { clearTimeout(timer); resolve(m); });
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
