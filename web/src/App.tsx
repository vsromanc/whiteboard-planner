import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CaptureUpdateAction, Excalidraw, exportToBlob, serializeAsJSON } from "@excalidraw/excalidraw";
import type { AppState, BinaryFileData, DataURL, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, FileId } from "@excalidraw/excalidraw/element/types";
import "@excalidraw/excalidraw/index.css";
import type {
  BoardLayout,
  ClientTiming,
  ClientToServerMessage,
  ElevenVoice,
  LayoutDrawing,
  MetricsSnapshot,
  MovedItem,
  RecentBoard,
  Rect,
  SavedFiles,
  ServerToClientMessage,
  SttMode,
  TtsMode,
  ViewportInfo,
  VoiceStatus,
} from "../../src/shared/types.js";
import type { SpeechRecognitionInstance } from "./env.js";
import { Animator, MIN_READABLE_ZOOM, type PenPosition } from "./animator.js";
import { buildSkeleton, toElements, isClaude } from "./scene.js";
import { describeUserBoard } from "./describe.js";
import {
  ANNOTATE_COLORS,
  DEFAULT_ANNOTATE_COLOR,
  describeAnnotations,
  selectElementsForAnnotationExport,
  type AnnotateTool,
} from "./annotate.js";
import { Speaker, Mic, voiceApi, browserVoices, type PreparedSpeech } from "./voice.js";
import { getSession } from "./session.js";
import { FINISH_PRESETS, buildDefaultFinishPrompt, type FinishPresetId } from "./finish.js";

