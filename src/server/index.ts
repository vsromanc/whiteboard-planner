// Whiteboard MCP server: the tools and their state handling.
//
// Claude Code starts this over stdio. The first tool call starts a small local
// web server with the board page. Claude drives the session with the tools
// below; the page animates every change at a human pace and only then lets the
// tool call return.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { z } from "./zod.js";
import type { z as zodTypes } from "zod";
import crypto from "node:crypto";
import type { McpServer, RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { Board, KINDS, KIND_NAMES, COLORS, ICONS, ITEM_TYPES, SIDES, type SerializedBoardState } from "./board.js";
import { Hub, type AckResult } from "./hub.js";
import { Metrics } from "./metrics.js";
import type {
  ApiMetricEvent,
  BoardSnapshot,
  ClientToServerMessage,
  LayoutFile,
  MetricBreakdown,
  MetricsSnapshot,
  RecentBoard,
  Rect,
  SavedFiles,
  TranscriptEntry,
  ViewportInfo,
} from "../shared/types.js";

export { Board } from "./board.js";
export { Hub } from "./hub.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(process.env.WHITEBOARD_WEB_ROOT || path.join(here, "web"));
const log = (...a: unknown[]): void => console.error("[whiteboard]", ...a);

export interface InboxItem {
  text: string;
  source: "spoke" | "typed" | "button" | "tab" | "annotate";
  finish?: boolean;
  instruction?: string;
  cancel?: boolean;
  closed?: boolean;
  image?: { data: string; mimeType: string } | null;
}

export interface HubHandlers {
  getSnapshot: () => BoardSnapshot;
  getMetrics: () => MetricsSnapshot;
  onApiMetric: (ev: ApiMetricEvent) => void;
  onMessage: (msg: ClientToServerMessage) => void;
  onClientChange: (count: number) => void;
}

export interface ServerState {
  board?: Board;
  inbox?: InboxItem[];
  inboxWaiter?: (() => void) | null;
  transcript?: TranscriptEntry[];
  lastSeenUser?: Map<string, string>;
  listening?: boolean;
  cutIn?: boolean;
  title?: string;
  viewedDrawing?: string | null;
  userDrawingEvents?: string[];
  projectDir?: string | null;
  viewport?: ViewportInfo | null;
  metrics?: Metrics;
  hub?: Hub | null;
  handlers?: HubHandlers;
  sessionActive?: boolean;
  closedReason?: "cancel" | "closed" | "finished" | null;
  closeTimer?: ReturnType<typeof setTimeout> | null;
  finishInstruction?: string | null;
}

type ZodRawShape = Record<string, zodTypes.ZodTypeAny>;

interface StoredToolDef {
  config: {
    description: string;
    inputSchema: ZodRawShape;
  };
  handler: (args: Record<string, unknown>) => Promise<CallToolResult>;
}

// The launcher (shim.ts) owns the MCP connection and calls install() again
// each time this file is rebuilt, so new code takes effect without
// restarting Claude. install() registers every tool and returns their
// handles so the launcher can swap them out next time.
export function install(server: McpServer, S: ServerState): RegisteredTool[] {
  const isAntigravity =
    /^antigravity$/i.test(process.env.WHITEBOARD_HOST || "") ||
    process.env.__CFBundleIdentifier === "com.google.antigravity" ||
    Boolean(process.env.ANTIGRAVITY_AGENT || process.env.ANTIGRAVITY_LS_ADDRESS);
  const hostName = process.env.WHITEBOARD_HOST || (isAntigravity ? "Antigravity" : "Claude");
  const hostProduct = isAntigravity ? "Antigravity" : "Claude Code";
  const defaultListenTimeout = Math.min(
    1800,
    Math.max(5, Number(process.env.WHITEBOARD_LISTEN_TIMEOUT) || (isAntigravity ? 120 : 600)),
  );
  const rawCloseGrace = process.env.WHITEBOARD_CLOSE_GRACE_MS;
  const parsedCloseGrace = rawCloseGrace !== undefined && rawCloseGrace !== "" ? Number(rawCloseGrace) : NaN;
  const closeGraceMs = Number.isFinite(parsedCloseGrace) && parsedCloseGrace >= 0 ? parsedCloseGrace : 2500;
  const singleTool =
    process.env.WHITEBOARD_SINGLE_TOOL === "1" ||
    (process.env.WHITEBOARD_SINGLE_TOOL !== "0" && /^antigravity$/i.test(process.env.WHITEBOARD_HOST || ""));

  const tools: RegisteredTool[] = [];
  const defs = new Map<string, StoredToolDef>();

  // Everything that must survive a hot reload lives on S, which the launcher
  // keeps: the board, the chat, the inbox and the live web server. A board
  // made by older code is moved over to the new Board class.
  if (!S.board) S.board = new Board();
  else if (!(S.board instanceof Board)) S.board = Object.assign(new Board(), S.board);
  const board = S.board;
  S.inbox ??= [];
  S.inboxWaiter ??= null;
  S.transcript ??= [];
  S.lastSeenUser ??= new Map();
  S.listening ??= false;
  S.cutIn ??= false;
  S.title ??= "Whiteboard";
  S.viewedDrawing ??= null;
  S.userDrawingEvents ??= [];
  S.projectDir ??= null;
  S.viewport ??= null;
  S.finishInstruction ??= null;
  board.viewport = S.viewport;
  board.ensureMigrated(S.title && S.title !== "Whiteboard" ? S.title : "Overview");

  function updateViewport(vp: ViewportInfo | undefined | null): void {
    if (!vp || !Number.isFinite(vp.width) || !Number.isFinite(vp.height) || vp.width <= 0 || vp.height <= 0) return;
    const zoom = Number.isFinite(vp.zoom) && vp.zoom > 0 ? Math.round(vp.zoom * 100) / 100 : 1;
    const next: ViewportInfo = {
      width: Math.round(vp.width),
      height: Math.round(vp.height),
      zoom,
      ...(Number.isFinite(vp.scrollX) ? { scrollX: Math.round(vp.scrollX!) } : {}),
      ...(Number.isFinite(vp.scrollY) ? { scrollY: Math.round(vp.scrollY!) } : {}),
    };
    S.viewport = next;
    board.viewport = next;
  }
  const resolveDir = (d: string): string => path.resolve(d.replace(/^~(?=\/|$)/, process.env.HOME || "~"));
  const workDir = (override?: string): string => (override ? resolveDir(override) : S.projectDir || process.cwd());

  interface DiscoveredBoard extends RecentBoard {
    excalidrawPath: string;
    statePath: string;
    planPath: string;
  }

  function fallbackBoardTitle(id: string): string {
    const m = /^board-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-\d{2}$/.exec(id);
    if (m) return `Board ${m[1]} ${m[2]}:${m[3]}`;
    return id
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }

  function extractPlanTitle(planPath: string): string | null {
    try {
      const content = fs.readFileSync(planPath, "utf8");
      const m = /^\s*#\s+(.+)$/m.exec(content);
      return m ? m[1].trim() : null;
    } catch {
      return null;
    }
  }

  function extractStateTitle(statePath: string): string | null {
    try {
      const parsed = JSON.parse(fs.readFileSync(statePath, "utf8")) as { title?: unknown };
      if (typeof parsed?.title === "string") {
        const t = parsed.title.trim();
        if (t && t !== "Whiteboard") return t;
      }
    } catch { /* ignore */ }
    return null;
  }

  function discoverRecentBoards(projectDir: string, limit = 5): DiscoveredBoard[] {
    const dir = path.join(projectDir, "whiteboard");
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return [];
    }
    const entries: DiscoveredBoard[] = [];
    for (const file of names) {
      if (!file.endsWith(".excalidraw")) continue;
      const excalidrawPath = path.join(dir, file);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(excalidrawPath);
        if (!stat.isFile()) continue;
      } catch {
        continue;
      }
      const id = file.slice(0, -".excalidraw".length);
      if (!id) continue;
      const statePath = path.join(dir, `${id}-state.json`);
      const planPath = path.join(dir, `${id}-plan.md`);
      const hasState = fs.existsSync(statePath);
      const hasPlan = fs.existsSync(planPath);
      const title =
        (hasState ? extractStateTitle(statePath) : null) ||
        (hasPlan ? extractPlanTitle(planPath) : null) ||
        fallbackBoardTitle(id);
      entries.push({
        id,
        title,
        updatedAt: stat.mtimeMs,
        hasPlan,
        hasState,
        excalidrawPath,
        statePath,
        planPath,
      });
    }
    entries.sort((a, b) => b.updatedAt - a.updatedAt);
    return entries.slice(0, limit);
  }

  function listRecentBoards(projectDir: string, limit = 5): RecentBoard[] {
    return discoverRecentBoards(projectDir, limit).map(({ id, title, updatedAt, hasPlan, hasState }) => ({
      id,
      title,
      updatedAt,
      hasPlan,
      hasState,
    }));
  }

  function rewriteLegacyExcalidraw(rawElements: unknown[], boardTitle: string): {
    elements: unknown[];
    summary: Array<{ id: string; desc: string }>;
  } {
    const active = rawElements.filter(
      (el): el is Record<string, unknown> => Boolean(el && typeof el === "object" && !(el as Record<string, unknown>).isDeleted),
    );
    const idMap = new Map<string, string>();
    for (const el of active) {
      if (typeof el.id === "string" && el.id.startsWith("wb:")) {
        idMap.set(el.id, `resumed:${el.id.slice(3)}`);
      }
    }
    const mapId = (v: unknown): unknown => (typeof v === "string" && idMap.has(v) ? idMap.get(v) : v);

    const rewritten = active.map((el) => {
      const next: Record<string, unknown> = { ...el };
      if (typeof next.id === "string") next.id = mapId(next.id);
      if (typeof next.containerId === "string") next.containerId = mapId(next.containerId);
      if (typeof next.frameId === "string") next.frameId = mapId(next.frameId);
      if (Array.isArray(next.boundElements)) {
        next.boundElements = next.boundElements.map((b) => {
          if (b && typeof b === "object") {
            const rec = b as Record<string, unknown>;
            return { ...rec, id: mapId(rec.id) };
          }
          return b;
        });
      }
      if (next.startBinding && typeof next.startBinding === "object") {
        const sb = next.startBinding as Record<string, unknown>;
        next.startBinding = { ...sb, elementId: mapId(sb.elementId) };
      }
      if (next.endBinding && typeof next.endBinding === "object") {
        const eb = next.endBinding as Record<string, unknown>;
        next.endBinding = { ...eb, elementId: mapId(eb.elementId) };
      }
      if (next.customData && typeof next.customData === "object") {
        const cd = { ...(next.customData as Record<string, unknown>) };
        delete cd.wb;
        next.customData = Object.keys(cd).length ? cd : undefined;
      }
      return next;
    });

    const summary: Array<{ id: string; desc: string }> = [];
    for (const el of rewritten) {
      if (el.type === "text" && typeof el.text === "string" && el.text.trim()) {
        const id = typeof el.id === "string" ? el.id : `text-${summary.length}`;
        summary.push({ id, desc: `text "${el.text.trim().replace(/\s+/g, " ").slice(0, 80)}"` });
        if (summary.length >= 25) break;
      }
    }
    if (!summary.length) {
      summary.push({ id: "resumed-board", desc: `resumed board "${boardTitle}"` });
    }
    return { elements: rewritten, summary };
  }
  if (!S.metrics) S.metrics = new Metrics({ host: hostName, title: S.title, projectDir: workDir() });
  else if (!(S.metrics instanceof Metrics)) S.metrics = Object.assign(new Metrics({ host: hostName, title: S.title, projectDir: workDir() }), S.metrics);
  const metrics = S.metrics;
  const inbox = S.inbox;
  const transcript = S.transcript;

  function pushInbox(item: InboxItem): void {
    inbox.push(item);
    if (S.inboxWaiter) { const w = S.inboxWaiter; S.inboxWaiter = null; w(); }
  }

  // The web server outlives reloads; it asks the current code what to do.
  if (S.hub && (typeof S.hub.closeAll !== "function" || typeof S.hub.closeRelay !== "function")) {
    if (typeof S.hub.closeAll === "function") {
      S.hub.closeAll();
    } else {
      S.hub.closing = true;
      if (S.hub._relayReconnectTimer) {
        clearTimeout(S.hub._relayReconnectTimer);
        S.hub._relayReconnectTimer = null;
      }
      try { S.hub.relayWs?.close(); } catch { /* ignore */ }
      for (const ws of S.hub.clients || []) {
        try { ws.close(); } catch { /* ignore */ }
      }
      try { S.hub.wss?.close(); } catch { /* ignore */ }
      try { S.hub.server?.close(); } catch { /* ignore */ }
    }
    S.hub = null;
  }
  S.hub ??= new Hub({
    webRoot,
    log,
    getSnapshot: () => S.handlers!.getSnapshot(),
    getMetrics: () => S.handlers!.getMetrics(),
    onApiMetric: (ev) => S.handlers!.onApiMetric(ev),
    onMessage: (msg) => S.handlers!.onMessage(msg),
    onClientChange: (count) => S.handlers!.onClientChange(count),
  });
  const hub = S.hub;
  hub.getMetrics = () => S.handlers!.getMetrics();
  hub.onApiMetric = (ev) => S.handlers!.onApiMetric(ev);
  hub.onClientChange = (count) => S.handlers!.onClientChange(count);
  S.sessionActive ??= hub.connected;
  S.closedReason ??= null;
  S.closeTimer ??= null;
  const pushMetrics = (): void => hub.broadcast({ type: "metrics", metrics: metrics.snapshot() });

  function clearCloseTimer(): void {
    if (S.closeTimer) {
      clearTimeout(S.closeTimer);
      S.closeTimer = null;
    }
  }

  function drainStopItems(): void {
    let removed = false;
    for (let i = inbox.length - 1; i >= 0; i--) {
      if (inbox[i].cancel || inbox[i].closed) {
        inbox.splice(i, 1);
        removed = true;
      }
    }
    if (removed && inbox.length === 0) S.cutIn = false;
  }

  let currentBreakdown: MetricBreakdown | null = null;
  const toolDetail = (name: string, a: Record<string, unknown> = {}): string => {
    if (name === "say") return String(a.text || "").slice(0, 50);
    if (name === "connect") return `${String(a.from || "")}->${String(a.to || "")}`;
    if (name === "draw") return a.id ? `${String(a.type)}:${String(a.id)}` : String(a.type || "");
    if (name === "open_board") return String(a.title || (a.fresh ? "fresh" : ""));
    if (name === "new_drawing") return String(a.title || a.id || "");
    if (name === "switch_drawing") return String(a.id || "");
    if (name === "group") return String(a.label || a.id || "");
    if (name === "annotate") return String(a.target || "");
    if (name === "mark") return `${String(a.target || "")}:${String(a.mark || "")}`;
    if (name === "style" || name === "highlight") return Array.isArray(a.ids) ? a.ids.join(",") : "";
    if (name === "focus_view") return Array.isArray(a.ids) ? a.ids.join(",") : String(a.drawing || "active");
    if (name === "set_direction") return a.root ? `${String(a.direction || "TB")}:${String(a.root)}` : String(a.direction || "");
    return String(a.id || a.target || "");
  };
  const DRAW_TOOLS = new Set([
    "new_drawing", "switch_drawing", "focus_view",
    "add_component", "draw", "draw_raw", "connect", "group", "annotate",
    "update", "style", "move", "mark", "remove", "highlight", "set_direction", "clear_board",
  ]);

  function reg<TShape extends ZodRawShape>(
    name: string,
    config: { description: string; inputSchema: TShape },
    handler: (args: zodTypes.infer<zodTypes.ZodObject<TShape>>) => Promise<CallToolResult>,
  ): void {
    const timedHandler = async (args: Record<string, unknown>): Promise<CallToolResult> => {
      if (DRAW_TOOLS.has(name)) {
        const stop = consumeStop();
        if (stop) return text(stopMessage(stop));
        if (!hub.connected && (S.closedReason === "closed" || S.closedReason === "cancel")) {
          return text(stopMessage(S.closedReason));
        }
      }
      if (DRAW_TOOLS.has(name) && (S.cutIn || inbox.length > 0)) {
        return text("Stopped: the user cut in and is talking over you. Stop drawing and call listen() now to hear their correction.");
      }
      const handle = metrics.onToolStart(name, toolDetail(name, args));
      currentBreakdown = null;
      try {
        return await handler(args as zodTypes.infer<zodTypes.ZodObject<TShape>>);
      } finally {
        metrics.onToolEnd(handle, currentBreakdown);
        currentBreakdown = null;
        pushMetrics();
      }
    };
    defs.set(name, { config, handler: timedHandler });
  }

  S.handlers = {
    getSnapshot: (): BoardSnapshot => ({
      layout: board.layout(),
      userElements: board.userElements,
      transcript,
      listening: Boolean(S.listening),
      title: S.title,
      host: hostName,
      hostProduct,
      recentBoards: listRecentBoards(workDir(), 5),
      metrics: metrics.snapshot(),
    }),
    getMetrics: (): MetricsSnapshot => metrics.snapshot(),
    onApiMetric(ev: ApiMetricEvent): void {
      metrics.onApiMetric(ev);
      pushMetrics();
    },
    onMessage(msg: ClientToServerMessage): void {
      if (msg.type === "user_message" && typeof msg.text === "string" && msg.text.trim()) {
        const userText = msg.text.trim();
        const entry: TranscriptEntry = { who: "user", text: userText, at: Date.now() };
        transcript.push(entry);
        hub.broadcast({ type: "transcript", entry });
        metrics.onUserMessage({ text: userText, source: msg.source === "voice" ? "voice" : "typed", clientTiming: msg.timing || null });
        pushMetrics();
        if (!S.listening) {
          S.cutIn = true;
          hub.interruptPending();
        }
        pushInbox({ text: userText, source: msg.source === "voice" ? "spoke" : "typed" });
      } else if (msg.type === "interrupt") {
        S.cutIn = true;
        hub.interruptPending();
      } else if (msg.type === "finish") {
        const instruction = typeof msg.instruction === "string" ? msg.instruction.trim() : "";
        const label = instruction ? `Done: ${instruction}` : "(pressed Done)";
        const entry: TranscriptEntry = { who: "user", text: label, at: Date.now() };
        transcript.push(entry);
        hub.broadcast({ type: "transcript", entry });
        metrics.onUserMessage({ text: label, source: "button" });
        pushMetrics();
        S.finishInstruction = instruction || null;
        if (!S.listening) {
          S.cutIn = true;
          hub.interruptPending();
        }
        pushInbox({ text: label, source: "button", finish: true, ...(instruction ? { instruction } : {}) });
      } else if (msg.type === "cancel") {
        clearCloseTimer();
        S.sessionActive = false;
        S.closedReason = "cancel";
        S.finishInstruction = null;
        const entry: TranscriptEntry = { who: "user", text: "(cancelled whiteboard)", at: Date.now() };
        transcript.push(entry);
        hub.broadcast({ type: "transcript", entry });
        metrics.onUserMessage({ text: "(cancelled whiteboard)", source: "button" });
        pushMetrics();
        S.cutIn = true;
        pushInbox({ text: "(cancelled whiteboard)", source: "button", cancel: true });
        hub.interruptPending();
        hub.broadcast({ type: "cancelled" });
        setTimeout(focusHost, 400);
      } else if (msg.type === "resume_board" && typeof msg.id === "string") {
        const entry = discoverRecentBoards(workDir(), 20).find((b) => b.id === msg.id);
        if (!entry) return;
        if (!S.listening) {
          S.cutIn = true;
          hub.interruptPending();
        }

        let restoredSemantic = false;
        if (entry.hasState) {
          try {
            const parsed = JSON.parse(fs.readFileSync(entry.statePath, "utf8")) as SerializedBoardState;
            if (parsed && parsed.version === 1) {
              board.importState(parsed);
              restoredSemantic = true;
            }
          } catch (err) {
            log(`failed to restore state ${entry.statePath}:`, err instanceof Error ? err.message : String(err));
          }
        }

        if (!restoredSemantic) {
          board.reset();
          try {
            const scene = JSON.parse(fs.readFileSync(entry.excalidrawPath, "utf8")) as { elements?: unknown[] };
            const rawEls = Array.isArray(scene?.elements) ? scene.elements : [];
            const legacy = rewriteLegacyExcalidraw(rawEls, entry.title);
            board.userElements = legacy.elements;
            board.userSummary = legacy.summary;
          } catch (err) {
            log(`failed to load legacy board ${entry.excalidrawPath}:`, err instanceof Error ? err.message : String(err));
          }
        }

        S.lastSeenUser = new Map(board.userSummary.map((u) => [u.id, u.desc]));
        S.viewedDrawing = null;
        S.userDrawingEvents = [];
        S.title = entry.title;
        metrics.title = S.title;
        hub.broadcast({ type: "title", title: S.title });
        hub.broadcast({ type: "snapshot", ...S.handlers!.getSnapshot() });

        let planExcerpt = "";
        if (entry.hasPlan) {
          try {
            const rawPlan = fs.readFileSync(entry.planPath, "utf8").trim();
            planExcerpt = rawPlan.length > 2500 ? `${rawPlan.slice(0, 2500)}\n…(truncated)` : rawPlan;
          } catch { /* ignore */ }
        }

        const label = `Resumed "${entry.title}"`;
        const tEntry: TranscriptEntry = { who: "user", text: label, at: Date.now() };
        transcript.push(tEntry);
        hub.broadcast({ type: "transcript", entry: tEntry });
        metrics.onUserMessage({ text: label, source: "button" });
        pushMetrics();

        const promptLines = [
          `The user clicked Resume for the saved board "${entry.title}" (${path.relative(workDir(), entry.excalidrawPath)}${entry.hasPlan ? `, plan: ${path.relative(workDir(), entry.planPath)}` : ""}).`,
          restoredSemantic
            ? `Full editable board state was restored:\n${board.summary()}`
            : `Legacy Excalidraw elements were loaded onto the canvas for the user to see and edit.`,
          ...(planExcerpt ? [`Saved plan excerpt:\n${planExcerpt}`] : []),
          "Do NOT call open_board(fresh: true) or clear the board — it is already loaded on screen. Briefly welcome the user back to this board and ask what they would like to revise or explore next.",
        ];
        pushInbox({ text: promptLines.join("\n\n"), source: "button" });
      } else if (msg.type === "focus_drawing" && typeof msg.id === "string") {
        S.viewedDrawing = msg.id === "all" ? null : msg.id;
      } else if (msg.type === "create_drawing" && typeof msg.title === "string") {
        const defaultMainTitle = S.title && S.title !== "Whiteboard" ? S.title : "Overview";
        const created = board.newDrawing({ title: msg.title }, defaultMainTitle);
        S.viewedDrawing = created.id;
        S.userDrawingEvents?.push(`User created a new side-by-side drawing "${created.title}" (id: ${created.id}) and switched to it.`);
        const layout = board.layout();
        hub.broadcast({ type: "step", seq: 0, layout });
        hub.broadcast({ type: "focus_drawing", id: created.id });
      } else if (msg.type === "metric" && msg.kind === "speech_done") {
        metrics.onSpeechDone(msg);
        pushMetrics();
      } else if (msg.type === "viewport") {
        updateViewport(msg);
      } else if (msg.type === "user_board") {
        board.userElements = Array.isArray(msg.elements) ? msg.elements : [];
        board.userSummary = Array.isArray(msg.summary) ? msg.summary : [];
        for (const m of msg.moved || []) {
          board.pin(m.id, m.x, m.y);
        }
      } else if (msg.type === "user_annotation") {
        const prompt = typeof msg.prompt === "string" ? msg.prompt.trim() : "";
        const summary = Array.isArray(msg.summary)
          ? msg.summary.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
          : [];
        const targets = Array.isArray(msg.targets)
          ? msg.targets.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
          : [];
        const drawingIds = Array.isArray(msg.drawingIds)
          ? msg.drawingIds.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
          : [];
        const png = typeof msg.png === "string" && msg.png.length > 0 ? msg.png : null;

        if (!prompt && summary.length === 0 && !png) return;

        const entry: TranscriptEntry = {
          who: "user",
          text: prompt || "(annotated the board)",
          at: Date.now(),
          isAnnotation: true,
        };
        transcript.push(entry);
        hub.broadcast({ type: "transcript", entry });
        metrics.onUserMessage({
          text: prompt ? `[annotate] ${prompt}` : "[annotate] (visual markup)",
          source: "annotate",
        });
        pushMetrics();
        if (!S.listening) {
          S.cutIn = true;
          hub.interruptPending();
        }

        const lines: string[] = [
          prompt
            ? `The user annotated the board by hand and wrote: "${prompt}"`
            : "The user annotated the board by hand (without an extra text prompt) to show what they want changed.",
        ];
        if (drawingIds.length > 0) {
          const dDesc = drawingIds.map((id) => {
            const d = board.drawings.get(id);
            return d ? `"${d.title}" (${d.id})` : id;
          });
          lines.push(`Annotated drawing(s): ${dDesc.join(", ")}`);
        }
        if (targets.length > 0) {
          lines.push(`Board elements touched/referenced by annotations: ${targets.join(", ")}`);
        }
        if (summary.length > 0) {
          lines.push(`Annotation strokes/marks:\n- ${summary.join("\n- ")}`);
        }
        if (png) {
          lines.push(
            "Inspect the attached annotated screenshot closely (look for colored freehand circles, cross-outs, arrows, sketches, or handwritten notes), briefly acknowledge what you see, and revise the board accordingly. (The user's temporary markup clears automatically when you draw.)",
          );
        }
        pushInbox({
          text: lines.join("\n\n"),
          source: "annotate",
          image: png ? { data: png, mimeType: "image/png" } : null,
        });
      }
    },
    onClientChange(count: number): void {
      if (count > 0) {
        clearCloseTimer();
        S.sessionActive = true;
        S.closedReason = null;
        drainStopItems();
        return;
      }
      if (!S.sessionActive) return;
      clearCloseTimer();
      const fire = (): void => {
        S.closeTimer = null;
        if (hub.connected || !S.sessionActive) return;
        S.sessionActive = false;
        S.closedReason = "closed";
        const entry: TranscriptEntry = { who: "user", text: "(closed whiteboard)", at: Date.now() };
        transcript.push(entry);
        metrics.onUserMessage({ text: "(closed whiteboard)", source: "tab" });
        pushMetrics();
        S.cutIn = true;
        pushInbox({ text: "(closed whiteboard)", source: "tab", closed: true });
        hub.interruptPending();
      };
      if (closeGraceMs === 0) fire();
      else S.closeTimer = setTimeout(fire, closeGraceMs);
    },
  };

  // Bring the app the host runs in (terminal, editor or desktop app)
  // back to the front, so the user lands next to the plan.
  function focusHost(): void {
    if (process.env.WHITEBOARD_NO_OPEN || process.platform !== "darwin") return;
    const bundle = process.env.__CFBundleIdentifier;
    const termProgram = process.env.TERM_PROGRAM || "";
    const appMap: Record<string, string> = {
      Apple_Terminal: "Terminal",
      "iTerm.app": "iTerm",
      vscode: "Visual Studio Code",
      WezTerm: "WezTerm",
      ghostty: "Ghostty",
    };
    const app = appMap[termProgram];
    const args = bundle ? ["-b", bundle] : app ? ["-a", app] : null;
    if (!args) return;
    try {
      const child = spawn("open", args, { stdio: "ignore", detached: true });
      child.on("error", () => {});
      child.unref();
    } catch { /* ignore */ }
  }

  function openBrowser(url: string): boolean {
    if (process.env.WHITEBOARD_NO_OPEN) return false;
    const [cmd, args]: [string, string[]] =
      process.platform === "darwin" ? ["open", [url]]
      : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
      : ["xdg-open", [url]];
    try {
      const child = spawn(cmd, args, { stdio: "ignore", detached: true });
      child.on("error", () => {});
      child.unref();
      return true;
    } catch {
      return false;
    }
  }

  const text = (t: string): CallToolResult => ({ content: [{ type: "text" as const, text: t }] });
  const fail = (t: string): CallToolResult => ({ content: [{ type: "text" as const, text: t }], isError: true });

  function noPageHint(res: AckResult): string {
    return res.noPage ? ` (No board tab is open, so nothing was shown. Ask the user to open ${hub.url} or call open_board.)` : "";
  }

  const CUT_IN = " The user has started talking over you, so stop here and call listen() now to hear them.";
  const CANCELLED_MSG =
    "The user cancelled the whiteboard session and returned to the chat without saving a plan. " +
    "Do not call say(), finish_plan(), or listen(). Stop using whiteboard tools and respond briefly in the chat to continue normally.";
  const CLOSED_MSG =
    "The user closed the whiteboard tab, so the whiteboard session has ended without saving a plan. " +
    "Do not call say(), finish_plan(), listen(), or open_board() again unless the user asks. " +
    "Stop using whiteboard tools and reply briefly in the chat to continue normally.";

  function consumeStop(): "cancel" | "closed" | null {
    if (inbox.some((m) => m.cancel)) {
      inbox.length = 0;
      S.cutIn = false;
      return "cancel";
    }
    if (inbox.some((m) => m.closed)) {
      inbox.length = 0;
      S.cutIn = false;
      return "closed";
    }
    return null;
  }

  function stopMessage(kind: "cancel" | "closed"): string {
    return kind === "cancel" ? CANCELLED_MSG : CLOSED_MSG;
  }

  // Push the current layout to the page and wait until it has been drawn.
  async function drawStep(note: string, computeMs = 0): Promise<CallToolResult> {
    await hub.start();
    const layoutT0 = Date.now();
    const layout = board.layout();
    const layoutMs = Date.now() - layoutT0;
    const ackT0 = Date.now();
    const res = await hub.request({ type: "step", layout }, 120000);
    const pageAckMs = Date.now() - ackT0;
    if (res.viewport) updateViewport(res.viewport);
    currentBreakdown = {
      computeMs: computeMs + layoutMs,
      layoutMs,
      pageAckMs,
      ...(res.timing || {}),
    };
    const stop = consumeStop();
    if (stop) return text(stopMessage(stop));
    const rep = board.viewportReport();
    let spaceHint = "";
    if (rep && rep.crowded && rep.elementCount >= 3) {
      const fitPct = Math.round(rep.fitZoom * 100);
      const advice = rep.tooWide
        ? 'Try set_direction("TB"), branching around a core box instead of a long chain, splitting details into new_drawing, or zooming in with focus_view.'
        : rep.tooTall
          ? "Try splitting deeper details into a side-by-side new_drawing, or zooming in on a section with focus_view."
          : "Try shorter labels, splitting details into a side-by-side new_drawing, or zooming in on a section with focus_view.";
      spaceHint = `\n[Space note: Active drawing is ${rep.drawingW}×${rep.drawingH} px vs ${rep.viewportW}×${rep.viewportH} px viewport (fit zoom ${fitPct}%). ${advice}]`;
    }
    return text(`${note}${noPageHint(res)}${res.interrupted || S.cutIn ? CUT_IN : ""}${spaceHint}`);
  }

  function guard<TArgs>(fn: (args: TArgs) => Promise<CallToolResult>): (args: TArgs) => Promise<CallToolResult> {
    return async (args: TArgs) => {
      try { return await fn(args); }
      catch (err) { return fail(err instanceof Error ? err.message : String(err)); }
    };
  }

  const kindList = Object.keys(KINDS).join(", ");
  const colorNames = Object.keys(COLORS).join(", ");
  const color = z.string().describe(`A colour name (${colorNames}) or a hex like #1971c2`);

  // Every style option the editor's properties panel has.
  const look = z
    .object({
      color: color.optional().describe("Shorthand: sets the stroke and a matching light fill"),
      stroke_color: color.optional(),
      background_color: z.string().optional().describe("Fill colour: a colour name, hex, or 'none'"),
      fill: z.enum(["hachure", "cross-hatch", "solid", "zigzag"]).optional(),
      stroke_width: z.union([z.enum(["thin", "bold", "extra"]), z.number()]).optional(),
      stroke_style: z.enum(["solid", "dashed", "dotted"]).optional(),
      sloppiness: z.enum(["architect", "artist", "cartoonist"]).optional().describe("architect = neat lines, cartoonist = very rough"),
      edges: z.enum(["sharp", "round"]).optional(),
      opacity: z.number().min(0).max(100).optional(),
      font: z.enum(["hand", "normal", "heading", "code"]).optional(),
      font_size: z.union([z.enum(["small", "medium", "large", "xl"]), z.number()]).optional(),
      text_align: z.enum(["left", "center", "right"]).optional(),
      text_color: color.optional(),
      start_arrowhead: z.enum(["none", "arrow", "bar", "dot", "circle", "circle_outline", "triangle", "triangle_outline", "diamond", "diamond_outline", "crowfoot_one", "crowfoot_many", "crowfoot_one_or_many"]).optional(),
      end_arrowhead: z.enum(["none", "arrow", "bar", "dot", "circle", "circle_outline", "triangle", "triangle_outline", "diamond", "diamond_outline", "crowfoot_one", "crowfoot_many", "crowfoot_one_or_many"]).optional(),
      link: z.string().optional().describe("A URL or internal drawing link like '#drawing:<drawing_id>' to navigate to another drawing when clicked"),
      locked: z.boolean().optional(),
    })
    .optional()
    .describe("Style, like the editor's properties panel. Only set what you want to change.");

  const place = z
    .object({
      relative_to: z.string().describe("Id of anything on the board: a box, item, group, note or arrow"),
      side: z.enum(SIDES).optional().describe("below (default), above, left, right, inside (a group or box), or over (on top of it)"),
      align: z.enum(["start", "center", "end"]).optional().describe("Line up with the anchor's left/top edge (start), centre, or right/bottom edge (end)"),
      gap: z.number().optional().describe("Space between them in pixels (default about 16-20)"),
    })
    .optional()
    .describe("Where to put it, relative to something already on the board. Things placed on a box's side move with that box.");

  async function loadImage(src: string): Promise<LayoutFile & { aspect: number }> {
    let buf: Buffer;
    let mime: string | undefined;
    if (/^data:/.test(src)) {
      const m = /^data:([^;,]+)((?:;[^;,]*)*),(.*)$/s.exec(src);
      if (!m) throw new Error("Bad data: URL.");
      mime = m[1];
      buf = /;base64/i.test(m[2]) ? Buffer.from(m[3], "base64") : Buffer.from(decodeURIComponent(m[3]));
    } else if (/^https?:\/\//.test(src)) {
      const res = await fetch(src);
      if (!res.ok) throw new Error(`Could not download the image (${res.status}).`);
      mime = (res.headers.get("content-type") || "").split(";")[0];
      buf = Buffer.from(await res.arrayBuffer());
    } else {
      const p = path.resolve(workDir(), src.replace(/^~(?=\/)/, process.env.HOME || "~"));
      buf = fs.readFileSync(p);
      const ext = path.extname(p).toLowerCase();
      const mimeMap: Record<string, string> = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".gif": "image/gif",
        ".svg": "image/svg+xml",
        ".webp": "image/webp",
      };
      mime = mimeMap[ext];
    }
    if (buf.length > 4 * 1024 * 1024) throw new Error("That image is over 4 MB; use a smaller one.");
    if (!mime || !mime.startsWith("image/")) {
      if (buf[0] === 0x89 && buf[1] === 0x50) mime = "image/png";
      else if (buf[0] === 0xff && buf[1] === 0xd8) mime = "image/jpeg";
      else if (buf.subarray(0, 3).toString() === "GIF") mime = "image/gif";
      else if (/<svg/i.test(buf.subarray(0, 500).toString())) mime = "image/svg+xml";
      else throw new Error("That file doesn't look like an image.");
    }
    let w = 0;
    let h = 0;
    if (mime === "image/png") { w = buf.readUInt32BE(16); h = buf.readUInt32BE(20); }
    else if (mime === "image/gif") { w = buf.readUInt16LE(6); h = buf.readUInt16LE(8); }
    else if (mime === "image/jpeg") {
      for (let i = 2; i < buf.length - 9;) {
        if (buf[i] !== 0xff) break;
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          h = buf.readUInt16BE(i + 5);
          w = buf.readUInt16BE(i + 7);
          break;
        }
        i += 2 + len;
      }
    } else if (mime === "image/svg+xml") {
      const t = buf.toString();
      const vb = /viewBox="[\d.\s-]*?([\d.]+)\s+([\d.]+)"/.exec(t);
      if (vb) { w = +vb[1]; h = +vb[2]; }
    }
    const id = crypto.createHash("sha1").update(buf).digest("hex");
    return { id, mimeType: mime, dataURL: `data:${mime};base64,${buf.toString("base64")}`, aspect: w && h ? w / h : 1 };
  }

  reg(
    "open_board",
    {
      description: "Start the whiteboard and open it in the user's browser. Call this once at the start of a whiteboard session.",
      inputSchema: {
        title: z.string().optional().describe("Short title for the session, shown at the top of the page"),
        fresh: z.boolean().optional().describe("Clear the board and the chat first (default false)"),
        project_dir: z.string().optional().describe("Absolute path to the user's current project/workspace directory, used when saving the board and plan (defaults to the server's working directory)"),
        mode: z.enum(["local", "cloud"]).optional().describe("Where to host the board: 'local' serves the local build on localhost, 'cloud' uses the cloud relay (skiss.dev or url). Omit to keep current/default mode."),
        url: z.string().optional().describe("Custom cloud relay base URL when mode is 'cloud' (e.g. 'http://localhost:8080' or 'https://skiss.dev')"),
      },
    },
    guard(async ({ title: newTitle, fresh, project_dir, mode, url: cloudUrl }) => {
      clearCloseTimer();
      S.closedReason = null;
      drainStopItems();
      const prevUrl = hub.url;
      const url = await hub.start({ retryRelay: Boolean(fresh) || !hub.connected, mode, url: cloudUrl });
      if (prevUrl && url && prevUrl !== url) S.sessionActive = false;
      if (project_dir && project_dir.trim()) {
        S.projectDir = resolveDir(project_dir.trim());
        metrics.setProjectDir(S.projectDir);
      }
      if (fresh) {
        board.reset();
        board.viewport = S.viewport ?? null;
        transcript.length = 0;
        inbox.length = 0;
        S.cutIn = false;
        S.lastSeenUser = new Map();
        S.viewedDrawing = null;
        S.userDrawingEvents = [];
        S.finishInstruction = null;
        S.title = newTitle || "Whiteboard";
        board.defaultDrawingTitle = S.title !== "Whiteboard" ? S.title : "Overview";
        metrics.reset({ title: S.title, host: hostName, projectDir: workDir() });
        hub.broadcast({ type: "snapshot", ...S.handlers!.getSnapshot() });
      } else if (newTitle) {
        S.title = newTitle;
        board.defaultDrawingTitle = newTitle;
        metrics.title = S.title;
        if (board.drawings.size === 1 && board.drawings.has("main")) {
          const main = board.drawings.get("main")!;
          if (!main.explicit && main.title === "Overview") main.title = newTitle;
        }
        hub.broadcast({ type: "title", title: S.title });
      }
      const opened = hub.connected ? "already open" : url && openBrowser(url) ? "opening in the browser" : "could not open a browser";
      // Give a freshly opened tab a moment to connect.
      for (let i = 0; i < 40 && !hub.connected; i++) await new Promise((r) => setTimeout(r, 250));
      if (hub.connected) S.sessionActive = true;
      else if (fresh) S.sessionActive = false;
      if (hub.connected && !S.viewport) {
        for (let i = 0; i < 6 && !S.viewport; i++) await new Promise((r) => setTimeout(r, 50));
      }
      const recent = listRecentBoards(workDir(), 3);
      const recentHint = recent.length
        ? `\nRecent saved boards in whiteboard/: ${recent.map((b) => `"${b.title}"`).join(", ")} (the user can also click Resume on the board).`
        : "";
      const vpHint = S.viewport
        ? `\nCanvas viewport: ${S.viewport.width}×${S.viewport.height} px (keep drawings compact so text stays readable without zooming far out).`
        : "";
      return text(
        `Whiteboard at ${url} (${opened}; ${hub.connected ? "page connected" : "page not connected yet"}).${vpHint}${recentHint}\n` +
          "Tell the user the URL in case the tab did not open. Then greet them with say() and call listen().",
      );
    }),
  );

  reg(
    "say",
    {
      description:
        "Say one short spoken sentence to the user, out loud in a natural voice (and as a caption in the board's chat). " +
        "It returns as soon as you start speaking, so call the drawing tool for what you are saying right away: the pen draws while you talk, like at a real whiteboard. " +
        "The next say() waits for this one to finish. Plain conversational text only: no markdown, no lists.",
      inputSchema: { text: z.string().describe("What to say, as you would say it out loud") },
    },
    guard(async ({ text: t }) => {
      await hub.start();
      const preStop = consumeStop();
      if (preStop) return text(stopMessage(preStop));
      if (!hub.connected && (S.closedReason === "closed" || S.closedReason === "cancel")) {
        return text(stopMessage(S.closedReason));
      }
      if (S.cutIn || inbox.length > 0) return text("Not said: the user cut in and is talking over you. Call listen() now to hear them.");
      const activeD = board.drawings.get(board.activeDrawing);
      const entry: TranscriptEntry = {
        who: "claude",
        text: t,
        at: Date.now(),
        ...(activeD && board.drawings.size > 0 ? { drawingId: activeD.id, drawingTitle: activeD.title } : {}),
      };
      transcript.push(entry);
      const ackT0 = Date.now();
      const res = await hub.request({ type: "say", entry }, 60000);
      currentBreakdown = { pageAckMs: Date.now() - ackT0, ...(res.timing || {}) };
      const postStop = consumeStop();
      if (postStop) return text(stopMessage(postStop));
      if (res.interrupted || S.cutIn) return text("The user cut in while you were talking. Call listen() now to hear them.");
      if (inbox.length) return text(`Said.${noPageHint(res)} The user has sent a message meanwhile; call listen() to read it.`);
      return text(`Saying it.${noPageHint(res)}`);
    }),
  );

  reg(
    "listen",
    {
      description:
        "Wait for the user's next message (spoken with push-to-talk or typed in the board's chat box), hand-drawn board annotations (annotated screenshot + spatial summary + optional prompt), and any changes they drew on the board since the last listen(). Spoken messages come from speech-to-text, so read past small transcription errors. " +
        "Blocks until they send something. Returns immediately if the user cancels or closes the whiteboard tab. Call it whenever it is the user's turn.",
      inputSchema: {
        timeout_seconds: z.number().int().min(5).max(1800).optional().describe("Give up waiting after this long (default 600, or 120 in Antigravity)"),
      },
    },
    guard(async ({ timeout_seconds = defaultListenTimeout }) => {
      await hub.start();
      const immediateStop = consumeStop();
      if (immediateStop) {
        metrics.onListenReturned({ waitedMs: 0, coalesceMs: 0, hadUserMsg: true });
        return text(stopMessage(immediateStop));
      }
      if (!hub.connected && inbox.length === 0 && (S.closedReason === "closed" || S.closedReason === "cancel")) {
        return text(stopMessage(S.closedReason));
      }
      const hadPending = inbox.length > 0;
      let waitedMs = 0;
      if (!hadPending) {
        metrics.onListenWaiting();
        pushMetrics();
        const waitT0 = Date.now();
        S.listening = true;
        hub.broadcast({ type: "listening", on: true });
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => { S.inboxWaiter = null; resolve(); }, timeout_seconds * 1000);
          S.inboxWaiter = () => { clearTimeout(timer); resolve(); };
        });
        waitedMs = Date.now() - waitT0;
        S.listening = false;
        hub.broadcast({ type: "listening", on: false });
      }
      // Give a quick follow-up message a moment to arrive, like a person finishing a thought.
      const hasStop = inbox.some((m) => m.cancel || m.closed);
      const coalesceT0 = Date.now();
      if (!hasStop) await new Promise((r) => setTimeout(r, hadPending ? 150 : 400));
      const coalesceMs = Date.now() - coalesceT0;
      S.cutIn = false;

      const parts: string[] = [];
      const images: Array<{ data: string; mimeType: string }> = [];
      const msgs = inbox.splice(0);
      if (msgs.some((m) => m.cancel)) {
        metrics.onListenReturned({ waitedMs, coalesceMs, hadUserMsg: true });
        return text(CANCELLED_MSG);
      }
      if (msgs.some((m) => m.closed)) {
        metrics.onListenReturned({ waitedMs, coalesceMs, hadUserMsg: true });
        return text(CLOSED_MSG);
      }
      if (msgs.length > 0) hub.broadcast({ type: "turn_started" });
      metrics.onListenReturned({ waitedMs, coalesceMs, hadUserMsg: msgs.length > 0 });
      for (const m of msgs) {
        if (m.image) images.push(m.image);
        if (!m.finish) {
          parts.push(m.source === "annotate" ? m.text : `User (${m.source || "typed"}): ${m.text}`);
        }
      }
      const finishMsg = msgs.find((m) => m.finish);
      if (finishMsg?.instruction) {
        parts.push(
          `The user finished the whiteboard session with this instruction for what to do next:\n"${finishMsg.instruction}"\n\n` +
            "Wrap up the whiteboard now: say() a one-sentence closing remark, then call finish_plan() with the written summary/plan from the board. Don't ask more questions on the whiteboard first. Once finish_plan() completes, follow the user's instruction above in the main conversation.",
        );
      } else if (finishMsg) {
        parts.push(
          "The user pressed Done to finish the whiteboard session. Wrap up now: say() a one-sentence recap, then call finish_plan() with the full written plan. Don't ask more questions first.",
        );
      }

      const now = new Map(board.userSummary.map((u) => [u.id, u.desc]));
      const lastSeen = S.lastSeenUser!;
      const added = [...now].filter(([id]) => !lastSeen.has(id)).map(([, d]) => `added ${d}`);
      const changed = [...now].filter(([id, d]) => lastSeen.has(id) && lastSeen.get(id) !== d).map(([, d]) => `changed to ${d}`);
      const removed = [...lastSeen].filter(([id]) => !now.has(id)).map(([, d]) => `removed ${d}`);
      S.lastSeenUser = now;
      const boardChanges = [...added, ...changed, ...removed];
      if (boardChanges.length) parts.push(`User's board changes:\n- ${boardChanges.join("\n- ")}`);
      if (S.userDrawingEvents?.length) {
        const events = S.userDrawingEvents.splice(0);
        parts.push(`Drawing workspace changes:\n- ${events.join("\n- ")}`);
      }

      if (!parts.length && images.length === 0) return text("No reply yet. The user may be thinking or away; call listen() again to keep waiting.");
      const content: CallToolResult["content"] = [{ type: "text" as const, text: parts.join("\n\n") }];
      for (const img of images) {
        content.push({ type: "image" as const, data: img.data, mimeType: img.mimeType });
      }
      return { content };
    }),
  );

  reg(
    "new_drawing",
    {
      description:
        "Create a new independent side-by-side drawing on the whiteboard (with its own title, layout direction, and coordinate space), switch to it, and optionally attach a clickable navigation link from an existing element.",
      inputSchema: {
        title: z.string().describe("Short title for the new drawing (e.g. 'Auth flow' or 'Data model')"),
        id: z.string().optional().describe("Optional short stable id (defaults to a slug of title)"),
        direction: z.enum(["LR", "TB", "RL", "BT"]).optional().describe("Layout direction for this drawing (default LR)"),
        link_from: z.string().optional().describe("Optional id of an existing element to attach a clickable '#drawing:<id>' jump link onto"),
      },
    },
    guard(async (args) => {
      const defaultMainTitle = S.title && S.title !== "Whiteboard" ? S.title : "Overview";
      const res = board.newDrawing(args, defaultMainTitle);
      S.viewedDrawing = res.id;
      const stepRes = await drawStep(
        `Created side-by-side drawing "${res.title}" (id: ${res.id})${res.linkedFrom ? ` and linked from ${res.linkedFrom}` : ""}.`,
      );
      hub.broadcast({ type: "focus_drawing", id: res.id });
      return stepRes;
    }),
  );

  reg(
    "switch_drawing",
    {
      description: "Switch the active drawing to an existing side-by-side drawing, optionally renaming it or panning the view to it.",
      inputSchema: {
        id: z.string().describe("Id or title of the drawing to switch to"),
        title: z.string().optional().describe("Optional new title for that drawing"),
        focus: z.boolean().optional().describe("Pan/zoom the user's view to this drawing (default true)"),
      },
    },
    guard(async ({ id, title, focus = true }) => {
      const res = board.switchDrawing({ id, title });
      if (focus) S.viewedDrawing = res.id;
      const stepRes = await drawStep(`Switched to drawing "${res.title}" (${res.id}).`);
      if (focus) hub.broadcast({ type: "focus_drawing", id: res.id });
      return stepRes;
    }),
  );

  reg(
    "add_component",
    {
      description:
        `Draw one box on the board, such as a service, database or client (and optionally wire it to existing boxes in the same step). Layout is automatic: it puts core boxes in the middle, ` +
        `routes arrows around each other and places notes beside their box. Kinds: ${kindList}. Re-using an id updates that box.`,
      inputSchema: {
        id: z.string().describe("Short stable id, such as 'api' or 'orders-db'"),
        label: z.string().describe("Text in the box. Keep it to a few words; use \\n for a second line"),
        kind: z.enum(KIND_NAMES).optional().describe("Shape and color (default service)"),
        near: z.string().optional().describe("Id of a component this one belongs next to, if it is not connected to anything yet"),
        importance: z.enum(["core", "normal", "detail"]).optional().describe(
          "core: the one or two boxes the whole design hangs on; drawn bigger and kept in the middle. detail: a minor helper, drawn smaller. Default normal (an existing box keeps its importance).",
        ),
        icon: z.string().optional().describe(`A small picture above the label: a name (${Object.keys(ICONS).slice(0, 24).join(", ")}, ...) or any emoji`),
        place: place.describe("Pin this box at a spot relative to another thing instead of letting the layout choose"),
        look,
        drawing: z.string().optional().describe("Optional drawing id (defaults to the active drawing)"),
        connections: z
          .array(
            z.object({
              from: z.string().optional().describe("Source id (omit to connect FROM this new component)"),
              to: z.string().optional().describe("Target id (omit to connect TO this new component)"),
              label: z.string().optional().describe("A word or two on the arrow"),
              style: z.enum(["solid", "dashed"]).optional(),
              look,
            }),
          )
          .optional()
          .describe("Connect this component in the same draw step so it lands directly in its final position without jumping (pass 'to' for an arrow from this box, or 'from' for an arrow into this box)"),
      },
    },
    guard(async (args) => {
      const { id, existed, renamedFrom, connectedEdges } = board.addComponent(args);
      const renameHint = renamedFrom ? ` (scoped from "${renamedFrom}" to avoid colliding with another drawing)` : "";
      const edgeHint = connectedEdges?.length ? ` and connected (${connectedEdges.join(", ")})` : "";
      return drawStep(`${existed ? "Updated" : "Drew"} ${id}${renameHint}${edgeHint}.`);
    }),
  );

  reg(
    "draw",
    {
      description:
        "Draw anything else you would draw on a whiteboard, placed where you say: " +
        "text (a heading, a label, a sentence), list (bullet points, e.g. the events a box handles, under that box), sticky (a sticky note), " +
        "rectangle / ellipse / diamond (a plain shape, optionally with text inside), icon (a little picture: user, cloud, database, lock, ...), " +
        "line / arrow (a free line or arrow from points), freedraw (a pencil stroke from points), or image (a picture from a file path or URL). " +
        "Use place to put it below/above/left/right of, inside, or over anything already on the board. Re-using an id redraws that item. " +
        "Everything you draw can be connected, grouped, marked, moved, styled and erased by id.",
      inputSchema: {
        type: z.enum(ITEM_TYPES).describe("What to draw"),
        id: z.string().optional().describe("Short stable id; made up from the text if left out"),
        text: z.string().optional().describe("The text: for text and sticky, the words; for shapes, the label inside; for icon, a caption under it"),
        title: z.string().optional().describe("For a list: a heading line above the bullets"),
        items: z.array(z.string()).optional().describe("For a list: one entry per bullet"),
        icon: z.string().optional().describe("For icon (or a picture inside a shape): a name like user, cloud, database, server, lock, phone, or any emoji"),
        points: z.array(z.array(z.number())).optional().describe("For line, arrow, freedraw: [x, y] points in pixels, relative to each other (e.g. [[0,0],[120,0],[120,60]])"),
        width: z.number().optional().describe("Size in pixels, for shapes, images or a straight line (optional)"),
        height: z.number().optional(),
        src: z.string().optional().describe("For image: a local file path, an http(s) URL or a data: URL"),
        place,
        look,
        drawing: z.string().optional().describe("Optional drawing id (defaults to the active drawing or anchor's drawing)"),
      },
    },
    guard(async (args) => {
      const file = args.type === "image" && args.src ? await loadImage(args.src) : null;
      const { id, existed, renamedFrom } = board.drawItem(args, () => file);
      const renameHint = renamedFrom ? ` (scoped from "${renamedFrom}" to avoid colliding with another drawing)` : "";
      return drawStep(`${existed ? "Redrew" : "Drew"} ${args.type} ${id}${renameHint}.`);
    }),
  );

  reg(
    "draw_raw",
    {
      description:
        "Fallback for anything the other tools can't express: add raw Excalidraw elements (rectangle, ellipse, diamond, text, arrow, line, freedraw, frame) " +
        "with exact coordinates, relative to the top-left corner of relative_to (or absolute if left out). " +
        "Each element is an Excalidraw element skeleton, e.g. {type:'rectangle', x:0, y:0, width:120, height:60, strokeColor:'#1971c2', backgroundColor:'#a5d8ff', label:{text:'Hi'}} " +
        "or {type:'arrow', x:0, y:0, points:[[0,0],[100,40]]} or {type:'frame', children:[0,1], name:'Lane'} (children are indexes into this list). The whole set gets one id.",
      inputSchema: {
        id: z.string().optional(),
        elements: z.array(z.record(z.string(), z.any())).min(1),
        relative_to: z.string().optional(),
        drawing: z.string().optional().describe("Optional drawing id (defaults to the active drawing or anchor's drawing)"),
      },
    },
    guard(async (args) => {
      const { id } = board.drawRaw(args);
      return drawStep(`Drew ${args.elements.length} raw element(s) as ${id}.`);
    }),
  );

  reg(
    "connect",
    {
      description: "Draw an arrow from one thing to another (boxes, drawn items or notes).",
      inputSchema: {
        from: z.string(),
        to: z.string(),
        label: z.string().optional().describe("A word or two on the arrow, such as 'HTTPS' or 'writes'"),
        style: z.enum(["solid", "dashed"]).optional().describe("dashed for async, optional or proposed flows"),
        look: look.describe("Style: colour, arrowheads (e.g. start_arrowhead 'arrow' for two-way, crowfoot for data models), stroke"),
      },
    },
    guard(async (args) => {
      const { id } = board.connect(args);
      return drawStep(`Connected (${id}).`);
    }),
  );

  reg(
    "group",
    {
      description: "Draw a labelled frame around related things, such as 'Region A', 'Browser', a swimlane or 'Write path'. Calling it again with the same id changes its members.",
      inputSchema: {
        id: z.string().optional(),
        label: z.string(),
        members: z.array(z.string()).min(1).describe("Ids of boxes or drawn items inside the frame"),
        look,
      },
    },
    guard(async (args) => {
      const { id } = board.group(args);
      return drawStep(`Grouped as ${id}.`);
    }),
  );

  reg(
    "annotate",
    {
      description: "Stick a short note next to anything on the board: a tradeoff, an open question, or a number. One line, or a few bullet lines each starting with \"- \". Without side it goes in the best free spot nearby; with side it goes exactly there.",
      inputSchema: {
        target: z.string().describe("Id of the thing it is about"),
        text: z.string().describe("One short sentence"),
        side: z.enum(["below", "above", "left", "right"]).optional(),
      },
    },
    guard(async (args) => {
      const { id } = board.annotate(args);
      return drawStep(`Added note ${id}.`);
    }),
  );

  reg(
    "update",
    {
      description: "Change the words, kind, importance or icon of something on the board (component, item, group, note or arrow id).",
      inputSchema: {
        id: z.string(),
        label: z.string().optional(),
        text: z.string().optional(),
        title: z.string().optional(),
        items: z.array(z.string()).optional().describe("For a list: the new bullets"),
        kind: z.enum(KIND_NAMES).optional(),
        importance: z.enum(["core", "normal", "detail"]).optional().describe("For a component: core boxes are bigger and central, detail boxes smaller"),
        icon: z.string().optional(),
      },
    },
    guard(async (args) => {
      board.update(args);
      return drawStep(`Updated ${args.id}.`);
    }),
  );

  reg(
    "style",
    {
      description:
        "Restyle things already on the board, like the editor's properties panel: colours, fill, stroke width and style, sloppiness, sharp or round edges, " +
        "opacity, font, font size, text alignment, arrowheads, link, lock. Also bring to front or send to back. Set a field to null to reset it.",
      inputSchema: {
        ids: z.array(z.string()).min(1),
        look,
        layer: z.enum(["front", "back"]).optional().describe("Bring to front or send to back"),
      },
    },
    guard(async ({ ids, look: lk, layer }) => {
      for (const id of ids) board.restyle(id, { ...(lk || {}), ...(layer ? { layer } : {}) });
      return drawStep(`Restyled ${ids.join(", ")}.`);
    }),
  );

  reg(
    "move",
    {
      description:
        "Move something to a spot relative to something else: below, above, left or right of it, inside it, or over it, lined up at its start, centre or end. " +
        "Use it to align things or rearrange the drawing the way the user asks. Things placed on a box's side move with that box.",
      inputSchema: {
        id: z.string().describe("What to move"),
        relative_to: z.string().describe("What to put it next to"),
        side: z.enum(SIDES).optional(),
        align: z.enum(["start", "center", "end"]).optional(),
        gap: z.number().optional(),
      },
    },
    guard(async (args) => {
      board.move(args);
      return drawStep(`Moved ${args.id}.`);
    }),
  );

  reg(
    "mark",
    {
      description:
        "Mark something already drawn, the way you'd mark a whiteboard: circle it, strike it through, cross it out, underline it, or put a check, star or question mark on it. 'clear' removes its marks.",
      inputSchema: {
        target: z.string(),
        mark: z.enum(["circle", "strike", "cross", "underline", "check", "star", "question", "clear"]),
        color: z.string().optional(),
      },
    },
    guard(async (args) => {
      board.mark(args);
      return drawStep(args.mark === "clear" ? `Cleared marks on ${args.target}.` : `Marked ${args.target} (${args.mark}).`);
    }),
  );

  reg(
    "remove",
    {
      description: "Erase anything from the board (the eraser): a box, item, arrow, group, note or mark. Erasing a box also erases its arrows, notes and marks.",
      inputSchema: { id: z.string() },
    },
    guard(async ({ id }) => {
      board.remove(id);
      return drawStep(`Erased ${id}.`);
    }),
  );

  reg(
    "highlight",
    {
      description: "Point at part of the board while you talk about it. Pass an empty list to clear.",
      inputSchema: { ids: z.array(z.string()) },
    },
    guard(async ({ ids }) => {
      board.highlights = new Set(ids.map((s) => board.resolve(s) || s.toLowerCase()));
      return drawStep(ids.length ? `Highlighted ${ids.join(", ")}.` : "Cleared highlights.");
    }),
  );

  reg(
    "focus_view",
    {
      description:
        "Pan or zoom the user's viewport to frame specific components/items, a drawing, or 'all' drawings side by side. " +
        "Use this to zoom in on a region while discussing it or step back to show the full picture.",
      inputSchema: {
        ids: z.array(z.string()).optional().describe("Ids of components, items, groups, or notes to zoom into"),
        drawing: z.string().optional().describe("Drawing id or title to frame, or 'all' to zoom out and show all side-by-side drawings"),
        zoom: z.number().min(0.2).max(2).optional().describe("Optional explicit zoom level (e.g. 1.0 for 100%)"),
      },
    },
    guard(async ({ ids, drawing, zoom }) => {
      await hub.start();
      const layout = board.lastLayout || board.layout();
      if (drawing === "all") {
        const res = await hub.request({ type: "focus_view", all: true, zoom }, 30000);
        if (res.viewport) updateViewport(res.viewport);
        const stop = consumeStop();
        if (stop) return text(stopMessage(stop));
        const zoomPct = S.viewport ? ` (${Math.round(S.viewport.zoom * 100)}% zoom)` : "";
        return text(`Zoomed out to show all drawings${zoomPct}.${noPageHint(res)}${res.interrupted || S.cutIn ? CUT_IN : ""}`);
      }
      if (ids && ids.length > 0) {
        const rectById = new Map<string, Rect>();
        for (const c of layout.components) rectById.set(c.id, { x: c.x, y: c.y, w: c.w, h: c.h });
        for (const it of layout.items) rectById.set(it.id, { x: it.x, y: it.y, w: it.w, h: it.h });
        for (const g of layout.groups) rectById.set(g.id, { x: g.x, y: g.y, w: g.w, h: g.h });
        for (const n of layout.notes) rectById.set(n.id, { x: n.x, y: n.y, w: n.w, h: n.h });
        const matched: Rect[] = [];
        for (const raw of ids) {
          const resolved = board.resolve(raw, board.activeDrawing) || raw;
          const r = rectById.get(resolved) || rectById.get(raw);
          if (r) matched.push(r);
        }
        if (!matched.length) {
          throw new Error(`None of [${ids.join(", ")}] matched anything on the board. Call read_board to see ids.`);
        }
        const minX = Math.min(...matched.map((r) => r.x));
        const minY = Math.min(...matched.map((r) => r.y));
        const maxX = Math.max(...matched.map((r) => r.x + r.w));
        const maxY = Math.max(...matched.map((r) => r.y + r.h));
        const bounds: Rect = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
        const res = await hub.request({ type: "focus_view", bounds, zoom, minZoom: 0.78, maxZoom: 1.15 }, 30000);
        if (res.viewport) updateViewport(res.viewport);
        const stop = consumeStop();
        if (stop) return text(stopMessage(stop));
        const zoomPct = S.viewport ? ` (${Math.round(S.viewport.zoom * 100)}% zoom)` : "";
        return text(`Focused view on ${ids.join(", ")}${zoomPct}.${noPageHint(res)}${res.interrupted || S.cutIn ? CUT_IN : ""}`);
      }
      const targetDrawing = drawing ? board.resolveDrawing(drawing) : board.drawings.get(board.activeDrawing);
      const d = targetDrawing ? layout.drawings.find((x) => x.id === targetDrawing.id) : layout.drawings[0];
      if (!d || d.elementCount === 0) {
        throw new Error(drawing ? `Drawing "${drawing}" not found or empty.` : "Nothing on the board to focus on yet.");
      }
      const bounds: Rect = { x: d.x, y: d.y, w: d.w, h: d.h };
      const res = await hub.request({ type: "focus_view", bounds, zoom, minZoom: 0.78, maxZoom: 1.0 }, 30000);
      if (res.viewport) updateViewport(res.viewport);
      const stop = consumeStop();
      if (stop) return text(stopMessage(stop));
      const zoomPct = S.viewport ? ` (${Math.round(S.viewport.zoom * 100)}% zoom)` : "";
      return text(`Focused view on drawing "${d.title}"${zoomPct}.${noPageHint(res)}${res.interrupted || S.cutIn ? CUT_IN : ""}`);
    }),
  );

  reg(
    "set_direction",
    {
      description:
        "Re-lay out the active (or specified) drawing. direction: LR (left to right, default), TB (top to bottom), RL or BT. " +
        "Give root to draw it as a tree: that box on top (for TB) and everything else hanging below it level by level, evenly spaced, whichever way the arrows point. " +
        "Pass root: '' to go back to a flow. Use reset_positions when the user asks to redraw or tidy up, so boxes you or they moved by hand rejoin the layout.",
      inputSchema: {
        direction: z.enum(["LR", "TB", "RL", "BT"]).optional(),
        root: z.string().optional().describe("Id of the box at the top of the tree; '' to stop drawing it as a tree"),
        reset_positions: z.boolean().optional().describe("Forget manual placements and drags so the layout places everything afresh"),
        drawing: z.string().optional().describe("Optional drawing id (defaults to the active drawing)"),
      },
    },
    guard(async (args) => {
      board.setLayout(args);
      const mode = board.root ? `a ${board.direction} tree from ${board.root}` : board.direction;
      return drawStep(`Layout is now ${mode}.\n\n${board.summary(S.viewedDrawing)}`);
    }),
  );

  reg(
    "read_board",
    {
      description: "Get a text summary of everything on the board (including all side-by-side drawings), with where each thing actually sits in the picture, including what the user drew themselves. Check it before describing the layout to the user.",
      inputSchema: {},
    },
    guard(async () => text(board.summary(S.viewedDrawing))),
  );

  reg(
    "clear_board",
    {
      description: "Wipe the assistant's drawing from the board (or only a specific drawing if 'drawing' is given). The user's own drawing stays. Only do this if the user asks.",
      inputSchema: {
        drawing: z.string().optional().describe("Optional drawing id to clear (omit to clear the entire board)"),
      },
    },
    guard(async ({ drawing }) => {
      if (drawing) {
        const d = board.ensureDrawing(drawing);
        board.clearDrawing(d.id);
        return drawStep(`Cleared drawing "${d.title}" (${d.id}).`);
      }
      const keepUser = { elements: board.userElements, summary: board.userSummary };
      board.reset();
      board.userElements = keepUser.elements;
      board.userSummary = keepUser.summary;
      S.viewedDrawing = null;
      return drawStep("Board cleared.");
    }),
  );

  async function saveBoard(p: string | undefined, plan: string | undefined, projectDir: string | undefined): Promise<SavedFiles> {
    await hub.start();
    const res = await hub.request({ type: "export" }, 30000);
    if (res.noPage || res.timeout || !res.scene) throw new Error("The board tab is not open, so there is nothing to export. Ask the user to open " + hub.url);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const base = path.resolve(workDir(projectDir), p || path.join("whiteboard", `board-${stamp}`));
    fs.mkdirSync(path.dirname(base), { recursive: true });
    const files: SavedFiles = {
      excalidraw: `${base}.excalidraw`,
      transcript: `${base}-transcript.md`,
      state: `${base}-state.json`,
    };
    fs.writeFileSync(files.excalidraw, JSON.stringify(res.scene, null, 2));
    fs.writeFileSync(files.state!, JSON.stringify({ ...board.exportState(), title: S.title }, null, 2));
    if (res.png) {
      files.png = `${base}.png`;
      fs.writeFileSync(files.png, Buffer.from(res.png, "base64"));
    }
    const md = transcript.map((t) => `**${t.who === "user" ? "You" : hostName}:** ${t.text}`).join("\n\n");
    fs.writeFileSync(files.transcript, `# Whiteboard session\n\n${md}\n`);
    if (plan) {
      files.plan = `${base}-plan.md`;
      const rel = (f: string): string => path.relative(path.dirname(files.plan!), f);
      const links = [
        files.png ? `![Board](${rel(files.png)})` : null,
        `Board: [${path.basename(files.excalidraw)}](${rel(files.excalidraw)}) (open at excalidraw.com) · Transcript: [${path.basename(files.transcript)}](${rel(files.transcript)})`,
      ]
        .filter((x): x is string => x !== null)
        .join("\n\n");
      fs.writeFileSync(files.plan, `${plan.trim()}\n\n---\n\n${links}\n`);
    }
    if (metrics.events.length > 0) {
      files.metrics = `${base}-metrics.json`;
      fs.writeFileSync(files.metrics, JSON.stringify(metrics.snapshot(), null, 2));
    }
    return files;
  }

  reg(
    "get_metrics",
    {
      description:
        "Get timing metrics for the current whiteboard session (per-turn latency breakdown: STT, LLM thinking, TTS, drawing) and the path to the JSONL log file.",
      inputSchema: {},
    },
    guard(async () => text(metrics.formatMarkdown())),
  );

  reg(
    "save_board",
    {
      description:
        "Save the board as an .excalidraw file and a PNG, plus the chat transcript as Markdown, without ending the session.",
      inputSchema: {
        path: z.string().optional().describe("File path without extension (default: whiteboard/board-<timestamp> in the current project)"),
        project_dir: z.string().optional().describe("Project directory to save into (defaults to open_board's project_dir or the server's working directory)"),
      },
    },
    guard(async ({ path: p, project_dir }) => {
      const files = await saveBoard(p, undefined, project_dir);
      return text(`Saved:\n${Object.values(files).join("\n")}\n\nBoard summary:\n${board.summary()}`);
    }),
  );

  reg(
    "finish_plan",
    {
      description:
        "End the whiteboard session and hand the plan back to this conversation. Saves the board (.excalidraw, .png), the transcript, and your plan as Markdown, " +
        "closes the board (or shows a done screen) and brings the user back to this conversation. Call it when the user says they are done or presses Done on the board.",
      inputSchema: {
        plan: z
          .string()
          .describe(
            "The full plan in Markdown: # title, ## Goal, ## Components (and how they connect), ## Decisions (each with the options considered and why one won), ## Open questions, ## Next steps (concrete build steps in order).",
          ),
        project_dir: z.string().optional().describe("Project directory to save into (defaults to open_board's project_dir or the server's working directory)"),
      },
    },
    guard(async ({ plan, project_dir }) => {
      const files = await saveBoard(undefined, plan, project_dir);
      const handoffInstruction = S.finishInstruction;
      S.finishInstruction = null;
      clearCloseTimer();
      S.sessionActive = false;
      S.closedReason = "finished";
      hub.broadcast({ type: "plan", plan, files });
      setTimeout(focusHost, 1500);
      const handoffGuidance = handoffInstruction
        ? `The user's handoff instruction is: "${handoffInstruction}"\n` +
          "The board page now shows a short done screen and the user has been brought back here. In this conversation (not with say), carry out the user's instruction above using the board and saved files, and link the saved plan/board files where relevant. From here on, work normally in this conversation."
        : "The board page now shows a short done screen and the user has been brought back here. In this conversation (not with say), show the user the plan in full, link the plan file, and ask whether to start building it. From here on, work normally in this conversation.";
      return text(
        `Plan handed back. Files:\n${Object.values(files).join("\n")}\n\n` +
          `${handoffGuidance}\n\n` +
          `Board summary:\n${board.summary()}`,
      );
    }),
  );

  if (!singleTool) {
    for (const [name, def] of defs) {
      tools.push(server.registerTool(name, def.config, def.handler));
    }
  } else {
    const actionNames = [...defs.keys()] as [string, ...string[]];
    tools.push(
      server.registerTool(
        "whiteboard",
        {
          description:
            "Shared Excalidraw whiteboard tool. Pass action and optional params object.\n" +
            "Actions and params:\n" +
            "- open_board: { title?, fresh?, project_dir?, mode?, url? } (mode: local|cloud)\n" +
            "- new_drawing: { title, id?, direction?, link_from? }\n" +
            "- switch_drawing: { id, title?, focus? }\n" +
            "- focus_view: { ids?, drawing?, zoom? }\n" +
            "- say: { text }\n" +
            "- listen: { timeout_seconds? }\n" +
            "- add_component: { id, label, kind?, near?, importance?, icon?, place?, look?, drawing?, connections?: [{ from?, to?, label?, style?, look? }] } (kinds: service, database, queue, cache, client, storage, external, generic, decision; importance: core|normal|detail; pass connections to draw + wire in one step)\n" +
            "- draw: { type, id?, text?, title?, items?, icon?, points?, width?, height?, src?, place?, look?, drawing? } (types: text, list, sticky, rectangle, ellipse, diamond, icon, line, arrow, freedraw, image)\n" +
            "- draw_raw: { elements, id?, relative_to?, drawing? }\n" +
            "- connect: { from, to, label?, style?, look? } (style: solid|dashed)\n" +
            "- group: { label, members, id?, look? }\n" +
            "- annotate: { target, text, side? }\n" +
            "- update: { id, label?, text?, title?, items?, kind?, importance?, icon? }\n" +
            "- style: { ids, look?, layer? }\n" +
            "- move: { id, relative_to, side?, align?, gap? }\n" +
            "- mark: { target, mark, color? } (circle|strike|cross|underline|check|star|question|clear)\n" +
            "- remove: { id }\n" +
            "- highlight: { ids }\n" +
            "- set_direction: { direction?, root?, reset_positions?, drawing? } (LR|TB|RL|BT)\n" +
            "- read_board: {}\n" +
            "- clear_board: { drawing? }\n" +
            "- save_board: { path?, project_dir? }\n" +
            "- finish_plan: { plan, project_dir? }\n" +
            "- get_metrics: {}",
          inputSchema: {
            action: z.enum(actionNames).describe("Whiteboard action to perform"),
            params: z.record(z.string(), z.any()).optional().describe("Parameters for the action (omit or {} if none)"),
          },
        },
        guard(async ({ action, params }) => {
          const def = defs.get(action);
          if (!def) return fail(`Unknown action: ${action}`);
          const parsed = z.object(def.config.inputSchema).safeParse(params || {});
          if (!parsed.success) return fail(`Invalid params for ${action}: ${parsed.error.message}`);
          return await def.handler(parsed.data);
        }),
      ),
    );
  }

  return tools;
}
