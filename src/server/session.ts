import path from "node:path";
import { Board } from "./board.js";
import { focusHost, resolveDir, type HostEnv } from "./host.js";
import { Hub, type AckResult } from "./hub.js";
import { Metrics } from "./metrics.js";
import { discoverRecentBoards, listRecentBoards, restoreSavedBoard } from "./persistence.js";
import type {
  ApiMetricEvent,
  BoardSnapshot,
  ClientToServerMessage,
  MetricsSnapshot,
  TranscriptEntry,
  ViewportInfo,
} from "../shared/types.js";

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

export const CUT_IN_MSG = " The user has started talking over you, so stop here and call listen() now to hear them.";
export const CANCELLED_MSG =
  "The user cancelled the whiteboard session and returned to the chat without saving a plan. " +
  "Do not call say(), finish_plan(), or listen(). Stop using whiteboard tools and respond briefly in the chat to continue normally.";
export const CLOSED_MSG =
  "The user closed the whiteboard tab, so the whiteboard session has ended without saving a plan. " +
  "Do not call say(), finish_plan(), listen(), or open_board() again unless the user asks. " +
  "Stop using whiteboard tools and reply briefly in the chat to continue normally.";

export interface SessionContext {
  S: ServerState;
  env: HostEnv;
  board: Board;
  hub: Hub;
  metrics: Metrics;
  inbox: InboxItem[];
  transcript: TranscriptEntry[];
  log: (...args: unknown[]) => void;
  workDir: (override?: string) => string;
  updateViewport: (vp: ViewportInfo | undefined | null) => void;
  pushInbox: (item: InboxItem) => void;
  pushMetrics: () => void;
  clearCloseTimer: () => void;
  drainStopItems: () => void;
  consumeStop: () => "cancel" | "closed" | null;
  stopMessage: (kind: "cancel" | "closed") => string;
  noPageHint: (res: AckResult) => string;
}

