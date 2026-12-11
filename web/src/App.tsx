import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { CaptureUpdateAction, Excalidraw, MainMenu, serializeAsJSON } from "@excalidraw/excalidraw";
import type { AppState, BinaryFileData, DataURL, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, FileId } from "@excalidraw/excalidraw/element/types";
import "@excalidraw/excalidraw/index.css";
import type {
  BoardLayout,
  ClientTiming,
  ClientToServerMessage,
  LayoutDrawing,
  MetricsSnapshot,
  MovedItem,
  RecentBoard,
  Rect,
  ServerToClientMessage,
  ViewportInfo,
} from "../../src/shared/types.js";
import { Animator, MIN_READABLE_ZOOM, type PenPosition } from "./animator.js";
import {
  PROVIDER_NAMES,
  activeBoundsOf,
  allSceneBounds,
  exportScenePng,
  fontsForLayout,
  layoutHasContent,
  type ChatMessage,
  type PlanState,
} from "./canvasUtils.js";
import { AnnotateBar } from "./components/AnnotateBar.js";
import { ChatPanel } from "./components/ChatPanel.js";
import { DrawingsRail } from "./components/DrawingsRail.js";
import { FinishModal, SessionOverlays } from "./components/FinishModal.js";
import { HeaderBar } from "./components/HeaderBar.js";
import { SettingsModal } from "./components/SettingsModal.js";
import { StartStrip } from "./components/StartStrip.js";
import { describeUserBoard } from "./describe.js";
import { buildDefaultFinishPrompt, type FinishPresetId } from "./finish.js";
import { useAnnotateMode } from "./hooks/useAnnotateMode.js";
import { useTheme } from "./hooks/useTheme.js";
import { useVoiceInput } from "./hooks/useVoiceInput.js";
import { buildSkeleton, isClaude, toElements } from "./scene.js";
import { getSession } from "./session.js";
import type { PreparedSpeech } from "./voice.js";

