// Session timing & latency metrics for debugging slow whiteboard turns.
//
// Captures per-turn timestamps across speech-to-text, listen() handoff, LLM
// thinking gaps between tool calls, TTS startup/playback, layout calculation,
// and browser animation. Events stream to whiteboard/metrics-<session>.jsonl
// and are summarized per turn for the UI debug panel and get_metrics tool.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  ApiMetricEvent,
  ClientTiming,
  MetricBreakdown,
  MetricsSnapshot,
  MetricStep,
  MetricTurn,
} from "../shared/types.js";

const DRAW_TOOLS = new Set([
  "add_component",
  "draw",
  "draw_raw",
  "connect",
  "group",
  "annotate",
  "update",
  "style",
  "move",
  "mark",
  "remove",
  "highlight",
  "set_direction",
  "clear_board",
]);

function makeStamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

function fmtMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function emptyTurn(turn: number, source: string, userText: string, startedAt: number): MetricTurn {
  return {
    turn,
    source,
    userText,
    startedAt,
    endedAt: null,
    sttMs: null,
    tailMs: null,
    listenCoalesceMs: null,
    llmFirstToolMs: null,
    firstActionMs: null,
    steps: [],
    totals: {
      totalMs: 0,
      sttMs: 0,
      coalesceMs: 0,
      llmMs: 0,
      ttsWaitMs: 0,
      drawMs: 0,
      otherToolMs: 0,
      toolCount: 0,
    },
  };
}

export interface MetricsOptions {
  host?: string;
  title?: string;
  projectDir?: string | null;
}

export interface MetricsResetOptions {
  title?: string;
  host?: string;
  projectDir?: string | null;
}

export interface ToolHandle {
  startAt: number;
  name: string;
  detail: string;
}

export class Metrics {
  sessionId: string;
  startedAt: number;
  host: string;
  title: string;
  projectDir: string | null;
  logFile: string | null;
  events: Array<Record<string, unknown>>;
  turns: MetricTurn[];
  lastToolEndAt: number | null;
  lastToolName: string | null;
  listenReturnedAt: number | null;

  constructor({ host = "Claude", title = "Whiteboard", projectDir = null }: MetricsOptions = {}) {
    this.sessionId = makeStamp();
    this.startedAt = Date.now();
    this.host = host;
    this.title = title;
    this.projectDir = projectDir;
    this.logFile = null;
    this.events = [];
    this.turns = [emptyTurn(0, "startup", "(session start)", this.startedAt)];
    this.lastToolEndAt = null;
    this.lastToolName = null;
    this.listenReturnedAt = null;
  }

  reset({ title, host, projectDir }: MetricsResetOptions = {}): void {
    this.sessionId = makeStamp();
    this.startedAt = Date.now();
    if (host) this.host = host;
    if (title) this.title = title;
    if (projectDir !== undefined) this.projectDir = projectDir;
    this.logFile = null;
    this.events = [];
    this.turns = [emptyTurn(0, "startup", "(session start)", this.startedAt)];
    this.lastToolEndAt = null;
    this.lastToolName = null;
    this.listenReturnedAt = null;
    this.record({ type: "session_start", host: this.host, title: this.title });
  }

  setProjectDir(dir: string): void {
    if (dir) this.projectDir = dir;
  }

  _ensureLogFile(): string | null {
    if (this.logFile) return this.logFile;
    const primary = path.join(this.projectDir || process.cwd(), "whiteboard", `metrics-${this.sessionId}.jsonl`);
    try {
      fs.mkdirSync(path.dirname(primary), { recursive: true });
      fs.appendFileSync(primary, "");
      this.logFile = primary;
      return this.logFile;
    } catch {
      const fallback = path.join(os.homedir(), ".config", "whiteboard", "metrics", `metrics-${this.sessionId}.jsonl`);
      try {
        fs.mkdirSync(path.dirname(fallback), { recursive: true });
        fs.appendFileSync(fallback, "");
        this.logFile = fallback;
        return this.logFile;
      } catch {
        return null;
      }
    }
  }