export function createSessionContext(
  S: ServerState,
  env: HostEnv,
  webRoot: string,
  log: (...args: unknown[]) => void,
): SessionContext {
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

  const workDir = (override?: string): string => (override ? resolveDir(override) : S.projectDir || process.cwd());

  if (!S.metrics) S.metrics = new Metrics({ host: env.hostName, title: S.title, projectDir: workDir() });
  else if (!(S.metrics instanceof Metrics)) {
    S.metrics = Object.assign(new Metrics({ host: env.hostName, title: S.title, projectDir: workDir() }), S.metrics);
  }
  const metrics = S.metrics;
  const inbox = S.inbox;
  const transcript = S.transcript;

  if (S.hub && (typeof S.hub.closeAll !== "function" || typeof S.hub.closeRelay !== "function")) {
    if (typeof S.hub.closeAll === "function") S.hub.closeAll();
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

  const updateViewport = (vp: ViewportInfo | undefined | null): void => {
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
  };

  const pushInbox = (item: InboxItem): void => {
    inbox.push(item);
    if (S.inboxWaiter) {
      const w = S.inboxWaiter;
      S.inboxWaiter = null;
      w();
    }
  };

  const clearCloseTimer = (): void => {
    if (S.closeTimer) {
      clearTimeout(S.closeTimer);
      S.closeTimer = null;
    }
  };

  const drainStopItems = (): void => {
    let removed = false;
    for (let i = inbox.length - 1; i >= 0; i--) {
      if (inbox[i].cancel || inbox[i].closed) {
        inbox.splice(i, 1);
        removed = true;
      }
    }
    if (removed && inbox.length === 0) S.cutIn = false;
  };

  const consumeStop = (): "cancel" | "closed" | null => {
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
  };

  const stopMessage = (kind: "cancel" | "closed"): string => (kind === "cancel" ? CANCELLED_MSG : CLOSED_MSG);
  const noPageHint = (res: AckResult): string =>
    res.noPage ? ` (No board tab is open, so nothing was shown. Ask the user to open ${hub.url} or call open_board.)` : "";

  const recordUserTranscript = (
    text: string,
    metricSource: string,
    opts?: { isAnnotation?: boolean; clientTiming?: Record<string, unknown> | null },
  ): void => {
    const entry: TranscriptEntry = {
      who: "user",
      text,
      at: Date.now(),
      ...(opts?.isAnnotation ? { isAnnotation: true } : {}),
    };
    transcript.push(entry);
    hub.broadcast({ type: "transcript", entry });
    metrics.onUserMessage({ text: opts?.isAnnotation ? `[annotate] ${text}` : text, source: metricSource, clientTiming: opts?.clientTiming || null });
    pushMetrics();
  };

  const interruptIfBusy = (): void => {
    if (!S.listening) {
      S.cutIn = true;
      hub.interruptPending();
    }
  };

  const handleResumeBoard = (id: string): void => {
    const entry = discoverRecentBoards(workDir(), 20).find((b) => b.id === id);
    if (!entry) return;
    interruptIfBusy();

    const { restoredSemantic, planExcerpt } = restoreSavedBoard(board, entry, log);
    S.lastSeenUser = new Map(board.userSummary.map((u) => [u.id, u.desc]));
    S.viewedDrawing = null;
    S.userDrawingEvents = [];
    S.title = entry.title;
    metrics.title = S.title;
    hub.broadcast({ type: "title", title: S.title });
    hub.broadcast({ type: "snapshot", ...S.handlers!.getSnapshot() });

    recordUserTranscript(`Resumed "${entry.title}"`, "button");
    const promptLines = [
      `The user clicked Resume for the saved board "${entry.title}" (${path.relative(workDir(), entry.excalidrawPath)}${entry.hasPlan ? `, plan: ${path.relative(workDir(), entry.planPath)}` : ""}).`,
      restoredSemantic
        ? `Full editable board state was restored:\n${board.summary()}`
        : `Legacy Excalidraw elements were loaded onto the canvas for the user to see and edit.`,
      ...(planExcerpt ? [`Saved plan excerpt:\n${planExcerpt}`] : []),
      "Do NOT call open_board(fresh: true) or clear the board — it is already loaded on screen. Briefly welcome the user back to this board and ask what they would like to revise or explore next.",
    ];
    pushInbox({ text: promptLines.join("\n\n"), source: "button" });
  };

  const handleUserAnnotation = (msg: Extract<ClientToServerMessage, { type: "user_annotation" }>): void => {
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

    const entry: TranscriptEntry = { who: "user", text: prompt || "(annotated the board)", at: Date.now(), isAnnotation: true };
    transcript.push(entry);
    hub.broadcast({ type: "transcript", entry });
    metrics.onUserMessage({ text: prompt ? `[annotate] ${prompt}` : "[annotate] (visual markup)", source: "annotate" });
    pushMetrics();
    interruptIfBusy();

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
    if (targets.length > 0) lines.push(`Board elements touched/referenced by annotations: ${targets.join(", ")}`);
    if (summary.length > 0) lines.push(`Annotation strokes/marks:\n- ${summary.join("\n- ")}`);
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
  };

  S.handlers = {
    getSnapshot: (): BoardSnapshot => ({
      layout: board.layout(),
      userElements: board.userElements,
      transcript,
      listening: Boolean(S.listening),
      title: S.title,
      host: env.hostName,
      hostProduct: env.hostProduct,
      recentBoards: listRecentBoards(workDir(), 5),
      metrics: metrics.snapshot(),
    }),
    getMetrics: (): MetricsSnapshot => metrics.snapshot(),
    onApiMetric(ev: ApiMetricEvent): void {
      metrics.onApiMetric(ev);
      pushMetrics();
    },
    onMessage(msg: ClientToServerMessage): void {
      switch (msg.type) {
        case "user_message": {
          if (typeof msg.text !== "string" || !msg.text.trim()) return;
          const userText = msg.text.trim();
          const voice = msg.source === "voice";
          recordUserTranscript(userText, voice ? "voice" : "typed", { clientTiming: (msg.timing as Record<string, unknown>) || null });
          interruptIfBusy();
          pushInbox({ text: userText, source: voice ? "spoke" : "typed" });
          return;
        }
        case "interrupt":
          S.cutIn = true;
          hub.interruptPending();
          return;
        case "finish": {
          const instruction = typeof msg.instruction === "string" ? msg.instruction.trim() : "";
          const label = instruction ? `Done: ${instruction}` : "(pressed Done)";
          recordUserTranscript(label, "button");
          S.finishInstruction = instruction || null;
          interruptIfBusy();
          pushInbox({ text: label, source: "button", finish: true, ...(instruction ? { instruction } : {}) });
          return;
        }
        case "cancel":
          clearCloseTimer();
          S.sessionActive = false;
          S.closedReason = "cancel";
          S.finishInstruction = null;
          recordUserTranscript("(cancelled whiteboard)", "button");
          S.cutIn = true;
          pushInbox({ text: "(cancelled whiteboard)", source: "button", cancel: true });
          hub.interruptPending();
          hub.broadcast({ type: "cancelled" });
          setTimeout(focusHost, 400);
          return;
        case "resume_board":
          if (typeof msg.id === "string") handleResumeBoard(msg.id);
          return;
        case "focus_drawing":
          if (typeof msg.id === "string") S.viewedDrawing = msg.id === "all" ? null : msg.id;
          return;
        case "create_drawing": {
          if (typeof msg.title !== "string") return;
          const defaultMainTitle = S.title && S.title !== "Whiteboard" ? S.title : "Overview";
          const created = board.newDrawing({ title: msg.title }, defaultMainTitle);
          S.viewedDrawing = created.id;
          S.userDrawingEvents?.push(`User created a new side-by-side drawing "${created.title}" (id: ${created.id}) and switched to it.`);
          hub.broadcast({ type: "step", seq: 0, layout: board.layout() });
          hub.broadcast({ type: "focus_drawing", id: created.id });
          return;
        }
        case "metric":
          if (msg.kind === "speech_done") {
            metrics.onSpeechDone(msg);
            pushMetrics();
          }
          return;
        case "viewport":
          updateViewport(msg);
          return;
        case "user_board":
          board.userElements = Array.isArray(msg.elements) ? msg.elements : [];
          board.userSummary = Array.isArray(msg.summary) ? msg.summary : [];
          for (const m of msg.moved || []) board.pin(m.id, m.x, m.y);
          return;
        case "user_annotation":
          handleUserAnnotation(msg);
          return;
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
        transcript.push({ who: "user", text: "(closed whiteboard)", at: Date.now() });
        metrics.onUserMessage({ text: "(closed whiteboard)", source: "tab" });
        pushMetrics();
        S.cutIn = true;
        pushInbox({ text: "(closed whiteboard)", source: "tab", closed: true });
        hub.interruptPending();
      };
      if (env.closeGraceMs === 0) fire();
      else S.closeTimer = setTimeout(fire, env.closeGraceMs);
    },
  };

  return {
    S,
    env,
    board,
    hub,
    metrics,
    inbox,
    transcript,
    log,
    workDir,
    updateViewport,
    pushInbox,
    pushMetrics,
    clearCloseTimer,
    drainStopItems,
    consumeStop,
    stopMessage,
    noPageHint,
  };
}
