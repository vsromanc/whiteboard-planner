// Local web server: serves the board page and talks to it over a WebSocket.
//
// Every drawing step and every caption is sent to the page, which animates it
// and replies when it has finished. Tool calls wait for that reply, so the
// assistant cannot run ahead of what the person sees on the board.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import WebSocket, { WebSocketServer, type RawData } from "ws";
import { MIME_TYPES } from "./constants.js";
import type {
  AckMessage,
  ApiMetricEvent,
  BoardSnapshot,
  ClientToServerMessage,
  HttpError,
  MetricsSnapshot,
  ServerToClientMessage,
} from "../shared/types.js";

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
  extraApi?: (req: http.IncomingMessage, res: http.ServerResponse, pathname: string) => Promise<boolean> | boolean;
  log: (...args: unknown[]) => void;
}

export class Hub {
  webRoot: string;
  onMessage: (msg: ClientToServerMessage, ws: WebSocket) => void;
  getSnapshot: () => BoardSnapshot;
  getMetrics?: () => MetricsSnapshot;
  onApiMetric?: (ev: ApiMetricEvent) => void;
  onClientChange?: (count: number) => void;
  extraApi?: (req: http.IncomingMessage, res: http.ServerResponse, pathname: string) => Promise<boolean> | boolean;
  log: (...args: unknown[]) => void;
  clients: Set<WebSocket>;
  pending: Map<number, PendingEntry>;
  seq: number;
  port: number | null;
  starting: Promise<string | null> | null;
  closing: boolean;
  wss: WebSocketServer | null;
  server: http.Server | null;

  constructor({ webRoot, onMessage, getSnapshot, getMetrics, onApiMetric, onClientChange, extraApi, log }: HubOptions) {
    this.webRoot = webRoot;
    this.onMessage = onMessage;
    this.getSnapshot = getSnapshot;
    this.getMetrics = getMetrics;
    this.onApiMetric = onApiMetric;
    this.onClientChange = onClientChange;
    this.extraApi = extraApi;
    this.log = log;
    this.clients = new Set();
    this.pending = new Map();
    this.seq = 0;
    this.port = null;
    this.starting = null;
    this.closing = false;
    this.wss = null;
    this.server = null;
  }

  get url(): string | null {
    return this.port ? `http://localhost:${this.port}/` : null;
  }

  get connected(): boolean {
    return this.clients.size > 0;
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

  closeAll(): void {
    this.closing = true;
    this.closeLocal();
  }

  async start(_opts?: Record<string, unknown>): Promise<string | null> {
    if (!this.starting) this.starting = this._listen();
    return this.starting;
  }

  _listen(): Promise<string | null> {
    return this._listenLocal();
  }

  async _listenLocal(): Promise<string | null> {
    const first = Number(process.env.SKISS_PORT || process.env.WHITEBOARD_PORT || 3737);
    for (let port = first; port < first + 20; port++) {
      try {
        await this._tryPort(port);
        this.port = port;
        this.log(`board server on ${this.url}`);
        return this.url;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EADDRINUSE") throw err;
      }
    }
    throw new Error("No free port for the Skiss server");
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
        this.log(`api ${p}: ${msg}`);
        if (!res.headersSent) json(res, he.status === 401 ? 401 : he.status === 403 ? 403 : 502, { error: msg });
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
        "content-type": MIME_TYPES[path.extname(file)] || "application/octet-stream",
        "cache-control": p === "/index.html" ? "no-cache" : "max-age=3600",
      });
      res.end(data);
    });
  }

  async _api(req: http.IncomingMessage, res: http.ServerResponse, p: string): Promise<void> {
    if (this.extraApi && (await this.extraApi(req, res, p))) return;
    const origin = req.headers.origin;
    const okOrigin = !origin || origin === `http://localhost:${this.port}` || origin === `http://127.0.0.1:${this.port}`;
    if (!okOrigin || req.headers["x-wb"] !== "1") { res.writeHead(403).end(); return; }
    if (req.method === "GET" && p === "/api/metrics") {
      json(res, 200, this.getMetrics ? this.getMetrics() : { turns: [] });
      return;
    }
    res.writeHead(404).end();
  }

  _onConnection(ws: WebSocket): void {
    this.clients.add(ws);
    this.log(`page connected (${this.clients.size})`);
    ws.send(JSON.stringify({ type: "snapshot", ...this.getSnapshot() }));
    if (!this.closing) this.onClientChange?.(this.clients.size);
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
      if (this.clients.size === 0) {
        for (const [seq, entry] of this.pending) { this.pending.delete(seq); entry.done({ seq, dropped: true }); }
      }
      if (!this.closing) this.onClientChange?.(this.clients.size);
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

export function json(res: http.ServerResponse, status: number, obj: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(obj));
}

export function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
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