  record(ev: Record<string, unknown>): void {
    const entry = { at: Date.now(), sessionId: this.sessionId, ...ev };
    this.events.push(entry);
    if (this.events.length > 1000) this.events.splice(0, this.events.length - 1000);
    const file = this._ensureLogFile();
    if (file) {
      try {
        fs.appendFileSync(file, JSON.stringify(entry) + "\n");
      } catch {
        /* never break the whiteboard session on log I/O */
      }
    }
  }

  currentTurn(): MetricTurn {
    if (!this.turns.length) {
      this.turns.push(emptyTurn(0, "startup", "(session start)", Date.now()));
    }
    return this.turns[this.turns.length - 1];
  }

  _recomputeTotals(t: MetricTurn): void {
    let sttMs = 0;
    let coalesceMs = 0;
    let llmMs = 0;
    let ttsWaitMs = 0;
    let drawMs = 0;
    let otherToolMs = 0;
    let toolCount = 0;
    let lastStepEnd = t.startedAt;

    for (const s of t.steps) {
      if (typeof s.at === "number" && s.at > lastStepEnd) lastStepEnd = s.at;
      if (s.kind === "stt") sttMs += s.ms || 0;
      else if (s.kind === "listen_handoff") coalesceMs += s.ms || 0;
      else if (s.kind === "llm_gap") llmMs += s.ms || 0;
      else if (s.kind === "tool") {
        toolCount++;
        if (s.name === "say") ttsWaitMs += s.ms || 0;
        else if (DRAW_TOOLS.has(s.name)) drawMs += s.ms || 0;
        else otherToolMs += s.ms || 0;
      }
    }

    const end = t.endedAt || (t.steps.length ? lastStepEnd : Date.now());
    t.totals = {
      totalMs: Math.max(0, Math.round(end - t.startedAt)),
      sttMs: Math.round(sttMs),
      coalesceMs: Math.round(coalesceMs),
      llmMs: Math.round(llmMs),
      ttsWaitMs: Math.round(ttsWaitMs),
      drawMs: Math.round(drawMs),
      otherToolMs: Math.round(otherToolMs),
      toolCount,
    };
  }

  onUserMessage({
    text,
    source = "typed",
    clientTiming = null,
  }: {
    text: string;
    source?: string;
    clientTiming?: ClientTiming | null;
  }): void {
    const now = Date.now();
    const rawInputMs = Number(clientTiming?.totalInputMs);
    const clampedInputMs = Number.isFinite(rawInputMs) ? Math.min(120000, Math.max(0, Math.round(rawInputMs))) : 0;
    const startedAt = now - clampedInputMs;
    const t = emptyTurn(this.turns.length, source, String(text || "").slice(0, 140), startedAt);

    if (clientTiming && (clientTiming.tailMs !== undefined || clientTiming.sttMs !== undefined)) {
      if (clientTiming.tailMs !== undefined) t.tailMs = Math.round(Number(clientTiming.tailMs) || 0);
      if (clientTiming.sttMs !== undefined) t.sttMs = Math.round(Number(clientTiming.sttMs) || 0);
      t.steps.push({
        kind: "stt",
        name: clientTiming.mode || source,
        ms: Math.round(Number(clientTiming.totalInputMs ?? clientTiming.sttMs ?? 0) || 0),
        at: now,
        offsetMs: Math.max(0, now - t.startedAt),
        breakdown: clientTiming,
      });
    }

    this.turns.push(t);
    this._recomputeTotals(t);
    this.record({ type: "turn_start", turn: t.turn, source, userText: t.userText, clientTiming });
  }

  onApiMetric(ev: ApiMetricEvent): void {
    this.record({ ...ev, type: ev.kind });
    if (ev.kind === "tts_api") {
      const t = this.currentTurn();
      const now = Date.now();
      t.steps.push({
        kind: "tts_api",
        name: ev.provider || "tts",
        ms: Math.round(ev.ms || 0),
        detail: `${ev.textLen || 0} chars`,
        at: now,
        offsetMs: Math.max(0, now - t.startedAt),
        breakdown: ev,
      });
    }
  }

