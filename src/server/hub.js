// Local web server: serves the board page and talks to it over a WebSocket.
//
// Every drawing step and every caption is sent to the page, which animates it
// and replies when it has finished. Tool calls wait for that reply, so Claude
// cannot run ahead of what the person sees on the board.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { WebSocketServer } from "ws";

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
  constructor({ webRoot, onMessage, getSnapshot, log }) {
    this.webRoot = webRoot;
    this.onMessage = onMessage;
    this.getSnapshot = getSnapshot;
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