export default function App() {
  const session = getSession();
  const theme = useTheme();
  const themeSyncRef = useRef(theme.syncFromExcalidraw);
  themeSyncRef.current = theme.syncFromExcalidraw;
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"general" | "timing">("general");
  const [metrics, setMetrics] = useState<MetricsSnapshot | null>(null);
  const [metricsCopied, setMetricsCopied] = useState(false);
  const [speed, setSpeed] = useState(() => Number(localStorage.getItem("wb-speed") || 1));
  const [draft, setDraft] = useState("");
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
  const [viewedDrawingId, setViewedDrawingId] = useState<string | null>(null);
  const [drawingsOpen, setDrawingsOpen] = useState<boolean>(false);
  const [navHistory, setNavHistory] = useState<string[]>([]);
  const [addingDrawing, setAddingDrawing] = useState(false);
  const [newDrawingDraft, setNewDrawingDraft] = useState("");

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
  const finishTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const speechEndRef = useRef<Promise<{ interrupted: boolean }>>(Promise.resolve({ interrupted: false }));
  const speakingRef = useRef(false);
  const pendingSaysRef = useRef(0);
  const genRef = useRef(0);
  const cutActiveRef = useRef(false);
  const listeningRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const reportTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const msgKey = useRef(0);

  const send = (msg: ClientToServerMessage): void => {
    const ws = wsRef.current;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
  };

  const dismissStart = (): void => {
    setStartDismissed(true);
    setResumeMenuOpen(false);
  };

  const cutInRef = useRef<() => void>(() => {});
  const userSaidRef = useRef<(text: string, source?: "voice" | "typed", timing?: ClientTiming | null) => void>(() => {});
  const recBridgeRef = useRef<{ hasActive: () => boolean; cancel: () => void }>({
    hasActive: () => false,
    cancel: () => {},
  });

  const annotate = useAnnotateMode({
    api,
    layoutRef,
    blocked: !connected || finishing || finishModalOpen || cancelled || sessionEnded,
    hasActiveRec: () => recBridgeRef.current.hasActive(),
    cancelActiveRec: () => recBridgeRef.current.cancel(),
    cutIn: () => cutInRef.current(),
    dismissStart,
    userSaid: (t, s) => userSaidRef.current(t, s),
    send,
  });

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

  const voice = useVoiceInput({
    title,
    settingsOpen,
    handsFreeBlocked: cancelled || planSent || annotate.annotating || finishModalOpen,
    speakingRef,
    annotatingRef: annotate.annotatingRef,
    annotatePromptRef: annotate.annotatePromptRef,
    annotatePromptBaseRef: annotate.annotatePromptBaseRef,
    setAnnotatePrompt: annotate.setAnnotatePrompt,
    setDraft,
    dismissStart,
    cutIn: () => cutInRef.current(),
    userSaid: (t, s, timing) => userSaidRef.current(t, s, timing),
    boardHints,
  });

  recBridgeRef.current = {
    hasActive: () => Boolean(voice.recRef.current),
    cancel: () => voice.stopTalk("cancel"),
  };

  const userBlocking = (): boolean =>
    cutActiveRef.current || Boolean(voice.recRef.current) || voice.transcribingRef.current;

  const userSaid = (text: string, source?: "voice" | "typed", timing: ClientTiming | null = null): void => {
    annotate.clearSubmittedAnnotations();
    dismissStart();
    send({ type: "user_message", text, ...(source ? { source } : {}), ...(timing ? { timing } : {}) });
    setDraft("");
  };
  userSaidRef.current = userSaid;

  // The user started talking, typing, or clicked Stop: stop the voice and
  // animation, drop queued sentences, and tell the server to listen.
  const cutIn = (): void => {
    if (listeningRef.current && !speakingRef.current && pendingSaysRef.current === 0 && !animRef.current?.busy) return;
    genRef.current++;
    cutActiveRef.current = true;
    setInterrupted(true);
    voice.speakerRef.current!.stop();
    animRef.current?.abort();
    send({ type: "interrupt" });
  };
  cutInRef.current = cutIn;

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

  const getViewport = useCallback((): ViewportInfo | null => {
    const s = api?.getAppState();
    const width = Math.round(boardRef.current?.clientWidth || s?.width || 0);
    const height = Math.round(boardRef.current?.clientHeight || s?.height || 0);
    if (!width || !height) return null;
    return {
      width,
      height,
      zoom: Math.round((s?.zoom?.value || 1) * 100) / 100,
      scrollX: Math.round(s?.scrollX || 0),
      scrollY: Math.round(s?.scrollY || 0),
    };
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
    return () => { clearTimeout(timer); ro.disconnect(); };
  }, []);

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
    return toElements(buildSkeleton(layout, pinsRef.current), animRef.current?.rendered);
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
    if (list.length >= 2 && !drawingsToggledRef.current) setDrawingsOpen(true);
  };

  const navigateToDrawing = useCallback((id: string | "all", opts?: { recordBack?: boolean; notifyServer?: boolean }) => {
    const anim = animRef.current;
    const layout = layoutRef.current;
    if (!anim) return;
    if (id === "all") {
      const bounds = allSceneBounds(layout, api);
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
    const { started, ended } = voice.speakerRef.current!.play(h, (frac) => {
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

  const enqueue = (job: () => Promise<void>): Promise<unknown> => {
    queueRef.current = queueRef.current.then(job).catch((err) => console.error(err));
    return queueRef.current;
  };

  const { clearSubmittedAnnotations } = annotate;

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
        const snapshotHasContent = layoutHasContent(msg.layout, msg.userElements);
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
          if (!anim || !api) return;
          const hasUser = api.getSceneElements().some((e) => !isClaude(e));
          if (!hasUser && msg.userElements?.length) {
            const activeUser = (msg.userElements as ExcalidrawElement[]).filter((e) => !e.isDeleted);
            api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted().filter(isClaude), ...activeUser] });
          }
          if (!msg.userElements?.length && !snapshotHasContent) {
            api.updateScene({ elements: api.getSceneElements().filter(isClaude) });
          }
          await fontsForLayout(msg.layout);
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
        });
        break;
      }
      case "step": {
        syncLayoutDrawings(msg.layout);
        if (layoutHasContent(msg.layout)) setHasBoardContent(true);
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
            await fontsForLayout(msg.layout);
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
        const h = gen === genRef.current ? voice.speakerRef.current!.prepare(text) : null;
        voice.lastSayRef.current = text;
        const enqAt = performance.now();
        void enqueue(async () => {
          await speechEndRef.current;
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
            timing: { waitPrevSpeechMs, ttsStartMs, ttsProvider: voice.speakerRef.current!.settings.tts },
          });
        });
        break;
      }
      case "metrics":
        setMetrics(msg.metrics);
        break;
      case "reload":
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
        setTimeout(() => { try { window.close(); } catch { /* ignore blocked close */ } }, 1200);
        break;
      case "cancelled":
        setFinishing(false);
        setFinishModalOpen(false);
        setCancelled(true);
        setCancelledOverlay(true);
        setTimeout(() => { try { window.close(); } catch { /* ignore blocked close */ } }, 1200);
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
              const bounds = allSceneBounds(layoutRef.current, api);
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
            if (annotate.submittedAnnotationIdsRef.current.has(e.id)) return false;
            if (annotate.annotatingRef.current && !isClaude(e) && !annotate.annotateBaselineIdsRef.current.has(e.id)) return false;
            return true;
          });
          const scene = JSON.parse(serializeAsJSON(elements, api.getAppState(), api.getFiles(), "local")) as unknown;
          const png = await exportScenePng(api, elements);
          send({ type: "ack", seq: msg.seq, scene, png });
        });
        break;
    }
  }, [api, clearSubmittedAnnotations, getViewport]);

  const { loadVoiceStatus } = voice;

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
  const onBoardChange = useCallback((elements: readonly ExcalidrawElement[], appState: AppState) => {
    themeSyncRef.current(appState.theme);
    if (annotate.annotatingRef.current) {
      clearTimeout(reportTimer.current);
      annotate.setAnnotateCount(annotate.countActiveAnnotations(elements));
      return;
    }
    clearTimeout(reportTimer.current);
    reportTimer.current = setTimeout(() => {
      if (annotate.annotatingRef.current) return;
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
        (e) => !isClaude(e) && !e.isDeleted && !annotate.submittedAnnotationIdsRef.current.has(e.id),
      );
      if (user.length > 0) setHasBoardContent(true);
      send({
        type: "user_board",
        elements: user,
        summary: describeUserBoard(elements, annotate.submittedAnnotationIdsRef.current),
        moved,
      });
    }, 700);
  }, []);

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
        if (voice.recRef.current) { voice.stopTalk("cancel"); return; }
        if (annotate.annotatingRef.current) {
          if (!api?.getAppState()?.editingTextElement) {
            e.preventDefault();
            annotate.cancelAnnotate();
          }
          return;
        }
        if (!listeningRef.current) { cutIn(); return; }
      }
      if (annotate.annotatingRef.current && (e.metaKey || e.ctrlKey) && e.key === "Enter") {
        if (annotate.annotateCountRef.current > 0 || annotate.annotatePromptRef.current.trim()) {
          e.preventDefault();
          void annotate.submitAnnotate();
          return;
        }
      }
      if (e.altKey && !e.metaKey && !e.ctrlKey && !modalOpen && !typing(e.target)) {
        if (e.key.toLowerCase() === "a") {
          e.preventDefault();
          if (!annotate.annotatingRef.current) annotate.enterAnnotateMode();
          else if (annotate.annotateCountRef.current === 0 && !annotate.annotatePromptRef.current.trim()) annotate.cancelAnnotate();
          return;
        }
        if (e.key === "0") { e.preventDefault(); navigateRef.current("all"); return; }
        if (/^[1-9]$/.test(e.key)) {
          const d = layoutRef.current?.drawings?.[Number(e.key) - 1];
          if (d) { e.preventDefault(); navigateRef.current(d.id, { recordBack: true }); return; }
        }
      }
      if (modalOpen || e.code !== "Space" || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) void voice.startTalk();
    };
    const up = (e: KeyboardEvent): void => {
      const modalOpen = settingsOpen || finishModalOpen;
      if (modalOpen || e.code !== "Space" || (!voice.recRef.current && (e.metaKey || e.ctrlKey || e.altKey)) || typing(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      voice.stopTalk("send");
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    return () => { window.removeEventListener("keydown", down, true); window.removeEventListener("keyup", up, true); };
  });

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

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const t = draft.trim();
    if (!t) return;
    userSaid(t);
  };

  const onDraftChange = (e: ChangeEvent<HTMLTextAreaElement>): void => {
    setDraft(e.target.value);
    dismissStart();
    cutIn();
  };

  const openFinishModal = (): void => {
    if (!connected || finishing || cancelled) return;
    if (voice.recRef.current) voice.stopTalk("cancel");
    setFinishPreset("plan");
    setFinishInstruction(buildDefaultFinishPrompt({ title, drawings, layout: layoutRef.current }, "plan"));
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

  const cancelSession = (): void => {
    if (finishing || cancelled) return;
    setFinishModalOpen(false);
    if (voice.recRef.current) voice.stopTalk("cancel");
    genRef.current++;
    cutActiveRef.current = true;
    voice.speakerRef.current!.stop();
    animRef.current?.abort();
    setCancelled(true);
    setCancelledOverlay(true);
    send({ type: "cancel" });
  };

  const status = sessionEnded
    ? { text: "Session ended — run /skiss to start a new one", cls: "off" }
    : !connected
      ? { text: `Reconnecting to ${host}…`, cls: "off" }
    : finishing
      ? { text: `${host} is wrapping up…`, cls: "busy" }
    : planSent && !listening
      ? { text: `Sent to ${host}`, cls: "you" }
    : cancelled && !listening
      ? { text: `Cancelled — back in ${hostProduct}`, cls: "" }
    : voice.recording
      ? { text: "Listening to you…", cls: "rec" }
    : voice.transcribing
      ? { text: "Got it…", cls: "busy" }
    : annotate.annotating
      ? { text: "Annotating board…", cls: "annotate" }
    : interrupted
      ? { text: `Stopping ${host}…`, cls: "rec" }
    : drawing
      ? { text: speaking ? `${host} is drawing and talking…` : `${host} is drawing…`, cls: "busy" }
    : speaking
      ? { text: `${host} is talking…`, cls: "busy" }
    : listening
      ? { text: voice.handsFree && voice.cloudStt ? "Your turn, just talk" : "Your turn", cls: "you" }
      : { text: `${host} is thinking…`, cls: "think" };

  const talkHint = voice.handsFree && voice.cloudStt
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
    !voice.recording &&
    !voice.transcribing &&
    !messages.some((m) => m.who === "user");

  const resumeSavedBoard = (id: string): void => {
    cutIn();
    dismissStart();
    setHasBoardContent(true);
    send({ type: "resume_board", id });
  };

  const startWithPrompt = (prompt: string): void => {
    cutIn();
    dismissStart();
    userSaid(prompt, "typed");
  };

  const copyMetricsJson = (): void => {
    if (!metrics) return;
    navigator.clipboard?.writeText(JSON.stringify(metrics, null, 2)).then(() => {
      setMetricsCopied(true);
      setTimeout(() => setMetricsCopied(false), 1500);
    }).catch(() => {});
  };

  const toggleDrawingsRail = (): void => {
    drawingsToggledRef.current = true;
    setDrawingsOpen((o) => !o);
  };

  const submitNewDrawing = (e: FormEvent): void => {
    e.preventDefault();
    const t = newDrawingDraft.trim();
    if (!t) return;
    dismissStart();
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
    if (hit && hit.id !== viewedDrawingRef.current) setViewedDrawingId(hit.id);
  }, [api]);

  return (
    <div className="app">
      <HeaderBar
        title={title}
        host={host}
        hostProduct={hostProduct}
        status={status}
        drawingsOpen={drawingsOpen}
        drawingCount={drawings.length}
        annotating={annotate.annotating}
        annotateCount={annotate.annotateCount}
        annotatePrompt={annotate.annotatePrompt}
        annotateSubmitting={annotate.annotateSubmitting}
        tts={voice.tts}
        speed={speed}
        staleServer={voice.staleServer}
        connected={connected}
        finishing={finishing}
        cancelled={cancelled}
        sessionEnded={sessionEnded}
        planSent={planSent}
        onToggleDrawings={toggleDrawingsRail}
        onEnterAnnotate={annotate.enterAnnotateMode}
        onCancelAnnotate={annotate.cancelAnnotate}
        onSubmitAnnotate={() => { void annotate.submitAnnotate(); }}
        onOpenSettings={() => { setSettingsOpen(true); void voice.loadVoiceStatus(); }}
        resolvedTheme={theme.resolved}
        onToggleTheme={theme.toggle}
        onCancel={cancelSession}
        onOpenFinish={openFinishModal}
      />
      <SettingsModal
        open={settingsOpen}
        tab={settingsTab}
        setTab={setSettingsTab}
        onClose={() => setSettingsOpen(false)}
        themePreference={theme.preference}
        onSetThemePreference={theme.setPreference}
        host={host}
        staleServer={voice.staleServer}
        speed={speed}
        setSpeed={setSpeed}
        tts={voice.tts}
        ttsPick={voice.ttsPick}
        setTtsPick={voice.setTtsPick}
        stt={voice.stt}
        sttPick={voice.sttPick}
        setSttPick={voice.setSttPick}
        cloudStt={voice.cloudStt}
        voiceName={voice.voiceName}
        setVoiceName={voice.setVoiceName}
        elevenVoicePick={voice.elevenVoicePick}
        elevenVoices={voice.elevenVoices}
        onPickElevenVoice={(id) => { void voice.pickElevenVoice(id); }}
        handsFree={voice.handsFree}
        setHandsFree={voice.setHandsFree}
        vstatus={voice.vstatus}
        keys={voice.keys}
        keyDraft={voice.keyDraft}
        setKeyDraft={voice.setKeyDraft}
        keyMsg={voice.keyMsg}
        onSaveKey={(p, rem) => { void voice.saveKey(p, rem); }}
        onPreview={voice.previewVoice}
        metrics={metrics}
        metricsCopied={metricsCopied}
        onCopyMetrics={copyMetricsJson}
      />
      <FinishModal
        open={finishModalOpen}
        host={host}
        hostProduct={hostProduct}
        title={title}
        drawingCount={drawings.length}
        finishing={finishing}
        instruction={finishInstruction}
        setInstruction={setFinishInstruction}
        preset={finishPreset}
        onClearPreset={() => setFinishPreset(null)}
        onPickPreset={pickFinishPreset}
        onClose={() => setFinishModalOpen(false)}
        onConfirm={confirmFinish}
        textareaRef={finishTextareaRef}
      />
      {voice.needsTap && voice.tts !== "off" && (
        <button className="tapbanner" onClick={voice.replayLastSay}>
          🔊 Click to hear {host} (your browser blocks sound until you click the page)
        </button>
      )}
      <SessionOverlays
        plan={plan}
        cancelledOverlay={cancelledOverlay}
        host={host}
        hostProduct={hostProduct}
        onClearPlan={() => setPlan(null)}
        onDismissCancelled={() => setCancelledOverlay(false)}
      />
      <main>
        <DrawingsRail
          open={drawingsOpen}
          drawings={drawings}
          viewedDrawingId={viewedDrawingId}
          navHistory={navHistory}
          addingDrawing={addingDrawing}
          setAddingDrawing={setAddingDrawing}
          newDrawingDraft={newDrawingDraft}
          setNewDrawingDraft={setNewDrawingDraft}
          connected={connected}
          sessionEnded={sessionEnded}
          onToggle={toggleDrawingsRail}
          onNavigate={navigateToDrawing}
          onGoBack={goBackDrawing}
          onSubmitNew={submitNewDrawing}
        />
        <div className={`board ${annotate.annotating ? "annotating" : ""}`} ref={boardRef}>
          <Excalidraw
            excalidrawAPI={(a) => { window.__wbApi = a; setApi(a); }}
            theme={theme.resolved}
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
            aiEnabled={false}
            UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: true } }}
          >
            <MainMenu>
              <MainMenu.DefaultItems.Export />
              <MainMenu.DefaultItems.SaveAsImage />
              <MainMenu.DefaultItems.SearchMenu />
              <MainMenu.DefaultItems.Help />
              <MainMenu.DefaultItems.ClearCanvas />
              <MainMenu.Separator />
              <MainMenu.DefaultItems.ToggleTheme />
              <MainMenu.DefaultItems.ChangeCanvasBackground />
              <MainMenu.Separator />
              <MainMenu.ItemLink href="/THIRD_PARTY_LICENSES.txt" target="_blank" rel="noreferrer">
                Open source licenses
              </MainMenu.ItemLink>
            </MainMenu>
          </Excalidraw>
          <AnnotateBar
            annotating={annotate.annotating}
            hasSubmittedAnnotations={annotate.hasSubmittedAnnotations}
            listening={listening}
            annotateCount={annotate.annotateCount}
            annotateTool={annotate.annotateTool}
            annotateColor={annotate.annotateColor}
            annotatePrompt={annotate.annotatePrompt}
            setAnnotatePrompt={annotate.setAnnotatePrompt}
            annotateSubmitting={annotate.annotateSubmitting}
            recording={voice.recording}
            transcribing={voice.transcribing}
            inputRef={annotate.annotateInputRef}
            onApplyTool={annotate.applyAnnotateTool}
            onApplyColor={annotate.applyAnnotateColor}
            onClearActive={annotate.clearActiveAnnotations}
            onCancel={annotate.cancelAnnotate}
            onSubmit={() => { void annotate.submitAnnotate(); }}
            onClearSubmitted={annotate.clearSubmittedAnnotations}
            onMicDown={voice.onMicDown}
            onMicUp={voice.onMicUp}
          />
          <StartStrip
            visible={showStartStrip}
            recentBoards={recentBoards}
            resumeMenuOpen={resumeMenuOpen}
            setResumeMenuOpen={setResumeMenuOpen}
            tts={voice.tts}
            onDismiss={dismissStart}
            onResumeBoard={resumeSavedBoard}
            onStartPrompt={startWithPrompt}
            onToggleMute={voice.toggleMute}
          />
          {pen && <div className="pen" style={{ left: pen.x, top: pen.y }}>✏️</div>}
        </div>
        <ChatPanel
          host={host}
          messages={messages}
          drawings={drawings}
          connected={connected}
          listening={listening}
          speaking={speaking}
          drawing={drawing}
          planSent={planSent}
          cancelled={cancelled}
          transcribing={voice.transcribing}
          annotating={annotate.annotating}
          recording={voice.recording}
          isRecordingAuto={Boolean(voice.recRef.current?.auto)}
          hasActiveRec={Boolean(voice.recRef.current)}
          handsFree={voice.handsFree}
          cloudStt={voice.cloudStt}
          level={voice.level}
          draft={draft}
          micError={voice.micError}
          talkHint={talkHint}
          chatEndRef={chatEndRef}
          onNavigateDrawing={(id) => navigateToDrawing(id, { recordBack: true })}
          onSubmit={submit}
          onDraftChange={onDraftChange}
          onStopTalk={() => voice.stopTalk("send")}
          onCutIn={cutIn}
          onMicDown={voice.onMicDown}
          onMicUp={voice.onMicUp}
        />
      </main>
    </div>
  );
}