  onListenWaiting(): void {
    const t = this.currentTurn();
    if (t.turn > 0 && t.steps.some((s) => s.kind === "tool") && !t.endedAt) {
      t.endedAt = Date.now();
      this._recomputeTotals(t);
      this.record({
        type: "turn_summary",
        turn: t.turn,
        firstActionMs: t.firstActionMs,
        llmFirstToolMs: t.llmFirstToolMs,
        totals: t.totals,
      });
    }
  }

  onListenReturned({
    waitedMs,
    coalesceMs,
    hadUserMsg,
  }: {
    waitedMs: number;
    coalesceMs: number;
    hadUserMsg: boolean;
  }): void {
    const now = Date.now();
    this.listenReturnedAt = now;
    this.lastToolEndAt = now;
    this.lastToolName = "listen";
    const t = this.currentTurn();
    if (hadUserMsg) {
      t.listenCoalesceMs = Math.round(coalesceMs || 0);
      t.steps.push({
        kind: "listen_handoff",
        name: "listen_coalesce",
        ms: t.listenCoalesceMs,
        at: now,
        offsetMs: Math.max(0, now - t.startedAt),
      });
      this._recomputeTotals(t);
    }
    this.record({
      type: "listen_returned",
      turn: t.turn,
      waitedMs: Math.round(waitedMs || 0),
      coalesceMs: Math.round(coalesceMs || 0),
      hadUserMsg: !!hadUserMsg,
    });
  }

  onToolStart(name: string, detail = ""): ToolHandle {
    const startAt = Date.now();
    const t = this.currentTurn();
    if (name !== "listen" && name !== "get_metrics" && this.lastToolEndAt) {
      const gapMs = Math.max(0, startAt - this.lastToolEndAt);
      this.record({ type: "llm_gap", turn: t.turn, from: this.lastToolName, to: name, ms: gapMs });
      t.steps.push({
        kind: "llm_gap",
        name: `${this.lastToolName} -> ${name}`,
        ms: gapMs,
        at: startAt,
        offsetMs: Math.max(0, startAt - t.startedAt),
      });
      if (this.listenReturnedAt && t.llmFirstToolMs === null) {
        t.llmFirstToolMs = Math.max(0, startAt - this.listenReturnedAt);
      }
    }
    return { startAt, name, detail };
  }

  onToolEnd(handle: ToolHandle, breakdown: MetricBreakdown | null = null): void {
    const endAt = Date.now();
    const ms = Math.max(0, endAt - handle.startAt);
    const t = this.currentTurn();
    this.lastToolEndAt = endAt;
    this.lastToolName = handle.name;

    if (handle.name !== "listen" && handle.name !== "get_metrics") {
      t.steps.push({
        kind: "tool",
        name: handle.name,
        ...(handle.detail ? { detail: handle.detail } : {}),
        ms,
        at: endAt,
        offsetMs: Math.max(0, endAt - t.startedAt),
        ...(breakdown ? { breakdown } : {}),
      });
      if (t.firstActionMs === null && (handle.name === "say" || DRAW_TOOLS.has(handle.name))) {
        t.firstActionMs = Math.max(0, (handle.name === "say" ? endAt : handle.startAt) - t.startedAt);
      }
      this._recomputeTotals(t);
    }

    this.record({
      type: "tool",
      turn: t.turn,
      name: handle.name,
      ...(handle.detail ? { detail: handle.detail } : {}),
      ms,
      ...(breakdown ? { breakdown } : {}),
    });
  }

  onSpeechDone({ textLen, ms, interrupted }: { textLen: number; ms: number; interrupted: boolean }): void {
    const t = this.currentTurn();
    const rounded = Math.round(ms || 0);
    this.record({ type: "speech_done", turn: t.turn, textLen, ms: rounded, interrupted: !!interrupted });
    for (let i = t.steps.length - 1; i >= 0; i--) {
      const s: MetricStep = t.steps[i];
      if (s.kind === "tool" && s.name === "say" && s.breakdown?.spokenMs === undefined) {
        s.breakdown = { ...(s.breakdown || {}), spokenMs: rounded, interrupted: !!interrupted };
        break;
      }
    }
  }