const CLOUD = new Set(["elevenlabs", "openai", "deepgram"]);
const NAMES: Record<string, string> = {
  elevenlabs: "ElevenLabs",
  openai: "OpenAI",
  deepgram: "Deepgram",
  browser: "Browser",
  off: "Off",
};
const ls = (k: string, d: string): string => localStorage.getItem(k) ?? d;
const fmtMs = (ms: number | null | undefined): string =>
  ms === null || ms === undefined ? "—" : ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(2)}s`;
const fmtAgo = (ts: number): string => {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
};

const TEMPLATES: Array<{ id: string; icon: string; label: string; prompt: string }> = [
  { id: "arch", icon: "🏗", label: "Architecture", prompt: "Let's design a system architecture. Ask me what we're building." },
  { id: "flow", icon: "🔀", label: "User flow", prompt: "Let's map out a user flow step by step. Ask me what flow we're designing." },
  { id: "data", icon: "🗄", label: "Data model", prompt: "Let's design a data model with entities and relationships. Ask me what domain we're modeling." },
  { id: "compare", icon: "⚖️", label: "Compare options", prompt: "Let's compare a few design options side by side using a decision diagram. Ask me what decision we're weighing." },
];

interface ChatMessage {
  key: number;
  who: "user" | "claude";
  text: string;
  shown: number;
  drawingId?: string;
  drawingTitle?: string;
  isAnnotation?: boolean;
}

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function renderPlainWithDrawingTitles(
  text: string,
  drawings: LayoutDrawing[],
  onNavigate: (id: string) => void,
  keyPrefix: string,
): ReactNode {
  const candidates = drawings
    .filter((d) => d.title.trim().length >= 3)
    .slice()
    .sort((a, b) => b.title.length - a.title.length);
  if (drawings.length < 2 || !candidates.length || !text) return text;

  const byLower = new Map(candidates.map((d) => [d.title.trim().toLowerCase(), d]));
  const pattern = new RegExp(`(?<![\\w])(${candidates.map((d) => escapeRegex(d.title.trim())).join("|")})(?![\\w])`, "gi");
  const out: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const matched = match[1];
    const target = byLower.get(matched.toLowerCase());
    if (target) {
      out.push(
        <button
          key={`${keyPrefix}-t-${idx++}`}
          type="button"
          className="chat-drawing-link"
          onClick={() => onNavigate(target.id)}
          title={`Jump to "${target.title}"`}
        >
          {matched} ↗
        </button>,
      );
    } else {
      out.push(matched);
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.length ? out : text;
}

function renderMessageText(text: string, drawings: LayoutDrawing[], onNavigate: (id: string) => void): ReactNode {
  if (!text) return text;
  const linkRe = /\[([^\]]+)\]\(#drawing:([a-z0-9-]+)\)/gi;
  const nodes: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = linkRe.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push(renderPlainWithDrawingTitles(text.slice(last, match.index), drawings, onNavigate, `p-${idx}`));
    }
    const label = match[1];
    const targetId = match[2];
    nodes.push(
      <button
        key={`l-${idx++}`}
        type="button"
        className="chat-drawing-link"
        onClick={() => onNavigate(targetId)}
        title={`Jump to drawing "${label}"`}
      >
        {label} ↗
      </button>,
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    nodes.push(renderPlainWithDrawingTitles(text.slice(last), drawings, onNavigate, `p-${idx}`));
  }
  return nodes.length ? nodes : text;
}

interface PlanState {
  plan: string;
  files: SavedFiles;
}

interface BrowserRecHandle {
  rec: SpeechRecognitionInstance;
  finalText: string;
  interim: string;
  stopMode: "send" | "cancel" | null;
  releasedAt?: number;
}

type RecState =
  | { cloud: false; b?: BrowserRecHandle; auto?: undefined }
  | { cloud: true; auto: boolean; provider: SttMode; opening: boolean; stopMode: "send" | "cancel" | null; stopping?: boolean; preview?: BrowserRecHandle | null };

export default function App() {
  const session = getSession();
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [title, setTitle] = useState("Skiss");
  const [host, setHost] = useState("Claude");
  const [hostProduct, setHostProduct] = useState("Claude Code");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [listening, setListening] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [connected, setConnected] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [pen, setPen] = useState<PenPosition | null>(null);
  // Voice settings. "auto" means the best one available.
  const [ttsPick, setTtsPick] = useState(() => ls("wb-tts", "auto"));
  const [sttPick, setSttPick] = useState(() => ls("wb-stt", "auto"));
  const [voiceName, setVoiceName] = useState(() => ls("wb-voice-name", ""));
  const [elevenVoicePick, setElevenVoicePick] = useState(() => ls("wb-eleven-voice", ""));
  const [handsFree, setHandsFree] = useState(() => ls("wb-handsfree", "0") === "1");
  const [vstatus, setVstatus] = useState<VoiceStatus | null>(null);
  const [staleServer, setStaleServer] = useState(false); // page is newer than the board server
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"general" | "timing">("general");
  const [metrics, setMetrics] = useState<MetricsSnapshot | null>(null);
  const [metricsCopied, setMetricsCopied] = useState(false);
  const [elevenVoices, setElevenVoices] = useState<ElevenVoice[]>([]);
  const [keyDraft, setKeyDraft] = useState<Record<string, string>>({});
  const [keyMsg, setKeyMsg] = useState<Record<string, string>>({});
  const [transcribing, setTranscribing] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [level, setLevel] = useState(0);
  const [speed, setSpeed] = useState(() => Number(localStorage.getItem("wb-speed") || 1));
  const [draft, setDraft] = useState("");
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState("");
  const [finishing, setFinishing] = useState(false);
  const [finishModalOpen, setFinishModalOpen] = useState(false);
  const [finishInstruction, setFinishInstruction] = useState("");
  const [finishPreset, setFinishPreset] = useState<FinishPresetId | null>("plan");
  const [interrupted, setInterrupted] = useState(false);
  const [plan, setPlan] = useState<PlanState | null>(null);
  const [planSent, setPlanSent] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [cancelledOverlay, setCancelledOverlay] = useState(false);
  const [recentBoards, setRecentBoards] = useState<RecentBoard[]>([]);
  const [hasBoardContent, setHasBoardContent] = useState(false);
  const [startDismissed, setStartDismissed] = useState(false);
  const [resumeMenuOpen, setResumeMenuOpen] = useState(false);
  const [drawings, setDrawings] = useState<LayoutDrawing[]>([]);
  const [activeDrawingId, setActiveDrawingId] = useState<string>("main");
  const [viewedDrawingId, setViewedDrawingId] = useState<string | null>(null);
  const [drawingsOpen, setDrawingsOpen] = useState<boolean>(false);
  const [navHistory, setNavHistory] = useState<string[]>([]);
  const [addingDrawing, setAddingDrawing] = useState(false);
  const [newDrawingDraft, setNewDrawingDraft] = useState("");
  const [annotating, setAnnotating] = useState(false);
  const [annotateTool, setAnnotateTool] = useState<AnnotateTool>("freedraw");
  const [annotateColor, setAnnotateColor] = useState<string>(DEFAULT_ANNOTATE_COLOR);
  const [annotatePrompt, setAnnotatePrompt] = useState("");
  const [annotateCount, setAnnotateCount] = useState(0);
  const [annotateSubmitting, setAnnotateSubmitting] = useState(false);
  const [hasSubmittedAnnotations, setHasSubmittedAnnotations] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const animRef = useRef<Animator | null>(null);
  const lastViewportRef = useRef<{ width: number; height: number; zoom: number } | null>(null);
  const vpTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reportViewportRef = useRef<(force?: boolean) => void>(() => {});
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const pinsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const prevOriginsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const layoutRef = useRef<BoardLayout | null>(null);
  const drawingsToggledRef = useRef(false);
  const viewedDrawingRef = useRef<string | null>(null);
  viewedDrawingRef.current = viewedDrawingId;
  const navigateRef = useRef<(id: string | "all", opts?: { recordBack?: boolean; notifyServer?: boolean }) => void>(() => {});
  const annotatingRef = useRef(false);
  annotatingRef.current = annotating;
  const annotatePromptRef = useRef("");
  annotatePromptRef.current = annotatePrompt;
  const annotateCountRef = useRef(0);
  annotateCountRef.current = annotateCount;
  const annotatePromptBaseRef = useRef("");
  const annotateBaselineIdsRef = useRef<Set<string>>(new Set());
  const submittedAnnotationIdsRef = useRef<Set<string>>(new Set());
  const preAnnotateRef = useRef<{
    activeTool: AppState["activeTool"];
    currentItemStrokeColor: AppState["currentItemStrokeColor"];
    currentItemStrokeWidth: AppState["currentItemStrokeWidth"];
    currentItemStrokeStyle: AppState["currentItemStrokeStyle"];
    currentItemOpacity: AppState["currentItemOpacity"];
    currentItemRoughness: AppState["currentItemRoughness"];
  } | null>(null);
  const annotateInputRef = useRef<HTMLInputElement | null>(null);
  const finishTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const speakerRef = useRef<Speaker | null>(null);
  if (!speakerRef.current) speakerRef.current = new Speaker();
  const micRef = useRef<Mic | null>(null);
  if (!micRef.current) micRef.current = new Mic();
  const speechEndRef = useRef<Promise<{ interrupted: boolean }>>(Promise.resolve({ interrupted: false }));
  const speakingRef = useRef(false);
  const pendingSaysRef = useRef(0);
  const genRef = useRef(0); // bumped when the user cuts in; older sentences are dropped
  const cutActiveRef = useRef(false);
  const listeningRef = useRef(false);
  const transcribingRef = useRef(false);
  transcribingRef.current = transcribing;
  const recRef = useRef<RecState | null>(null);
  const userBlocking = (): boolean => cutActiveRef.current || Boolean(recRef.current) || transcribingRef.current;
  const lastSayRef = useRef<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const reportTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const msgKey = useRef(0);
  const pressRef = useRef(0);

  const keys: Partial<Record<string, boolean>> = vstatus?.keys || {};
  const tts: TtsMode = (
    ttsPick === "auto" ? (vstatus?.tts || "browser") : (CLOUD.has(ttsPick) && !keys[ttsPick] ? "browser" : ttsPick)
  ) as TtsMode;
  const stt: SttMode = (
    sttPick === "auto" ? (vstatus?.stt || "browser") : (CLOUD.has(sttPick) && !keys[sttPick] ? "browser" : sttPick)
  ) as SttMode;
  const cloudStt = CLOUD.has(stt);
  const sttRef = useRef<SttMode>(stt);
  sttRef.current = stt;
  speakerRef.current.settings = {
    tts,
    voice: tts === "openai" ? voiceName.replace(/^openai:/, "") : tts === "browser" ? voiceName.replace(/^browser:/, "") : "",
    rate: 1,
  };
  if (tts === "elevenlabs") {
    speakerRef.current.settings.voice = vstatus?.hosted ? (elevenVoicePick || vstatus?.elevenVoice || "") : (vstatus?.elevenVoice || "");
  }

  useEffect(() => { localStorage.setItem("wb-tts", ttsPick); }, [ttsPick]);
  useEffect(() => { localStorage.setItem("wb-stt", sttPick); }, [sttPick]);
  useEffect(() => { localStorage.setItem("wb-voice-name", voiceName); }, [voiceName]);
  useEffect(() => { localStorage.setItem("wb-eleven-voice", elevenVoicePick); }, [elevenVoicePick]);
  useEffect(() => { localStorage.setItem("wb-handsfree", handsFree ? "1" : "0"); }, [handsFree]);

  const loadVoiceStatus = useCallback(
    () =>
      voiceApi<VoiceStatus>("/api/voice")
        .then((st) => { setVstatus(st); setStaleServer(false); })
        // An older board server still running for this conversation serves this
        // newer page but has no speech API: say how to restart it.
        .catch((err) => { if (err instanceof Error && /HTTP 404/.test(err.message)) setStaleServer(true); }),
    [],
  );
  useEffect(() => { void loadVoiceStatus(); }, [loadVoiceStatus]);
  useEffect(() => {
    if (!keys.elevenlabs || !settingsOpen) return;
    voiceApi<{ voices?: ElevenVoice[] }>("/api/voices").then((d) => setElevenVoices(d.voices || [])).catch(() => {});
  }, [keys.elevenlabs, settingsOpen]);
  useEffect(() => {
    speakerRef.current!.onError = (err) => {
      if (err instanceof Error && err.name === "NotAllowedError") setNeedsTap(true);
      else {
        const msg = err instanceof Error ? err.message : String(err);
        setMicError(`Voice: ${msg.slice(0, 140)}. Using the browser voice for now.`);
      }
    };
  }, []);
  // Browsers only play sound after the first click or key press on the page.
  useEffect(() => {
    const unlock = (): void => {
      setNeedsTap(false);
      void micRef.current?.ctx?.resume?.();
      // With cloud speech-to-text and mic access already granted, open the mic
      // now so the first push-to-talk doesn't lose its opening words.
      if (CLOUD.has(sttRef.current) && !micRef.current?.open) {
        navigator.permissions
          ?.query({ name: "microphone" as PermissionName })
          .then((p) => { if (p.state === "granted") return micRef.current?.ensureOpen(); })
          .catch(() => {});
      }
    };
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    return () => { window.removeEventListener("pointerdown", unlock, true); window.removeEventListener("keydown", unlock, true); };
  }, []);
  useEffect(() => {
    localStorage.setItem("wb-speed", String(speed));
    if (animRef.current) animRef.current.speed = speed;
  }, [speed]);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);
  useEffect(() => {
    if (!finishModalOpen) return;
    const t = setTimeout(() => {
      const el = finishTextareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }, 0);
    return () => clearTimeout(t);
  }, [finishModalOpen]);

  const send = (msg: ClientToServerMessage): void => {
    const ws = wsRef.current;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
  };

  const getViewport = useCallback((): ViewportInfo | null => {
    const s = api?.getAppState();
    const width = Math.round(boardRef.current?.clientWidth || s?.width || 0);
    const height = Math.round(boardRef.current?.clientHeight || s?.height || 0);
    if (!width || !height) return null;
    const zoom = Math.round((s?.zoom?.value || 1) * 100) / 100;
    const scrollX = Math.round(s?.scrollX || 0);
    const scrollY = Math.round(s?.scrollY || 0);
    return { width, height, zoom, scrollX, scrollY };
  }, [api]);

  const reportViewport = useCallback((force = false): void => {
    const vp = getViewport();
    if (!vp) return;
    const prev = lastViewportRef.current;
    if (!force && prev && prev.width === vp.width && prev.height === vp.height && prev.zoom === vp.zoom) return;
    lastViewportRef.current = { width: vp.width, height: vp.height, zoom: vp.zoom };
    send({ type: "viewport", ...vp });
  }, [getViewport]);
  reportViewportRef.current = reportViewport;

  useEffect(() => {
    const el = boardRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => reportViewportRef.current(), 150);
    });
    ro.observe(el);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  // Text is measured when it is placed, and the hand-drawn font loads in
  // pieces (by character range). Load the pieces this drawing needs first,
  // or labels are measured too narrow and get clipped at the edges.
  const fontsFor = async (layout: BoardLayout): Promise<void> => {
    const texts = [
      ...(layout.drawings || []).map((d) => d.title),
      ...layout.components.map((c) => c.label),
      ...(layout.items || []).map((i) => i.content || i.text || ""),
      ...(layout.notes || []).map((n) => n.text),
      ...(layout.edges || []).map((e) => e.label || ""),
      ...(layout.groups || []).map((g) => g.label || ""),
    ].join(" ");
    const families = new Set(["Excalifont"]);
    const fontMap: Record<string, string> = { normal: "Nunito", heading: "Lilita One", code: "Comic Shanns" };
    for (const x of [...layout.components, ...(layout.items || []), ...(layout.edges || []), ...(layout.groups || [])]) {
      const f = x.look?.font ? fontMap[x.look.font] : undefined;
      if (f) families.add(f);
    }
    try {
      await Promise.race([
        Promise.all([...families].map((f) => document.fonts.load(`20px "${f}"`, texts || "A"))),
        new Promise<void>((r) => setTimeout(r, 2500)),
      ]);
    } catch { /* draw anyway */ }
  };

  const finalElements = (layout: BoardLayout) => {
    layoutRef.current = layout;
    const a = animRef.current?.api;
    if (a && layout.files?.length) {
      a.addFiles(
        layout.files.map(
          (f): BinaryFileData => ({
            id: f.id as FileId,
            mimeType: f.mimeType as BinaryFileData["mimeType"],
            dataURL: f.dataURL as DataURL,
            created: Date.now(),
          }),
        ),
      );
    }
    const prev = animRef.current?.rendered;
    return toElements(buildSkeleton(layout, pinsRef.current), prev);
  };

  const syncLayoutDrawings = (layout: BoardLayout, resetOrigins = false): void => {
    const list = layout.drawings || [];
    const framed = list.length > 1 || list.some((d) => d.explicit);
    const nextOrigins = new Map(list.map((d) => [d.id, { x: d.x, y: d.y }]));
    if (!resetOrigins && framed && prevOriginsRef.current.size > 0) {
      const shiftPin = (id: string, dId?: string): void => {
        const pin = pinsRef.current.get(id);
        const key = dId || layout.activeDrawing;
        const prevO = prevOriginsRef.current.get(key);
        const nextO = nextOrigins.get(key);
        if (!pin || !prevO || !nextO) return;
        const dx = nextO.x - prevO.x;
        const dy = nextO.y - prevO.y;
        if (dx || dy) pinsRef.current.set(id, { x: pin.x + dx, y: pin.y + dy });
      };
      for (const c of layout.components) shiftPin(c.id, c.drawing);
      for (const it of layout.items || []) shiftPin(it.id, it.drawing);
    }
    prevOriginsRef.current = nextOrigins;
    setDrawings(list);
    setActiveDrawingId(layout.activeDrawing || "main");
    if (list.length >= 2 && !drawingsToggledRef.current) setDrawingsOpen(true);
  };

  const activeBoundsOf = (layout: BoardLayout): Rect | null => {
    const list = layout.drawings || [];
    if (list.length <= 1 && !list.some((d) => d.explicit)) return null;
    const d = list.find((x) => x.id === layout.activeDrawing);
    return d ? { x: d.x, y: d.y, w: d.w, h: d.h } : null;
  };

  const navigateToDrawing = useCallback((id: string | "all", opts?: { recordBack?: boolean; notifyServer?: boolean }) => {
    const anim = animRef.current;
    const layout = layoutRef.current;
    if (!anim) return;
    if (id === "all") {
      const list = layout?.drawings || [];
      let bounds: Rect | null = null;
      if (list.length > 0) {
        const minX = Math.min(...list.map((d) => d.x));
        const minY = Math.min(...list.map((d) => d.y));
        const maxX = Math.max(...list.map((d) => d.x + d.w));
        const maxY = Math.max(...list.map((d) => d.y + d.h));
        bounds = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
      } else if (api) {
        const els = api.getSceneElements().filter((e) => !e.isDeleted);
        if (els.length) {
          const minX = Math.min(...els.map((e) => e.x));
          const minY = Math.min(...els.map((e) => e.y));
          const maxX = Math.max(...els.map((e) => e.x + e.width));
          const maxY = Math.max(...els.map((e) => e.y + e.height));
          bounds = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
        }
      }
      if (bounds) void anim.focusBounds(bounds, { pad: 60, topPad: 84, bottomPad: 48, minZoom: 0.15, maxZoom: 1 });
      setViewedDrawingId(null);
      if (opts?.notifyServer !== false) send({ type: "focus_drawing", id: "all" });
      return;
    }
    const list = layout?.drawings || [];
    const target = list.find((d) => d.id === id) || list.find((d) => d.title.toLowerCase() === id.toLowerCase());
    if (!target) return;
    if (opts?.recordBack && viewedDrawingRef.current && viewedDrawingRef.current !== target.id) {
      const prevId = viewedDrawingRef.current;
      setNavHistory((h) => (h[h.length - 1] === prevId ? h : [...h.slice(-9), prevId]));
    }
    void anim.focusBounds(
      { x: target.x, y: target.y, w: target.w, h: target.h },
      { pad: 28, topPad: 76, bottomPad: 48, minZoom: MIN_READABLE_ZOOM, maxZoom: 1, anchor: "start" },
    );
    setViewedDrawingId(target.id);
    if (opts?.notifyServer !== false) send({ type: "focus_drawing", id: target.id });
  }, [api]);
  navigateRef.current = navigateToDrawing;

  // Speak one sentence and show it as a caption that types along with the
  // voice. Resolves once the voice has started, so the pen can draw while
  // Claude is still talking; speechEndRef resolves when it has finished.
  const startSpeech = (text: string, h: PreparedSpeech | null, drawingId?: string, drawingTitle?: string): Promise<void> => {
    const key = ++msgKey.current;
    setMessages((m) => [...m, { key, who: "claude", text, shown: 0, drawingId, drawingTitle }]);
    speakingRef.current = true;
    setSpeaking(true);
    if (!h) {
      speakingRef.current = false;
      setSpeaking(false);
      return Promise.resolve();
    }
    const { started, ended } = speakerRef.current!.play(h, (frac) => {
      const shown = Math.round(frac * text.length);
      setMessages((m) => m.map((x) => (x.key === key && x.shown !== shown ? { ...x, shown } : x)));
    });
    let tStart = performance.now();
    void started.then(() => { tStart = performance.now(); });
    speechEndRef.current = ended.then((r) => {
      setMessages((m) => m.map((x) => (x.key === key ? { ...x, shown: text.length } : x)));
      speakingRef.current = false;
      setSpeaking(false);
      send({ type: "metric", kind: "speech_done", textLen: text.length, ms: Math.round(performance.now() - tStart), interrupted: !!r?.interrupted });
      return r;
    });
    return started;
  };

  // The user started talking, typing, or clicked Stop: stop the voice and
  // animation, drop queued sentences, and tell the server to listen.
  const cutIn = (): void => {
    if (listeningRef.current && !speakingRef.current && pendingSaysRef.current === 0 && !animRef.current?.busy) return;
    genRef.current++;
    cutActiveRef.current = true;
    setInterrupted(true);
    speakerRef.current!.stop();
    animRef.current?.abort();
    send({ type: "interrupt" });
  };

  const clearSubmittedAnnotations = useCallback((): void => {
    const ids = submittedAnnotationIdsRef.current;
    if (ids.size === 0 || !api) return;
    const kept = api.getSceneElementsIncludingDeleted().filter((e) => !ids.has(e.id));
    ids.clear();
    api.updateScene({ elements: kept, captureUpdate: CaptureUpdateAction.NEVER });
    setHasSubmittedAnnotations(false);
  }, [api]);

  const enqueue = (job: () => Promise<void>): Promise<unknown> => {
    queueRef.current = queueRef.current.then(job).catch((err) => console.error(err));
    return queueRef.current;
  };

  const onServerMessage = useCallback((msg: ServerToClientMessage) => {
    const anim = animRef.current;
    switch (msg.type) {
      case "snapshot": {
        listeningRef.current = !!msg.listening;
        setListening(!!msg.listening);
        if (msg.host) setHost(msg.host);
        if (msg.hostProduct) setHostProduct(msg.hostProduct);
        if (msg.metrics) setMetrics(msg.metrics);
        if (msg.recentBoards) setRecentBoards(msg.recentBoards);
        const snapshotHasContent = Boolean(
          msg.layout.components.length ||
          (msg.layout.items?.length ?? 0) ||
          (msg.layout.notes?.length ?? 0) ||
          (msg.layout.groups?.length ?? 0) ||
          (msg.layout.drawings?.length ?? 0) > 1 ||
          msg.layout.drawings?.some((d) => d.explicit) ||
          msg.userElements?.length,
        );
        setHasBoardContent(snapshotHasContent);
        if (!msg.transcript.length) {
          setPlan(null);
          setFinishing(false);
          setFinishModalOpen(false);
          setPlanSent(false);
          setCancelled(false);
          setCancelledOverlay(false);
          cutActiveRef.current = false;
          setInterrupted(false);
          if (!snapshotHasContent) {
            setStartDismissed(false);
            setResumeMenuOpen(false);
            setNavHistory([]);
            setViewedDrawingId(null);
          }
        }
        if (msg.title) { setTitle(msg.title); document.title = `${msg.title} · Skiss`; }
        setMessages(msg.transcript.map((t) => ({
          key: ++msgKey.current,
          who: t.who,
          text: t.text,
          shown: t.text.length,
          drawingId: t.drawingId,
          drawingTitle: t.drawingTitle,
          isAnnotation: t.isAnnotation,
        })));
        pinsRef.current = new Map();
        syncLayoutDrawings(msg.layout, true);
        void enqueue(async () => {
          clearSubmittedAnnotations();
          if (anim && api) {
            const hasUser = api.getSceneElements().some((e) => !isClaude(e));
            if (!hasUser && msg.userElements?.length) {
              const activeUser = (msg.userElements as ExcalidrawElement[]).filter((e) => !e.isDeleted);
              api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted().filter(isClaude), ...activeUser] });
            }
            if (!msg.userElements?.length && !snapshotHasContent) {
              // Fresh board: drop anything the user drew in an earlier session.
              api.updateScene({ elements: api.getSceneElements().filter(isClaude) });
            }
            await fontsFor(msg.layout);
            const els = finalElements(msg.layout);
            anim.instant(els);
            const urlDrawing = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("drawing") : null;
            const list = msg.layout.drawings || [];
            const targetD = urlDrawing ? list.find((d) => d.id === urlDrawing) : list.length > 1 ? list.find((d) => d.id === msg.layout.activeDrawing) : null;
            if (targetD) {
              await anim.focusBounds({ x: targetD.x, y: targetD.y, w: targetD.w, h: targetD.h });
              setViewedDrawingId(targetD.id);
            } else {
              const focusEls = els.length ? els : api.getSceneElements();
              if (focusEls.length) await anim.ensureVisible(focusEls);
            }
          }
        });
        break;
      }
      case "step": {
        syncLayoutDrawings(msg.layout);
        if (
          msg.layout.components.length ||
          (msg.layout.items?.length ?? 0) ||
          (msg.layout.notes?.length ?? 0) ||
          (msg.layout.groups?.length ?? 0) ||
          (msg.layout.drawings?.length ?? 0) > 1 ||
          msg.layout.drawings?.some((d) => d.explicit)
        ) {
          setHasBoardContent(true);
        }
        if (userBlocking() && msg.seq > 0) {
          send({ type: "ack", seq: msg.seq, interrupted: true });
          break;
        }
        const enqAt = performance.now();
        void enqueue(async () => {
          if (userBlocking() && msg.seq > 0) {
            send({ type: "ack", seq: msg.seq, interrupted: true });
            return;
          }
          clearSubmittedAnnotations();
          const queueWaitMs = Math.round(performance.now() - enqAt);
          let fontsMs = 0;
          let animateMs = 0;
          if (anim) {
            const f0 = performance.now();
            await fontsFor(msg.layout);
            fontsMs = Math.round(performance.now() - f0);
            const els = finalElements(msg.layout);
            const a0 = performance.now();
            if (msg.seq === 0) anim.instant(els);
            else await anim.step(els, activeBoundsOf(msg.layout));
            animateMs = Math.round(performance.now() - a0);
          }
          if (msg.seq > 0) {
            const vp = getViewport();
            if (vp) lastViewportRef.current = { width: vp.width, height: vp.height, zoom: vp.zoom };
            send({
              type: "ack",
              seq: msg.seq,
              ...(anim?.aborted || userBlocking() ? { interrupted: true } : {}),
              timing: { queueWaitMs, fontsMs, animateMs },
              ...(vp ? { viewport: vp } : {}),
            });
          }
        });
        break;
      }
      case "say": {
        if (userBlocking()) {
          send({ type: "ack", seq: msg.seq, interrupted: true });
          break;
        }
        const gen = genRef.current;
        const text = msg.entry.text;
        pendingSaysRef.current++;
        // Fetch the audio now, while earlier speech and drawing still play.
        const h = gen === genRef.current ? speakerRef.current!.prepare(text) : null;
        lastSayRef.current = text;
        const enqAt = performance.now();
        void enqueue(async () => {
          await speechEndRef.current; // one sentence at a time
          const waitPrevSpeechMs = Math.round(performance.now() - enqAt);
          pendingSaysRef.current--;
          if (gen !== genRef.current || userBlocking()) {
            send({ type: "ack", seq: msg.seq, interrupted: true });
            return;
          }
          const s0 = performance.now();
          await startSpeech(text, h, msg.entry.drawingId, msg.entry.drawingTitle);
          const ttsStartMs = Math.round(performance.now() - s0);
          send({
            type: "ack",
            seq: msg.seq,
            started: true,
            timing: { waitPrevSpeechMs, ttsStartMs, ttsProvider: speakerRef.current!.settings.tts },
          });
        });
        break;
      }
      case "metrics":
        setMetrics(msg.metrics);
        break;
      case "reload":
        // The page was rebuilt: load the new version. The board and chat come
        // back from the server.
        window.location.reload();
        break;
      case "transcript":
        setMessages((m) => [
          ...m,
          {
            key: ++msgKey.current,
            who: msg.entry.who,
            text: msg.entry.text,
            shown: msg.entry.text.length,
            drawingId: msg.entry.drawingId,
            drawingTitle: msg.entry.drawingTitle,
            isAnnotation: msg.entry.isAnnotation,
          },
        ]);
        break;
      case "listening":
        listeningRef.current = !!msg.on;
        setListening(msg.on);
        if (msg.on) {
          cutActiveRef.current = false;
          setInterrupted(false);
          setCancelled(false);
          setCancelledOverlay(false);
        }
        break;
      case "turn_started":
        cutActiveRef.current = false;
        setInterrupted(false);
        break;
      case "plan":
        setFinishing(false);
        setFinishModalOpen(false);
        setPlan({ plan: msg.plan, files: msg.files });
        setPlanSent(true);
        // The session is over: close the tab if the browser lets a page do
        // that, otherwise the "done" screen below stays up.
        setTimeout(() => { try { window.close(); } catch { /* ignore */ } }, 1200);
        break;
      case "cancelled":
        setFinishing(false);
        setFinishModalOpen(false);
        setCancelled(true);
        setCancelledOverlay(true);
        setTimeout(() => { try { window.close(); } catch { /* ignore */ } }, 1200);
        break;
      case "title":
        setTitle(msg.title);
        document.title = `${msg.title} · Skiss`;
        break;
      case "focus_drawing":
        navigateRef.current(msg.id, { notifyServer: false });
        break;
      case "focus_view":
        void enqueue(async () => {
          if (anim) {
            if (msg.all) {
              const list = layoutRef.current?.drawings || [];
              let bounds: Rect | null = null;
              if (list.length > 0) {
                const minX = Math.min(...list.map((d) => d.x));
                const minY = Math.min(...list.map((d) => d.y));
                const maxX = Math.max(...list.map((d) => d.x + d.w));
                const maxY = Math.max(...list.map((d) => d.y + d.h));
                bounds = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
              } else if (api) {
                const els = api.getSceneElements().filter((e) => !e.isDeleted);
                if (els.length) {
                  const minX = Math.min(...els.map((e) => e.x));
                  const minY = Math.min(...els.map((e) => e.y));
                  const maxX = Math.max(...els.map((e) => e.x + e.width));
                  const maxY = Math.max(...els.map((e) => e.y + e.height));
                  bounds = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
                }
              }
              if (bounds) {
                await anim.focusBounds(bounds, {
                  pad: 60,
                  topPad: 84,
                  bottomPad: 48,
                  minZoom: msg.minZoom ?? 0.15,
                  maxZoom: msg.maxZoom ?? 1,
                  fixedZoom: msg.zoom,
                });
              }
              setViewedDrawingId(null);
            } else if (msg.bounds) {
              await anim.focusBounds(msg.bounds, {
                pad: 40,
                topPad: 76,
                bottomPad: 48,
                minZoom: msg.minZoom ?? MIN_READABLE_ZOOM,
                maxZoom: msg.maxZoom ?? 1.15,
                fixedZoom: msg.zoom,
              });
            }
          }
          if (msg.seq > 0) {
            const vp = getViewport();
            if (vp) lastViewportRef.current = { width: vp.width, height: vp.height, zoom: vp.zoom };
            send({ type: "ack", seq: msg.seq, ...(vp ? { viewport: vp } : {}) });
          }
        });
        break;
      case "export":
        if (!api) break;
        void enqueue(async () => {
          const elements = api.getSceneElements().filter((e) => {
            if (submittedAnnotationIdsRef.current.has(e.id)) return false;
            if (annotatingRef.current && !isClaude(e) && !annotateBaselineIdsRef.current.has(e.id)) return false;
            return true;
          });
          const appState = api.getAppState();
          const files = api.getFiles();
          const scene = JSON.parse(serializeAsJSON(elements, appState, files, "local")) as unknown;
          let png: string | null = null;
          try {
            const blob = await exportToBlob({
              elements,
              appState: { ...appState, exportBackground: true, viewBackgroundColor: "#ffffff" },
              files,
              mimeType: "image/png",
              exportPadding: 24,
            });
            const buf = new Uint8Array(await blob.arrayBuffer());
            let bin = "";
            for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
            png = btoa(bin);
          } catch (err) { console.error(err); }
          send({ type: "ack", seq: msg.seq, scene, png });
        });
        break;
    }
  }, [api, clearSubmittedAnnotations]);

  // WebSocket with reconnect.
  useEffect(() => {
    if (!api) return;
    animRef.current = new Animator(api, { onPen: setPen, onBusy: setDrawing });
    animRef.current.speed = speed;
    let closed = false;
    let retry = 500;
    const connect = (): void => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const wsUrl = session.hosted
        ? `${proto}://${location.host}/ws/client?session=${encodeURIComponent(session.sessionId)}&token=${encodeURIComponent(session.token)}`
        : `${proto}://${location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      ws.onopen = () => {
        setConnected(true);
        setSessionEnded(false);
        retry = 500;
        void loadVoiceStatus();
        reportViewportRef.current(true);
      };
      ws.onmessage = (ev: MessageEvent<string>) => onServerMessage(JSON.parse(ev.data) as ServerToClientMessage);
      ws.onclose = (ev: CloseEvent) => {
        setConnected(false);
        if (ev.code === 4404 || ev.code === 4403) {
          closed = true;
          setSessionEnded(true);
          return;
        }
        if (!closed) setTimeout(connect, (retry = Math.min(5000, retry * 1.5)));
      };
    };
    connect();
    const onPageHide = (): void => {
      closed = true;
      try { wsRef.current?.close(1000, "page closed"); } catch { /* ignore */ }
    };
    const onPageShow = (ev: PageTransitionEvent): void => {
      if (ev.persisted && closed) {
        closed = false;
        connect();
      }
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      closed = true;
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      wsRef.current?.close();
    };
  }, [api, onServerMessage, loadVoiceStatus]);

  // Tell the server what the user drew, and which of Claude's boxes they moved.
  const onBoardChange = useCallback((elements: readonly ExcalidrawElement[]) => {
    if (annotatingRef.current) {
      clearTimeout(reportTimer.current);
      const count = elements.filter(
        (e) => !e.isDeleted && !isClaude(e) && !annotateBaselineIdsRef.current.has(e.id),
      ).length;
      setAnnotateCount(count);
      return;
    }
    clearTimeout(reportTimer.current);
    reportTimer.current = setTimeout(() => {
      if (annotatingRef.current) return;
      const anim = animRef.current;
      if (!anim || anim.busy) return;
      const moved: MovedItem[] = [];
      for (const el of elements) {
        const wb = el.customData?.wb as string | undefined;
        const key = el.customData?.key as string | undefined;
        if (!isClaude(el) || el.isDeleted || !wb || !key || !["component", "item"].includes(wb)) continue;
        if (wb === "item" && el.id.includes(":r:")) continue;
        const r = anim.rendered.get(el.id);
        if (r && (Math.abs(r.x - el.x) > 2 || Math.abs(r.y - el.y) > 2)) {
          moved.push({ id: key, x: el.x, y: el.y });
          pinsRef.current.set(key, { x: el.x, y: el.y });
          anim.rendered.set(el.id, el);
          anim.live.set(el.id, el);
        }
      }
      const user = elements.filter(
        (e) => !isClaude(e) && !e.isDeleted && !submittedAnnotationIdsRef.current.has(e.id),
      );
      if (user.length > 0) setHasBoardContent(true);
      send({
        type: "user_board",
        elements: user,
        summary: describeUserBoard(elements, submittedAnnotationIdsRef.current),
        moved,
      });
    }, 700);
  }, []);

  // ---- talking: push-to-talk or hands-free ------------------------------
  // Cloud speech-to-text records the mic as WAV and sends it to the local
  // server when you stop. The browser's own recognizer runs alongside it only
  // to show your words live; it is also the free fallback.
  const SpeechRec = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : undefined;

  const boardHints = (): string[] => {
    const l = layoutRef.current;
    if (!l) return [];
    return [
      ...(l.drawings || []).map((d) => d.title),
      ...(l.components || []).map((c) => c.label),
      ...(l.edges || []).map((e) => e.label),
      ...(l.groups || []).map((g) => g.label),
    ]
      .filter((x): x is string => Boolean(x))
      .flatMap((t) => String(t).split(/\n/));
  };

  const userSaid = (text: string, source?: "voice" | "typed", timing: ClientTiming | null = null): void => {
    clearSubmittedAnnotations();
    setStartDismissed(true);
    setResumeMenuOpen(false);
    send({ type: "user_message", text, ...(source ? { source } : {}), ...(timing ? { timing } : {}) });
    setDraft("");
  };

  // The browser recognizer. With send=false it only previews the words.
  const startBrowserRec = (state: RecState, sendWhenDone: boolean): BrowserRecHandle | null => {
    if (!SpeechRec) return null;
    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || "en-US";
    const b: BrowserRecHandle = { rec, finalText: "", interim: "", stopMode: null };
    rec.onresult = (ev) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) b.finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      b.interim = interim;
      const spoken = (b.finalText + interim).trim();
      if (recRef.current === state) {
        if (annotatingRef.current) {
          setAnnotatePrompt([annotatePromptBaseRef.current, spoken].filter(Boolean).join(" "));
        } else {
          setDraft(spoken);
        }
      }
    };
    rec.onerror = (ev) => {
      if (!sendWhenDone) return;
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        setMicError("Microphone access is blocked. Allow it in the address bar, or type instead.");
        b.stopMode = "cancel";
      } else if (ev.error === "network") {
        setMicError("Speech recognition needs an internet connection. You can still type.");
        b.stopMode = "cancel";
      }
    };
    rec.onend = () => {
      // Chrome ends a session after a long silence; keep listening until the user stops.
      if (!b.stopMode) { try { rec.start(); return; } catch { /* fall through */ } }
      if (!sendWhenDone) return;
      if (recRef.current === state) recRef.current = null;
      setRecording(false);
      const text = (b.finalText + " " + b.interim).trim();
      const sttMs = b.releasedAt ? Date.now() - b.releasedAt : 0;
      if (annotatingRef.current) {
        if (b.stopMode === "send" && text) {
          setAnnotatePrompt([annotatePromptBaseRef.current, text].filter(Boolean).join(" "));
        } else if (b.stopMode === "cancel") {
          setAnnotatePrompt(annotatePromptBaseRef.current);
        }
      } else if (b.stopMode === "send" && text) {
        userSaid(text, "voice", { mode: "browser", sttMs, totalInputMs: sttMs });
      } else if (b.stopMode === "cancel") {
        setDraft("");
      }
    };
    try { rec.start(); } catch { return null; }
    return b;
  };

  const startTalk = async ({ auto = false }: { auto?: boolean } = {}): Promise<void> => {
    if (recRef.current) return;
    setMicError("");
    setStartDismissed(true);
    setResumeMenuOpen(false);
    if (annotatingRef.current) annotatePromptBaseRef.current = annotatePromptRef.current;
    // Talking over Claude interrupts it, like in a real conversation.
    cutIn();
    const mode = sttRef.current;
    if (!CLOUD.has(mode)) {
      if (!SpeechRec) { setMicError("Voice input needs Chrome, Edge or Safari, or a speech key in Voice settings. You can still type."); return; }
      const state: RecState = { cloud: false };
      recRef.current = state;
      const b = startBrowserRec(state, true);
      if (!b) { recRef.current = null; setMicError("Couldn't start the microphone."); return; }
      state.b = b;
      setRecording(true);
      return;
    }
    const state: RecState = { cloud: true, auto, provider: mode, opening: true, stopMode: null };
    recRef.current = state;
    setRecording(true);
    try {
      await micRef.current!.ensureOpen();
    } catch (err) {
      recRef.current = null;
      setRecording(false);
      const isDenied = err instanceof Error && err.name === "NotAllowedError";
      const msg = err instanceof Error ? err.message : String(err);
      setMicError(isDenied ? "Microphone access is blocked. Allow it in the address bar, or type instead." : `Couldn't open the microphone: ${msg}`);
      return;
    }
    state.opening = false;
    if (state.stopMode === "cancel" || recRef.current !== state) {
      if (recRef.current === state) { recRef.current = null; setRecording(false); }
      return;
    }
    micRef.current!.start();
    state.preview = startBrowserRec(state, false);
    if (state.stopMode) stopTalk(state.stopMode);
  };

  const stopTalk = (mode: "send" | "cancel" = "send"): void => {
    const st = recRef.current;
    if (!st) return;
    if (!st.cloud) {
      if (!st.b) return;
      st.b.stopMode = mode;
      st.b.releasedAt = Date.now();
      // Give the recognizer a moment to finalize the last words.
      const b = st.b;
      setTimeout(() => { try { b.rec.stop(); } catch { /* already stopped */ } }, 350);
      return;
    }
    if (st.opening) { st.stopMode = mode; return; }
    if (st.stopping) return;
    st.stopping = true;
    const releasedAt = Date.now();
    // Keep recording a moment so the last word isn't cut off.
    setTimeout(async () => {
      const tailMs = Date.now() - releasedAt;
      const rec = micRef.current!.stop();
      if (st.preview) { st.preview.stopMode = "cancel"; try { st.preview.rec.stop(); } catch { /* ignore */ } }
      const previewText = st.preview ? (st.preview.finalText + " " + st.preview.interim).trim() : "";
      if (recRef.current === st) recRef.current = null;
      setRecording(false);
      if (mode !== "send" || !rec || rec.seconds < 0.5) {
        if (annotatingRef.current) setAnnotatePrompt(annotatePromptBaseRef.current);
        else setDraft("");
        return;
      }
      setTranscribing(true);
      const sttT0 = Date.now();
      try {
        const meta = JSON.stringify({ hints: boardHints(), title, lang: navigator.language });
        const { text } = await voiceApi<{ text: string }>(`/api/stt?provider=${st.provider}&meta=${encodeURIComponent(meta)}`, {
          method: "POST",
          headers: { "content-type": "audio/wav" },
          body: rec.wav,
        });
        const sttMs = Date.now() - sttT0;
        const timing: ClientTiming = {
          mode: st.provider,
          tailMs,
          sttMs,
          totalInputMs: Date.now() - releasedAt,
          audioSeconds: Number(rec.seconds.toFixed(2)),
          audioBytes: rec.wav?.size || 0,
        };
        if (annotatingRef.current) {
          const finalSpoken = text || (!st.auto ? previewText : "");
          if (finalSpoken) setAnnotatePrompt([annotatePromptBaseRef.current, finalSpoken].filter(Boolean).join(" "));
          else setAnnotatePrompt(annotatePromptBaseRef.current);
        } else {
          if (text) userSaid(text, "voice", timing);
          else if (!st.auto && previewText) userSaid(previewText, "voice", timing);
          else setDraft("");
        }
      } catch (err) {
        const sttMs = Date.now() - sttT0;
        const timing: ClientTiming = {
          mode: st.provider,
          tailMs,
          sttMs,
          totalInputMs: Date.now() - releasedAt,
          audioSeconds: Number(rec.seconds.toFixed(2)),
          audioBytes: rec.wav?.size || 0,
          fallback: "browser",
        };
        const errMsg = err instanceof Error ? err.message : String(err);
        if (annotatingRef.current) {
          if (previewText) {
            setAnnotatePrompt([annotatePromptBaseRef.current, previewText].filter(Boolean).join(" "));
            setMicError(`${NAMES[st.provider]} didn't answer (${errMsg.slice(0, 80)}), so I used the browser's transcription.`);
          } else {
            setAnnotatePrompt(annotatePromptBaseRef.current);
            setMicError(`${NAMES[st.provider]} couldn't transcribe that: ${errMsg.slice(0, 120)}`);
          }
        } else if (previewText) {
          userSaid(previewText, "voice", timing);
          setMicError(`${NAMES[st.provider]} didn't answer (${errMsg.slice(0, 80)}), so I used the browser's transcription.`);
        } else {
          setDraft("");
          setMicError(`${NAMES[st.provider]} couldn't transcribe that: ${errMsg.slice(0, 120)}`);
        }
      } finally {
        setTranscribing(false);
      }
    }, 300);
  };

  // ---- annotate mode: hand-drawn markup + optional prompt ---------------
  const getActiveAnnotationElements = (): ExcalidrawElement[] => {
    if (!api) return [];
    return api.getSceneElements().filter(
      (e) => !e.isDeleted && !isClaude(e) && !annotateBaselineIdsRef.current.has(e.id),
    );
  };

  const restorePreAnnotateState = (): void => {
    if (api && preAnnotateRef.current) {
      const prev = preAnnotateRef.current;
      api.updateScene({
        appState: {
          currentItemStrokeColor: prev.currentItemStrokeColor,
          currentItemStrokeWidth: prev.currentItemStrokeWidth,
          currentItemStrokeStyle: prev.currentItemStrokeStyle,
          currentItemOpacity: prev.currentItemOpacity,
          currentItemRoughness: prev.currentItemRoughness,
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      if (prev.activeTool.type !== "custom" && prev.activeTool.type !== "image") {
        api.setActiveTool({ type: prev.activeTool.type, locked: prev.activeTool.locked });
      } else {
        api.setActiveTool({ type: "selection" });
      }
    }
    preAnnotateRef.current = null;
    annotatingRef.current = false;
    setAnnotating(false);
  };

  const enterAnnotateMode = (): void => {
    if (!api || annotatingRef.current || finishing || finishModalOpen || cancelled || sessionEnded) return;
    cutIn();
    setStartDismissed(true);
    setResumeMenuOpen(false);
    clearSubmittedAnnotations();
    const s = api.getAppState();
    preAnnotateRef.current = {
      activeTool: s.activeTool,
      currentItemStrokeColor: s.currentItemStrokeColor,
      currentItemStrokeWidth: s.currentItemStrokeWidth,
      currentItemStrokeStyle: s.currentItemStrokeStyle,
      currentItemOpacity: s.currentItemOpacity,
      currentItemRoughness: s.currentItemRoughness,
    };
    annotateBaselineIdsRef.current = new Set(
      api.getSceneElements().filter((e) => !e.isDeleted).map((e) => e.id),
    );
    api.updateScene({
      appState: {
        currentItemStrokeColor: annotateColor,
        currentItemStrokeWidth: 2,
        currentItemStrokeStyle: "solid",
        currentItemOpacity: 100,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    api.setActiveTool({ type: "freedraw", locked: true });
    annotatingRef.current = true;
    setAnnotating(true);
    setAnnotateTool("freedraw");
    setAnnotateCount(0);
    setAnnotatePrompt("");
  };

  const applyAnnotateTool = (tool: AnnotateTool): void => {
    setAnnotateTool(tool);
    if (!api) return;
    api.setActiveTool({ type: tool, locked: tool !== "text" });
  };

  const applyAnnotateColor = (hex: string): void => {
    setAnnotateColor(hex);
    if (!api) return;
    api.updateScene({
      appState: { currentItemStrokeColor: hex },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  };

  const clearActiveAnnotations = (): void => {
    if (!api) return;
    const kept = api.getSceneElementsIncludingDeleted().filter(
      (e) => isClaude(e) || annotateBaselineIdsRef.current.has(e.id),
    );
    api.updateScene({ elements: kept, captureUpdate: CaptureUpdateAction.NEVER });
    setAnnotateCount(0);
  };

  const cancelAnnotate = (): void => {
    if (recRef.current) stopTalk("cancel");
    clearActiveAnnotations();
    setAnnotatePrompt("");
    restorePreAnnotateState();
  };

  const submitAnnotate = async (): Promise<void> => {
    if (!api || annotateSubmitting) return;
    if (recRef.current) stopTalk("cancel");
    const annEls = getActiveAnnotationElements();
    const prompt = annotatePrompt.trim();
    if (annEls.length === 0 && !prompt) {
      cancelAnnotate();
      return;
    }
    if (annEls.length === 0 && prompt) {
      restorePreAnnotateState();
      setAnnotatePrompt("");
      userSaid(prompt, "typed");
      return;
    }

    setAnnotateSubmitting(true);
    const allEls = api.getSceneElements();
    const summary = describeAnnotations(allEls, annEls, layoutRef.current);

    let png: string | null = null;
    try {
      const exportEls = selectElementsForAnnotationExport(allEls, annEls, layoutRef.current);
      const blob = await exportToBlob({
        elements: exportEls,
        appState: { ...api.getAppState(), exportBackground: true, viewBackgroundColor: "#ffffff" },
        files: api.getFiles(),
        mimeType: "image/png",
        exportPadding: 24,
        maxWidthOrHeight: 1600,
      });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      png = btoa(bin);
    } catch (err) {
      console.error(err);
    }

    const annIds = new Set(annEls.map((e) => e.id));
    submittedAnnotationIdsRef.current = annIds;
    api.updateScene({
      elements: api.getSceneElementsIncludingDeleted().map((e) =>
        annIds.has(e.id) ? { ...e, opacity: 50, locked: true } : e,
      ),
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    setHasSubmittedAnnotations(true);
    restorePreAnnotateState();
    setAnnotatePrompt("");
    setAnnotateCount(0);
    setAnnotateSubmitting(false);

    send({
      type: "user_annotation",
      ...(prompt ? { prompt } : {}),
      summary: summary.items,
      targets: summary.targets,
      drawingIds: summary.drawingIds,
      png,
    });
  };

  // Hands-free: the mic stays open and a pause ends your turn.
  useEffect(() => {
    const mic = micRef.current!;
    mic.speakingOut = () => speakingRef.current;
    if (!handsFree || !cloudStt || cancelled || planSent || annotating || finishModalOpen) { mic.onVoice = null; return; }
    mic.ensureOpen().catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      setMicError(`Couldn't open the microphone: ${msg}`);
      setHandsFree(false);
    });
    mic.onVoice = (ev) => {
      if (ev === "start" && !recRef.current) void startTalk({ auto: true });
      if (ev === "end" && recRef.current?.auto) stopTalk("send");
    };
    const t = setInterval(() => setLevel(mic.level), 120);
    return () => { clearInterval(t); mic.onVoice = null; };
  });
  useEffect(() => {
    if ((!handsFree || cancelled || planSent) && micRef.current?.open && !recRef.current) micRef.current.close();
  }, [handsFree, cancelled, planSent]);

  // Mic button: hold it to talk, or click once to start and again to send.
  const onMicDown = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    e.preventDefault();
    if (recRef.current) { stopTalk("send"); pressRef.current = 0; return; }
    pressRef.current = Date.now();
    void startTalk();
  };
  const onMicUp = (): void => {
    if (pressRef.current && Date.now() - pressRef.current > 450) stopTalk("send");
    pressRef.current = 0;
  };

  // Hold Space anywhere (except while typing) to talk.
  useEffect(() => {
    const typing = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      return el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.tagName === "SELECT" || el.isContentEditable;
    };
    const down = (e: KeyboardEvent): void => {
      const modalOpen = settingsOpen || finishModalOpen;
      if (e.code === "Escape") {
        if (finishModalOpen) { e.preventDefault(); setFinishModalOpen(false); return; }
        if (settingsOpen) { e.preventDefault(); setSettingsOpen(false); return; }
        if (recRef.current) { stopTalk("cancel"); return; }
        if (annotatingRef.current) {
          if (!api?.getAppState()?.editingTextElement) {
            e.preventDefault();
            cancelAnnotate();
          }
          return;
        }
        if (!listeningRef.current) { cutIn(); return; }
      }
      if (annotatingRef.current && (e.metaKey || e.ctrlKey) && e.key === "Enter") {
        if (annotateCountRef.current > 0 || annotatePromptRef.current.trim()) {
          e.preventDefault();
          void submitAnnotate();
          return;
        }
      }
      if (e.altKey && !e.metaKey && !e.ctrlKey && !modalOpen && !typing(e.target)) {
        if (e.key.toLowerCase() === "a") {
          e.preventDefault();
          if (!annotatingRef.current) enterAnnotateMode();
          else if (annotateCountRef.current === 0 && !annotatePromptRef.current.trim()) cancelAnnotate();
          return;
        }
        if (e.key === "0") {
          e.preventDefault();
          navigateRef.current("all");
          return;
        }
        if (/^[1-9]$/.test(e.key)) {
          const d = layoutRef.current?.drawings?.[Number(e.key) - 1];
          if (d) {
            e.preventDefault();
            navigateRef.current(d.id, { recordBack: true });
            return;
          }
        }
      }
      if (modalOpen || e.code !== "Space" || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) void startTalk();
    };
    const up = (e: KeyboardEvent): void => {
      const modalOpen = settingsOpen || finishModalOpen;
      if (modalOpen || e.code !== "Space" || (!recRef.current && (e.metaKey || e.ctrlKey || e.altKey)) || typing(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      stopTalk("send");
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    return () => { window.removeEventListener("keydown", down, true); window.removeEventListener("keyup", up, true); };
  });

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const t = draft.trim();
    if (!t) return;
    userSaid(t);
  };

  const onDraftChange = (e: ChangeEvent<HTMLTextAreaElement>): void => {
    setDraft(e.target.value);
    setStartDismissed(true);
    setResumeMenuOpen(false);
    // Starting to type while Claude is talking counts as cutting in.
    cutIn();
  };

  const openFinishModal = (): void => {
    if (!connected || finishing || cancelled) return;
    if (recRef.current) stopTalk("cancel");
    const defaultPrompt = buildDefaultFinishPrompt({ title, drawings, layout: layoutRef.current }, "plan");
    setFinishPreset("plan");
    setFinishInstruction(defaultPrompt);
    setFinishModalOpen(true);
  };

  const pickFinishPreset = (preset: FinishPresetId): void => {
    setFinishPreset(preset);
    setFinishInstruction(buildDefaultFinishPrompt({ title, drawings, layout: layoutRef.current }, preset));
    finishTextareaRef.current?.focus();
  };

  const confirmFinish = (): void => {
    const instruction = finishInstruction.trim();
    if (finishing || !instruction) return;
    setFinishModalOpen(false);
    cutIn();
    setFinishing(true);
    send({ type: "finish", instruction });
  };

  const cancel = (): void => {
    if (finishing || cancelled) return;
    setFinishModalOpen(false);
    if (recRef.current) stopTalk("cancel");
    genRef.current++;
    cutActiveRef.current = true;
    speakerRef.current!.stop();
    animRef.current?.abort();
    setCancelled(true);
    setCancelledOverlay(true);
    send({ type: "cancel" });
  };

  const saveKey = async (provider: string, remove = false): Promise<void> => {
    const key = remove ? "" : (keyDraft[provider] || "").trim();
    if (!remove && !key) return;
    setKeyMsg((m) => ({ ...m, [provider]: remove ? "Removing…" : "Checking…" }));
    try {
      const st = await voiceApi<VoiceStatus>("/api/voice/key", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider, key }),
      });
      setVstatus(st);
      setKeyDraft((d) => ({ ...d, [provider]: "" }));
      setKeyMsg((m) => ({ ...m, [provider]: remove ? "Removed" : "Saved ✓" }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setKeyMsg((m) => ({ ...m, [provider]: `Didn't work: ${msg.slice(0, 120)}` }));
    }
  };

  const pickElevenVoice = async (id: string): Promise<void> => {
    setElevenVoicePick(id);
    try {
      const st = await voiceApi<VoiceStatus>("/api/voice/eleven-voice", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });
      setVstatus(st);
    } catch { /* ignore */ }
  };

  const preview = (): void => {
    speakerRef.current!.stop();
    const h = speakerRef.current!.prepare("Hi, this is how I sound. Shall we sketch something?");
    speakerRef.current!.play(h, () => {});
  };

  const status = sessionEnded
    ? { text: "Session ended — run /whiteboard to start a new one", cls: "off" }
    : !connected
      ? { text: `Reconnecting to ${host}…`, cls: "off" }
    : finishing
      ? { text: `${host} is wrapping up…`, cls: "busy" }
    : planSent && !listening
      ? { text: `Sent to ${host}`, cls: "you" }
    : cancelled && !listening
      ? { text: `Cancelled — back in ${hostProduct}`, cls: "" }
    : recording
      ? { text: "Listening to you…", cls: "rec" }
    : transcribing
      ? { text: "Got it…", cls: "busy" }
    : annotating
      ? { text: "Annotating board…", cls: "annotate" }
    : interrupted
      ? { text: `Stopping ${host}…`, cls: "rec" }
    : drawing
      ? { text: speaking ? `${host} is drawing and talking…` : `${host} is drawing…`, cls: "busy" }
    : speaking
      ? { text: `${host} is talking…`, cls: "busy" }
    : listening
      ? { text: handsFree && cloudStt ? "Your turn, just talk" : "Your turn", cls: "you" }
      : { text: `${host} is thinking…`, cls: "think" };

  const bVoices = settingsOpen ? browserVoices() : [];
  const talkHint = handsFree && cloudStt
    ? "Hands-free: just talk, a pause sends it · Space still works · Enter sends typed text"
    : "Hold Space or the 🎤 to talk · Enter sends typed text";

  const showStartStrip =
    connected &&
    !sessionEnded &&
    !plan &&
    !cancelled &&
    !finishing &&
    !finishModalOpen &&
    !startDismissed &&
    !hasBoardContent &&
    !recording &&
    !transcribing &&
    !messages.some((m) => m.who === "user");

  const resumeSavedBoard = (id: string): void => {
    cutIn();
    setStartDismissed(true);
    setResumeMenuOpen(false);
    setHasBoardContent(true);
    send({ type: "resume_board", id });
  };

  const startWithPrompt = (prompt: string): void => {
    cutIn();
    setStartDismissed(true);
    setResumeMenuOpen(false);
    userSaid(prompt, "typed");
  };

  const toggleMute = (): void => {
    if (tts === "off") {
      setTtsPick("auto");
    } else {
      speakerRef.current?.stop();
      setTtsPick("off");
    }
  };
  const metricTurns = (metrics?.turns || []).filter((t) => t.turn > 0 || t.steps?.length > 0);
  const lastUserTurn = [...metricTurns].reverse().find((t) => t.turn > 0);
  const copyMetricsJson = (): void => {
    if (!metrics) return;
    navigator.clipboard?.writeText(JSON.stringify(metrics, null, 2)).then(() => {
      setMetricsCopied(true);
      setTimeout(() => setMetricsCopied(false), 1500);
    }).catch(() => {});
  };

  // Showing or hiding the drawings rail changes the board's width: refit the view.
  useEffect(() => {
    const t = setTimeout(() => {
      const anim = animRef.current;
      const layout = layoutRef.current;
      if (!anim) return;
      const ab = layout ? activeBoundsOf(layout) : null;
      if (ab) void anim.focusBounds(ab, { pad: 28, topPad: 76, bottomPad: 48, minZoom: MIN_READABLE_ZOOM, maxZoom: 1 });
      else if (anim.rendered.size) void anim.ensureVisible([...anim.rendered.values()]);
      reportViewportRef.current();
    }, 120);
    return () => clearTimeout(t);
  }, [drawingsOpen]);

  const toggleDrawingsRail = (): void => {
    drawingsToggledRef.current = true;
    setDrawingsOpen((o) => !o);
  };

  const submitNewDrawing = (e: FormEvent): void => {
    e.preventDefault();
    const t = newDrawingDraft.trim();
    if (!t) return;
    setStartDismissed(true);
    setResumeMenuOpen(false);
    setNewDrawingDraft("");
    setAddingDrawing(false);
    send({ type: "create_drawing", title: t });
  };

  const goBackDrawing = (): void => {
    if (!navHistory.length) return;
    const prev = navHistory[navHistory.length - 1];
    setNavHistory((h) => h.slice(0, -1));
    navigateToDrawing(prev, { recordBack: false });
  };

  const onCanvasScroll = useCallback((scrollX: number, scrollY: number, zoom: { value: number }) => {
    clearTimeout(vpTimerRef.current);
    vpTimerRef.current = setTimeout(() => reportViewportRef.current(), 200);
    const list = layoutRef.current?.drawings;
    if (!api || !list || list.length < 2) return;
    const s = api.getAppState();
    if (!s.width || !s.height || !zoom.value) return;
    const cx = s.width / (2 * zoom.value) - scrollX;
    const cy = s.height / (2 * zoom.value) - scrollY;
    const hit = list.find((d) => cx >= d.x - 40 && cx <= d.x + d.w + 40 && cy >= d.y - 80 && cy <= d.y + d.h + 40);
    if (hit && hit.id !== viewedDrawingRef.current) {
      setViewedDrawingId(hit.id);
    }
  }, [api]);

  return (
    <div className="app">
      <header>
        <button
          type="button"
          className={`drawingsbtn ${drawingsOpen ? "on" : ""}`}
          onClick={toggleDrawingsRail}
          aria-label={drawingsOpen ? "Hide structure sidebar" : "Show structure sidebar"}
          aria-expanded={drawingsOpen}
          title={drawingsOpen ? "Hide structure sidebar" : "Structure & drawings (Alt+1..9 to jump)"}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="2" y="2.5" width="12" height="11" rx="2" />
            <line x1="6.25" y1="2.5" x2="6.25" y2="13.5" />
            <line x1="8.75" y1="6" x2="11.75" y2="6" />
            <line x1="8.75" y1="9" x2="11.75" y2="9" />
          </svg>
          {drawings.length > 1 && <span className="drawingsbtn-count">{drawings.length}</span>}
        </button>
        <div className="title">{title}</div>
        <div className={`status ${status.cls}`}><span className="dot" />{status.text}</div>
        {annotating ? (
          annotateCount > 0 || annotatePrompt.trim() ? (
            <button
              type="button"
              className="annotatebtn send"
              onClick={() => { void submitAnnotate(); }}
              disabled={annotateSubmitting}
              title="Send annotated markup to the assistant (Cmd/Ctrl+Enter)"
            >
              ✓ Send markup
            </button>
          ) : (
            <button
              type="button"
              className="annotatebtn on"
              onClick={cancelAnnotate}
              title="Exit annotate mode (Esc)"
            >
              ✕ Exit annotate
            </button>
          )
        ) : (
          <button
            type="button"
            className="annotatebtn"
            onClick={enterAnnotateMode}
            disabled={!connected || finishing || cancelled || sessionEnded}
            title="Draw hand-drawn feedback on the board with an optional prompt (Alt+A)"
          >
            ✎ Annotate
          </button>
        )}
        <button
          className={`settingsbtn ${staleServer ? "warn" : ""}`}
          data-voice={tts}
          onClick={() => { setSettingsOpen(true); void loadVoiceStatus(); }}
          title={`Settings — Voice: ${NAMES[tts]} · Speed: ${speed === 0.5 ? "slow" : speed === 2 ? "fast" : "normal"}`}
        >
          ⚙ Settings{tts === "off" ? <span className="settingsbtn-badge" aria-label="Voice muted">🔇</span> : null}{staleServer ? " ⚠" : ""}
        </button>
        <button
          className="cancelbtn"
          onClick={cancel}
          disabled={!connected || finishing || cancelled}
          title={`Cancel without saving a plan and go back to your ${hostProduct} conversation`}
        >
          Cancel
        </button>
        <button
          className="finish"
          onClick={openFinishModal}
          disabled={!connected || finishing || cancelled}
          title={`Finish the session and tell ${host} what to do with this drawing`}
        >
          {finishing ? "Finishing…" : planSent ? "✓ Sent" : "✓ Done"}
        </button>
      </header>
      {settingsOpen && (
        <div
          className="modal-backdrop"
          onClick={(e) => { if (e.target === e.currentTarget) setSettingsOpen(false); }}
        >
          <div className="settings-modal" role="dialog" aria-modal="true" aria-label="Settings">
            <div className="modal-header">
              <span className="modal-title">Settings</span>
              <div className="modal-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={settingsTab === "general"}
                  className={`modal-tab ${settingsTab === "general" ? "active" : ""}`}
                  onClick={() => setSettingsTab("general")}
                >
                  Settings
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={settingsTab === "timing"}
                  className={`modal-tab ${settingsTab === "timing" ? "active" : ""}`}
                  onClick={() => setSettingsTab("timing")}
                >
                  Timing
                  {lastUserTurn?.totals?.totalMs ? (
                    <span className="modal-tab-pill">{(lastUserTurn.totals.totalMs / 1000).toFixed(1)}s</span>
                  ) : null}
                </button>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
                title="Close (Esc)"
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              {settingsTab === "general" ? (
                <>
                  {staleServer && (
                    <div className="vstale">
                      {host === "Antigravity" ? (
                        <>
                          This board is still run by an older copy of the whiteboard plugin, from before voice was added, so ElevenLabs
                          and keys aren't available here. Disable and re-enable the whiteboard plugin in Customizations (or reload Antigravity),
                          then ask {host} to open the board again and use the new tab.
                        </>
                      ) : (
                        <>
                          This board is still run by an older copy of the whiteboard plugin, from before voice was added, so ElevenLabs
                          and keys aren't available here. In Claude Code, run <b>/reload-plugins</b> (or <b>/mcp</b> and reconnect
                          whiteboard), then ask Claude to open the board again and use the new tab.
                        </>
                      )}
                    </div>
                  )}
                  <div className="settings-section">
                    <div className="settings-section-title">Drawing</div>
                    <div className="vrow">
                      <label>Animation speed</label>
                      <div className="speed-segment" role="group" aria-label="Animation speed">
                        {([
                          [0.5, "Slow"],
                          [1, "Normal"],
                          [2, "Fast"],
                        ] as const).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            className={speed === val ? "active" : ""}
                            aria-pressed={speed === val}
                            onClick={() => setSpeed(val)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="settings-section">
                    <div className="settings-section-title">Voice</div>
                    <div className="vrow">
                      <label>{host}'s voice</label>
                      <select value={ttsPick} onChange={(e) => setTtsPick(e.target.value)}>
                        <option value="auto">Best available ({NAMES[vstatus?.tts || "browser"]})</option>
                        <option value="elevenlabs" disabled={!keys.elevenlabs}>ElevenLabs{keys.elevenlabs ? "" : vstatus?.hosted ? " (unavailable)" : " (add a key below)"}</option>
                        <option value="openai" disabled={!keys.openai}>OpenAI{keys.openai ? "" : vstatus?.hosted ? " (unavailable)" : " (add a key below)"}</option>
                        <option value="browser">Browser voice (free)</option>
                        <option value="off">Off, captions only</option>
                      </select>
                      <button className="small" onClick={preview} disabled={tts === "off"}>Play</button>
                    </div>
                    {tts === "elevenlabs" && elevenVoices.length > 0 && (
                      <div className="vrow">
                        <label>Voice</label>
                        <select value={(vstatus?.hosted ? (elevenVoicePick || vstatus?.elevenVoice) : vstatus?.elevenVoice) || ""} onChange={(e) => { void pickElevenVoice(e.target.value); }}>
                          {!(elevenVoices.some((v) => v.id === (vstatus?.hosted ? (elevenVoicePick || vstatus?.elevenVoice) : vstatus?.elevenVoice))) && <option value={(vstatus?.hosted ? (elevenVoicePick || vstatus?.elevenVoice) : vstatus?.elevenVoice) || ""}>Default</option>}
                          {elevenVoices.map((v) => <option key={v.id} value={v.id}>{v.name}{v.desc ? ` · ${v.desc}` : ""}</option>)}
                        </select>
                      </div>
                    )}
                    {tts === "openai" && (
                      <div className="vrow">
                        <label>Voice</label>
                        <select value={voiceName.replace(/^openai:/, "") || "ash"} onChange={(e) => setVoiceName(`openai:${e.target.value}`)}>
                          {(vstatus?.voices?.openai || []).map((v) => <option key={v} value={v}>{v}</option>)}
                        </select>
                      </div>
                    )}
                    {tts === "browser" && bVoices.length > 0 && (
                      <div className="vrow">
                        <label>Voice</label>
                        <select value={voiceName.replace(/^browser:/, "")} onChange={(e) => setVoiceName(`browser:${e.target.value}`)}>
                          <option value="">Most natural one</option>
                          {bVoices.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
                        </select>
                      </div>
                    )}
                    <div className="vrow">
                      <label>Hearing you</label>
                      <select value={sttPick} onChange={(e) => setSttPick(e.target.value)}>
                        <option value="auto">Best available ({NAMES[vstatus?.stt || "browser"]})</option>
                        <option value="elevenlabs" disabled={!keys.elevenlabs}>ElevenLabs Scribe{keys.elevenlabs ? "" : vstatus?.hosted ? " (unavailable)" : " (add a key below)"}</option>
                        <option value="openai" disabled={!keys.openai}>OpenAI{keys.openai ? "" : vstatus?.hosted ? " (unavailable)" : " (add a key below)"}</option>
                        <option value="deepgram" disabled={!keys.deepgram}>Deepgram{keys.deepgram ? "" : vstatus?.hosted ? " (unavailable)" : " (add a key below)"}</option>
                        <option value="browser">Browser (free, less accurate)</option>
                      </select>
                    </div>
                    <label className="vcheck" title={cloudStt ? "" : "Needs a speech key"}>
                      <input type="checkbox" checked={handsFree && cloudStt} disabled={!cloudStt} onChange={(e) => setHandsFree(e.target.checked)} />
                      Hands-free: no Space needed, a pause ends your turn, and talking cuts {host} off. Best with headphones.
                    </label>
                  </div>
                  {vstatus?.hosted ? (
                    <div className="vnote">Hosted voice is included on Skiss — no API keys needed.</div>
                  ) : (
                    <div className="vkeys">
                      <div className="vhead">API keys</div>
                      {(["elevenlabs", "openai", "deepgram"] as const).map((p) => (
                        <div className="vrow" key={p}>
                          <label>{NAMES[p]}</label>
                          {keys[p] ? (
                            <>
                              <span className="vok">✓ saved{vstatus?.fromEnv?.[p] ? " (from environment)" : ""}</span>
                              {!vstatus?.fromEnv?.[p] && <button className="small link" onClick={() => { void saveKey(p, true); }}>Remove</button>}
                            </>
                          ) : (
                            <>
                              <input
                                type="password"
                                placeholder="Paste API key"
                                value={keyDraft[p] || ""}
                                onChange={(e) => setKeyDraft((d) => ({ ...d, [p]: e.target.value }))}
                                onKeyDown={(e) => { if (e.key === "Enter") void saveKey(p); }}
                              />
                              <button className="small" onClick={() => { void saveKey(p); }} disabled={!keyDraft[p]}>Save</button>
                            </>
                          )}
                          {keyMsg[p] && <div className="vmsg">{keyMsg[p]}</div>}
                        </div>
                      ))}
                      <div className="vnote">Keys stay on this Mac in {vstatus?.configFile || "~/.config/whiteboard/voice.json"}, never in your project. Only the local board server uses them.</div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="mhead">
                    <span className="mpath" title={metrics?.logFile || ""}>
                      {metrics?.logFile ? `Log: ${metrics.logFile}` : "Step-by-step timing breakdown"}
                    </span>
                    <div className="mhead-actions">
                      <button className="small" onClick={copyMetricsJson} disabled={!metrics}>{metricsCopied ? "Copied ✓" : "Copy JSON"}</button>
                    </div>
                  </div>
                  {metricTurns.length === 0 ? (
                    <div className="vnote">No steps recorded yet.</div>
                  ) : (
                    [...metricTurns].reverse().map((t) => {
                      const tot = t.totals || {};
                      const pills = [
                        tot.sttMs ? `STT ${fmtMs(tot.sttMs)}` : null,
                        tot.coalesceMs ? `Coalesce ${fmtMs(tot.coalesceMs)}` : null,
                        tot.llmMs ? `LLM ${fmtMs(tot.llmMs)}` : null,
                        tot.ttsWaitMs ? `TTS ${fmtMs(tot.ttsWaitMs)}` : null,
                        tot.drawMs ? `Draw ${fmtMs(tot.drawMs)}` : null,
                        tot.otherToolMs ? `Other ${fmtMs(tot.otherToolMs)}` : null,
                      ].filter((x): x is string => Boolean(x));
                      return (
                        <div className="mturn" key={t.turn}>
                          <div className="mturnhead">
                            <span className="mturnlabel">#{t.turn} {t.userText}</span>
                            <span className="mturntotal">
                              {t.firstActionMs !== null && t.firstActionMs !== undefined ? `TTFR ${fmtMs(t.firstActionMs)} · ` : ""}
                              {fmtMs(tot.totalMs)}
                            </span>
                          </div>
                          {pills.length > 0 && (
                            <div className="mpills">
                              {pills.map((p) => <span className="mpill" key={p}>{p}</span>)}
                            </div>
                          )}
                          <div className="msteps">
                            {(t.steps || []).map((s, idx) => {
                              const b = s.breakdown || {};
                              const sub = [
                                b.tailMs !== undefined ? `tail ${fmtMs(b.tailMs)}` : null,
                                b.sttMs !== undefined ? `stt ${fmtMs(b.sttMs)}` : null,
                                b.computeMs !== undefined ? `compute ${fmtMs(b.computeMs)}` : null,
                                b.queueWaitMs !== undefined ? `queue ${fmtMs(b.queueWaitMs)}` : null,
                                b.fontsMs !== undefined ? `fonts ${fmtMs(b.fontsMs)}` : null,
                                b.animateMs !== undefined ? `anim ${fmtMs(b.animateMs)}` : null,
                                b.waitPrevSpeechMs !== undefined ? `prevSpeech ${fmtMs(b.waitPrevSpeechMs)}` : null,
                                b.ttsStartMs !== undefined ? `ttsStart ${fmtMs(b.ttsStartMs)}` : null,
                                b.spokenMs !== undefined ? `spoken ${fmtMs(b.spokenMs)}` : null,
                              ].filter((x): x is string => Boolean(x)).join(" · ");
                              return (
                                <div className={`mstep ${s.kind}`} key={idx}>
                                  <span className="mtime">+{fmtMs(s.offsetMs)}</span>
                                  <span className="mdetail">
                                    <strong>{s.name}</strong>{s.detail ? ` (${s.detail})` : ""}
                                    {sub ? <span className="msub"> — {sub}</span> : null}
                                  </span>
                                  <span className="mdur">{fmtMs(s.ms)}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  )}
                </>
              )}
            </div>
            <div className="modal-footer">
              <span className="modal-summary">
                Voice: {NAMES[tts]} · Speed: {speed === 0.5 ? "Slow" : speed === 2 ? "Fast" : "Normal"}
              </span>
              <button type="button" className="modal-done" onClick={() => setSettingsOpen(false)}>Done</button>
            </div>
          </div>
        </div>
      )}
      {finishModalOpen && (
        <div
          className="modal-backdrop"
          onClick={(e) => { if (e.target === e.currentTarget) setFinishModalOpen(false); }}
        >
          <div className="finish-modal" role="dialog" aria-modal="true" aria-label="Finish whiteboard session">
            <div className="modal-header">
              <span className="modal-title">Finish session</span>
              <button
                type="button"
                className="modal-close"
                onClick={() => setFinishModalOpen(false)}
                aria-label="Close finish modal"
                title="Close (Esc)"
              >
                ×
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                confirmFinish();
              }}
            >
              <div className="modal-body">
                <label className="finish-label" htmlFor="finish-instruction">
                  What should {host} do with {drawings.length > 1 ? "these drawings" : "this drawing"}?
                </label>
                <textarea
                  id="finish-instruction"
                  ref={finishTextareaRef}
                  className="finish-textarea"
                  rows={4}
                  value={finishInstruction}
                  onChange={(e) => {
                    setFinishInstruction(e.target.value);
                    setFinishPreset(null);
                  }}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      e.preventDefault();
                      confirmFinish();
                    }
                  }}
                  placeholder={`e.g. Create a plan for ${title !== "Skiss" ? title : "this feature"} based on this drawing.`}
                />
                <div className="finish-presets" role="group" aria-label="Suggested actions">
                  {FINISH_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`finish-preset ${finishPreset === p.id ? "active" : ""}`}
                      onClick={() => pickFinishPreset(p.id)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="vnote">
                  Review or update the instruction before handing the board back to {hostProduct}.
                </div>
              </div>
              <div className="modal-footer">
                <span className="modal-summary">⌘↵ / Ctrl+Enter to send</span>
                <div className="finish-actions">
                  <button
                    type="button"
                    className="cancelbtn"
                    onClick={() => setFinishModalOpen(false)}
                  >
                    Keep drawing
                  </button>
                  <button
                    type="submit"
                    className="finish finish-confirm"
                    disabled={!finishInstruction.trim() || finishing}
                  >
                    Send to {host}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
      {needsTap && tts !== "off" && (
        <button className="tapbanner" onClick={() => { setNeedsTap(false); if (lastSayRef.current) { const h = speakerRef.current!.prepare(lastSayRef.current); speakerRef.current!.play(h, () => {}); } }}>
          🔊 Click to hear {host} (your browser blocks sound until you click the page)
        </button>
      )}
      {plan && (
        <div className="donewrap">
          <div className="done">
            <div className="donecheck">✓</div>
            <div className="donetitle">Handed off to {host}</div>
            <div className="donesub">Your board and instructions are waiting in your {hostProduct} conversation. You can close this tab.</div>
            <button className="doneback" onClick={() => setPlan(null)}>Back to the board</button>
          </div>
        </div>
      )}
      {cancelledOverlay && !plan && (
        <div className="donewrap">
          <div className="done">
            <div className="donecheck cancelicon">←</div>
            <div className="donetitle">Back to {hostProduct}</div>
            <div className="donesub">Whiteboard closed without saving a plan. You can continue your conversation there and close this tab.</div>
            <button className="doneback" onClick={() => setCancelledOverlay(false)}>Stay on the board</button>
          </div>
        </div>
      )}
      <main>
        <aside className={`drawings-rail ${drawingsOpen ? "" : "closed"}`} aria-label="Board structure">
          <div className="drawings-head">
            <span className="drawings-title">Structure {drawings.length > 0 ? <span className="drawings-count">{drawings.length}</span> : null}</span>
            <div className="drawings-head-actions">
              {drawings.length > 1 && (
                <button
                  type="button"
                  className="drawings-fitall"
                  onClick={() => navigateToDrawing("all")}
                  title="Zoom out to see all drawings side by side (Alt+0)"
                >
                  ⊞ All
                </button>
              )}
              <button
                type="button"
                className="drawings-close"
                onClick={toggleDrawingsRail}
                title="Hide structure sidebar"
                aria-label="Hide structure sidebar"
              >
                ×
              </button>
            </div>
          </div>
          {navHistory.length > 0 && (() => {
            const backId = navHistory[navHistory.length - 1];
            const backDrawing = drawings.find((d) => d.id === backId);
            return (
              <button type="button" className="drawing-back" onClick={goBackDrawing} title="Return to previous drawing">
                ← Back to {backDrawing?.title || backId}
              </button>
            );
          })()}
          <div className="drawings-list">
            {drawings.length === 0 ? (
              <div className="drawings-empty">Start drawing or add a side-by-side drawing below.</div>
            ) : (
              drawings.map((d, idx) => {
                const isViewed = viewedDrawingId ? d.id === viewedDrawingId : d.active;
                return (
                  <div key={d.id} className={`drawing-entry ${isViewed ? "viewed" : ""}`}>
                    <button
                      type="button"
                      className={`drawing-item ${isViewed ? "viewed" : ""} ${d.active ? "agent-active" : ""}`}
                      onClick={() => navigateToDrawing(d.id, { recordBack: true })}
                      title={`Jump to "${d.title}"${idx < 9 ? ` (Alt+${idx + 1})` : ""}`}
                    >
                      <span className="drawing-idx">{idx + 1}</span>
                      <span className="drawing-name">{d.title}</span>
                      {d.active && drawings.length > 1 && <span className="drawing-active-dot" title="Active drawing for assistant" />}
                      <span className="drawing-meta">{d.elementCount}</span>
                    </button>
                    {d.linkedTo && d.linkedTo.length > 0 && (
                      <div className="drawing-sublinks">
                        {d.linkedTo.map((tid) => {
                          const target = drawings.find((x) => x.id === tid);
                          return (
                            <button
                              key={tid}
                              type="button"
                              className="drawing-sublink"
                              onClick={() => navigateToDrawing(tid, { recordBack: true })}
                              title={`Follow link to "${target?.title || tid}"`}
                            >
                              ↗ {target?.title || tid}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
          <div className="drawings-footer">
            {addingDrawing ? (
              <form className="drawings-newform" onSubmit={submitNewDrawing}>
                <input
                  type="text"
                  value={newDrawingDraft}
                  onChange={(e) => setNewDrawingDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setAddingDrawing(false);
                      setNewDrawingDraft("");
                    }
                  }}
                  placeholder="Drawing title…"
                  autoFocus
                />
                <div className="drawings-newactions">
                  <button type="submit" className="small" disabled={!newDrawingDraft.trim()}>Add</button>
                  <button type="button" className="small link" onClick={() => { setAddingDrawing(false); setNewDrawingDraft(""); }}>Cancel</button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                className="drawings-addbtn"
                onClick={() => setAddingDrawing(true)}
                disabled={!connected || sessionEnded}
                title="Create a new independent side-by-side drawing"
              >
                + New drawing
              </button>
            )}
          </div>
        </aside>
        <div className={`board ${annotating ? "annotating" : ""}`} ref={boardRef}>
          <Excalidraw
            excalidrawAPI={(a) => { window.__wbApi = a; setApi(a); }}
            onChange={onBoardChange}
            onScrollChange={onCanvasScroll}
            onLinkOpen={(element, event) => {
              const link = (element.link || "").trim();
              const m = /^#drawing:([a-z0-9-]+)$/i.exec(link);
              if (m) {
                event.preventDefault();
                navigateToDrawing(m[1], { recordBack: true });
              }
            }}
            initialData={{ appState: { viewBackgroundColor: "#ffffff", currentItemFontFamily: 5 } }}
            UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false } }}
          />
          {annotating && (
            <div className="annotate-bar" role="region" aria-label="Annotate mode toolbar">
              <div className="annotate-bar-top">
                <span className="annotate-badge">
                  ✎ Annotate
                  {annotateCount > 0 && <span className="annotate-count">{annotateCount} {annotateCount === 1 ? "mark" : "marks"}</span>}
                </span>
                <div className="annotate-tools" role="group" aria-label="Annotation tools">
                  {([
                    ["freedraw", "Pen"],
                    ["arrow", "Arrow"],
                    ["text", "Text"],
                    ["eraser", "Eraser"],
                  ] as const).map(([toolId, label]) => (
                    <button
                      key={toolId}
                      type="button"
                      className={`annotate-tool ${annotateTool === toolId ? "active" : ""}`}
                      aria-pressed={annotateTool === toolId}
                      onClick={() => applyAnnotateTool(toolId)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="annotate-colors" role="group" aria-label="Annotation colors">
                  {ANNOTATE_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      className={`annotate-color ${annotateColor.toLowerCase() === c.hex.toLowerCase() ? "active" : ""}`}
                      style={{ backgroundColor: c.hex }}
                      aria-label={c.name}
                      aria-pressed={annotateColor.toLowerCase() === c.hex.toLowerCase()}
                      title={c.name}
                      onClick={() => applyAnnotateColor(c.hex)}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className="annotate-clear"
                  onClick={clearActiveAnnotations}
                  disabled={annotateCount === 0}
                  title="Clear current markup strokes"
                >
                  Clear
                </button>
              </div>
              <form
                className="annotate-bar-bottom"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitAnnotate();
                }}
              >
                <input
                  ref={annotateInputRef}
                  type="text"
                  className="annotate-prompt"
                  value={transcribing ? (annotatePrompt || "Transcribing…") : annotatePrompt}
                  onChange={(e) => setAnnotatePrompt(e.target.value)}
                  placeholder="Optional note (e.g. 'make this async') — or just draw and hit Send"
                  readOnly={recording || transcribing}
                />
                <button
                  type="button"
                  className={`annotate-mic ${recording ? "on" : ""}`}
                  onPointerDown={onMicDown}
                  onPointerUp={onMicUp}
                  onPointerLeave={onMicUp}
                  title="Hold to dictate note, or click to start and click again to finish"
                  aria-label={recording ? "Stop dictation" : "Dictate note"}
                >
                  {recording ? "■" : "🎤"}
                </button>
                <button
                  type="button"
                  className="annotate-cancel"
                  onClick={cancelAnnotate}
                  title="Discard markup and exit (Esc)"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="annotate-send"
                  disabled={annotateSubmitting || (annotateCount === 0 && !annotatePrompt.trim())}
                >
                  {annotateSubmitting ? "Sending…" : "Done & send"}
                </button>
              </form>
            </div>
          )}
          {!annotating && hasSubmittedAnnotations && listening && (
            <button
              type="button"
              className="clear-markup-pill"
              onClick={clearSubmittedAnnotations}
              title="Remove sent annotation markup from the canvas"
            >
              Clear markup ×
            </button>
          )}
          {showStartStrip && (
            <div className="startstrip" role="region" aria-label="Quick start options">
              <div className="startstrip-head">
                <span>Quick start — or hold Space, type, or draw</span>
                <button
                  type="button"
                  className="startstrip-close"
                  onClick={() => { setStartDismissed(true); setResumeMenuOpen(false); }}
                  aria-label="Dismiss quick start"
                  title="Dismiss"
                >
                  ×
                </button>
              </div>
              <div className="startstrip-chips">
                {recentBoards.length > 0 && (
                  <div className="startstrip-resume-group">
                    <button
                      type="button"
                      className="startchip primary"
                      onClick={() => resumeSavedBoard(recentBoards[0].id)}
                      title={`Resume "${recentBoards[0].title}" (${fmtAgo(recentBoards[0].updatedAt)})`}
                    >
                      <span className="startchip-label">↩ Resume &ldquo;{recentBoards[0].title}&rdquo;</span>
                    </button>
                    {recentBoards.length > 1 && (
                      <button
                        type="button"
                        className="startchip primary startchip-more"
                        onClick={() => setResumeMenuOpen((o) => !o)}
                        aria-label="More recent boards"
                        aria-expanded={resumeMenuOpen}
                        title="Choose another recent board"
                      >
                        ▾
                      </button>
                    )}
                    {resumeMenuOpen && (
                      <div className="startstrip-menu" role="menu">
                        {recentBoards.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            className="startstrip-menuitem"
                            role="menuitem"
                            onClick={() => resumeSavedBoard(b.id)}
                          >
                            <span className="startstrip-menutitle">{b.title}</span>
                            <span className="startstrip-menutime">{fmtAgo(b.updatedAt)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  className="startchip"
                  onClick={() => startWithPrompt("Map out this codebase on the board first — take a quick look at the project and sketch the current architecture.")}
                >
                  🗺 Map this repo
                </button>
                {TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    className="startchip"
                    onClick={() => startWithPrompt(tpl.prompt)}
                  >
                    {tpl.icon} {tpl.label}
                  </button>
                ))}
                <button
                  type="button"
                  className={`startchip ${tts === "off" ? "active" : ""}`}
                  onClick={toggleMute}
                  aria-pressed={tts === "off"}
                  title={tts === "off" ? "Unmute assistant voice" : "Mute assistant voice (captions only)"}
                >
                  {tts === "off" ? "🔇 Voice off" : "🔊 Mute voice"}
                </button>
              </div>
            </div>
          )}
          {pen && <div className="pen" style={{ left: pen.x, top: pen.y }}>✏️</div>}
        </div>
        <aside className="chat">
          <div className="messages">
            {messages.length === 0 && <div className="empty">{host} will say hello here. You can type at any time.</div>}
            {messages.map((m, idx) => {
              const prev = idx > 0 ? messages[idx - 1] : null;
              const showDrawingChip =
                drawings.length >= 2 &&
                m.drawingId &&
                m.drawingId !== prev?.drawingId &&
                drawings.some((d) => d.id === m.drawingId);
              const chipTitle = drawings.find((d) => d.id === m.drawingId)?.title || m.drawingTitle || m.drawingId;
              const shownText = m.text.slice(0, m.shown);
              const continued = Boolean(prev && prev.who === m.who && !showDrawingChip && !m.isAnnotation);
              return (
                <div
                  key={m.key}
                  className={`msg ${m.who} ${continued ? "continued" : ""}`}
                >
                  {(!continued || showDrawingChip || m.isAnnotation) && (
                    <div className="who">
                      <span>{m.who === "user" ? "You" : host}</span>
                      {m.isAnnotation && <span className="chat-annotate-pill">✎ Annotated</span>}
                      {showDrawingChip && (
                        <button
                          type="button"
                          className="chat-drawing-pill"
                          onClick={() => navigateToDrawing(m.drawingId!, { recordBack: true })}
                          title={`Jump to "${chipTitle}"`}
                        >
                          ◫ {chipTitle} ↗
                        </button>
                      )}
                    </div>
                  )}
                  <div className="text">
                    {renderMessageText(shownText, drawings, (id) => navigateToDrawing(id, { recordBack: true }))}
                    {m.shown < m.text.length && <span className="caret">▍</span>}
                  </div>
                </div>
              );
            })}
            {connected && !listening && !speaking && !drawing && !planSent && !cancelled && !transcribing && messages.length > 0 && (
              <div className="msg claude thinking"><div className="text"><span>●</span><span>●</span><span>●</span></div></div>
            )}
            <div ref={chatEndRef} />
          </div>
          {!annotating && (
            <form onSubmit={submit} className={recording ? "recording" : ""}>
              <div className="composer-box">
                <div className="inputrow">
                  <button
                    type="button"
                    className={`mic ${recording ? "on" : ""} ${listening && !recording && !speaking ? "invite" : ""}`}
                    onPointerDown={onMicDown}
                    onPointerUp={onMicUp}
                    onPointerLeave={onMicUp}
                    title="Hold to talk, or click to start and click again to send"
                    aria-label={recording ? "Stop and send" : "Talk"}
                    style={handsFree && cloudStt && !recording ? { boxShadow: `0 0 0 ${Math.min(8, Math.round(level * 160))}px #d0ebff` } : undefined}
                  >
                    {recording ? (
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
                        <rect x="2" y="2" width="10" height="10" rx="2.5" />
                      </svg>
                    ) : (
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="5.5" y="1.75" width="5" height="8" rx="2.5" />
                        <path d="M3.25 7.75a4.75 4.75 0 0 0 9.5 0" />
                        <line x1="8" y1="12.5" x2="8" y2="14.5" />
                        <line x1="5.75" y1="14.5" x2="10.25" y2="14.5" />
                      </svg>
                    )}
                  </button>
                  {connected && !listening && !planSent && !cancelled && !recording && (
                    <button
                      type="button"
                      className="stopbtn"
                      onClick={cutIn}
                      title="Stop and listen to me (Esc)"
                      aria-label="Stop assistant"
                    >
                      <svg width="13" height="13" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
                        <rect x="2.25" y="2.25" width="9.5" height="9.5" rx="2" />
                      </svg>
                    </button>
                  )}
                  <textarea
                    value={transcribing ? (draft || "Transcribing…") : draft}
                    onChange={onDraftChange}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        if (recRef.current) { e.preventDefault(); stopTalk("send"); } else submit(e);
                      }
                    }}
                    placeholder={recording ? (recRef.current?.auto ? "Listening… pause to send" : "Listening… release to send") : listening ? "Your turn: hold Space to talk, or type and press Enter" : "Hold Space to talk, or type to cut in…"}
                    rows={2}
                    readOnly={recording || transcribing}
                    className={recording || transcribing ? "live" : ""}
                  />
                  <button
                    type="submit"
                    className="sendbtn"
                    aria-label="Send message"
                    title="Send (Enter)"
                    disabled={!draft.trim() || recording || transcribing}
                  >
                    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <line x1="8" y1="13" x2="8" y2="3" />
                      <polyline points="3.5 7.5 8 3 12.5 7.5" />
                    </svg>
                  </button>
                </div>
              </div>
              <div className="hint">
                {micError || (recording
                  ? (recRef.current?.auto ? "Pause to send · Esc to cancel" : "Release Space (or click stop) to send · Esc to cancel")
                  : talkHint)}
              </div>
            </form>
          )}
        </aside>
      </main>
    </div>
  );
}