  snapshot(): MetricsSnapshot {
    this._ensureLogFile();
    return {
      sessionId: this.sessionId,
      startedAt: this.startedAt,
      host: this.host,
      title: this.title,
      logFile: this.logFile,
      turns: this.turns.slice(-25),
    };
  }

  formatMarkdown(): string {
    this._ensureLogFile();
    const lines = [
      `# Whiteboard timing metrics (${this.title})`,
      `- **Session:** \`${this.sessionId}\` (${this.host})`,
      `- **JSONL log:** ${this.logFile ? `\`${this.logFile}\`` : "(not written yet)"}`,
      "",
    ];

    const visible = this.turns.filter((t) => t.turn > 0 || t.steps.length > 0);
    if (!visible.length) {
      lines.push("No turns recorded yet.");
      return lines.join("\n");
    }

    for (const t of visible) {
      const header = t.turn === 0 ? "Startup" : `Turn ${t.turn} (${t.source})`;
      lines.push(`## ${header}: ${t.userText}`);
      const summary = [
        `Total: **${fmtMs(t.totals.totalMs)}**`,
        t.firstActionMs !== null ? `TTFR: **${fmtMs(t.firstActionMs)}**` : null,
        t.totals.sttMs ? `STT: ${fmtMs(t.totals.sttMs)}` : null,
        t.totals.coalesceMs ? `Coalesce: ${fmtMs(t.totals.coalesceMs)}` : null,
        t.totals.llmMs ? `LLM: ${fmtMs(t.totals.llmMs)}` : null,
        t.totals.ttsWaitMs ? `TTS wait: ${fmtMs(t.totals.ttsWaitMs)}` : null,
        t.totals.drawMs ? `Draw: ${fmtMs(t.totals.drawMs)}` : null,
        t.totals.otherToolMs ? `Other: ${fmtMs(t.totals.otherToolMs)}` : null,
      ].filter((x): x is string => x !== null);
      lines.push(summary.join(" · "));
      lines.push("");

      if (t.steps.length) {
        lines.push("| +Offset | Kind | Step | Duration | Details |");
        lines.push("|---:|---|---|---:|---|");
        for (const s of t.steps) {
          const label = s.detail ? `${s.name} (${s.detail})` : s.name;
          const b = s.breakdown || {};
          const notes = [
            b.tailMs !== undefined ? `tail ${fmtMs(b.tailMs)}` : null,
            b.sttMs !== undefined ? `stt ${fmtMs(b.sttMs)}` : null,
            b.computeMs !== undefined ? `compute ${fmtMs(b.computeMs)}` : null,
            b.queueWaitMs !== undefined ? `queue ${fmtMs(b.queueWaitMs)}` : null,
            b.fontsMs !== undefined ? `fonts ${fmtMs(b.fontsMs)}` : null,
            b.animateMs !== undefined ? `animate ${fmtMs(b.animateMs)}` : null,
            b.waitPrevSpeechMs !== undefined ? `prevSpeech ${fmtMs(b.waitPrevSpeechMs)}` : null,
            b.ttsStartMs !== undefined ? `ttsStart ${fmtMs(b.ttsStartMs)}` : null,
            b.spokenMs !== undefined ? `spoken ${fmtMs(b.spokenMs)}` : null,
            b.error ? `error: ${b.error}` : null,
          ]
            .filter((x): x is string => x !== null)
            .join(", ");
          lines.push(`| +${fmtMs(s.offsetMs)} | ${s.kind} | ${label.replace(/\|/g, "\\|")} | ${fmtMs(s.ms)} | ${notes} |`);
        }
        lines.push("");
      }
    }

    return lines.join("\n");
  }
}
