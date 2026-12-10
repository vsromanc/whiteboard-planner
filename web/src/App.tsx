import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Excalidraw, exportToBlob, serializeAsJSON } from "@excalidraw/excalidraw";
import type { BinaryFileData, DataURL, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, FileId } from "@excalidraw/excalidraw/element/types";
import "@excalidraw/excalidraw/index.css";
import type {
  BoardLayout,
  ClientTiming,
  ClientToServerMessage,
  ElevenVoice,
  MetricsSnapshot,
  MovedItem,
  SavedFiles,
  ServerToClientMessage,
  SttMode,
  TtsMode,
  VoiceStatus,
} from "../../src/shared/types.js";
import type { SpeechRecognitionInstance } from "./env.js";
import { Animator, type PenPosition } from "./animator.js";
import { buildSkeleton, toElements, isClaude } from "./scene.js";
import { describeUserBoard } from "./describe.js";
import { Speaker, Mic, voiceApi, browserVoices, type PreparedSpeech } from "./voice.js";
import { getSession } from "./session.js";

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

interface ChatMessage {
  key: number;
  who: "user" | "claude";
  text: string;
  shown: number;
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
  const [metrics, setMetrics] = useState<MetricsSnapshot | null>(null);
  const [metricsOpen, setMetricsOpen] = useState(false);
  const [metricsCopied, setMetricsCopied] = useState(false);
  const [chatOpen, setChatOpen] = useState(() => localStorage.getItem("wb-chat") !== "0");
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
  const [interrupted, setInterrupted] = useState(false);
  const [plan, setPlan] = useState<PlanState | null>(null);
  const [planSent, setPlanSent] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [cancelledOverlay, setCancelledOverlay] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const animRef = useRef<Animator | null>(null);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const pinsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const layoutRef = useRef<BoardLayout | null>(null);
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

  const send = (msg: ClientToServerMessage): void => {
    const ws = wsRef.current;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
  };

  // Text is measured when it is placed, and the hand-drawn font loads in
  // pieces (by character range). Load the pieces this drawing needs first,
  // or labels are measured too narrow and get clipped at the edges.
  const fontsFor = async (layout: BoardLayout): Promise<void> => {
    const texts = [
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

  // Speak one sentence and show it as a caption that types along with the
  // voice. Resolves once the voice has started, so the pen can draw while
  // Claude is still talking; speechEndRef resolves when it has finished.
  const startSpeech = (text: string, h: PreparedSpeech | null): Promise<void> => {
    const key = ++msgKey.current;
    setMessages((m) => [...m, { key, who: "claude", text, shown: 0 }]);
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
        if (!msg.transcript.length) {
          setPlan(null);
          setFinishing(false);
          setPlanSent(false);
          setCancelled(false);
          setCancelledOverlay(false);
          cutActiveRef.current = false;
          setInterrupted(false);
        }
        if (msg.title) { setTitle(msg.title); document.title = `${msg.title} · Skiss`; }
        setMessages(msg.transcript.map((t) => ({ key: ++msgKey.current, who: t.who, text: t.text, shown: t.text.length })));
        void enqueue(async () => {
          if (anim && api) {
            const hasUser = api.getSceneElements().some((e) => !isClaude(e));
            if (!hasUser && msg.userElements?.length) {
              api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...(msg.userElements as ExcalidrawElement[])] });
            }
            if (!msg.userElements?.length && msg.layout.components.length === 0) {
              // Fresh board: drop anything the user drew in an earlier session.
              api.updateScene({ elements: api.getSceneElements().filter(isClaude) });
            }
            pinsRef.current = new Map();
            await fontsFor(msg.layout);
            const els = finalElements(msg.layout);
            anim.instant(els);
            await anim.ensureVisible(els);
          }
        });
        break;
      }
      case "step": {
        if (userBlocking()) {
          send({ type: "ack", seq: msg.seq, interrupted: true });
          break;
        }
        const enqAt = performance.now();
        void enqueue(async () => {
          if (userBlocking()) {
            send({ type: "ack", seq: msg.seq, interrupted: true });
            return;
          }
          const queueWaitMs = Math.round(performance.now() - enqAt);
          let fontsMs = 0;
          let animateMs = 0;
          if (anim) {
            const f0 = performance.now();
            await fontsFor(msg.layout);
            fontsMs = Math.round(performance.now() - f0);
            const els = finalElements(msg.layout);
            const a0 = performance.now();
            await anim.step(els);
            animateMs = Math.round(performance.now() - a0);
          }
          send({
            type: "ack",
            seq: msg.seq,
            ...(anim?.aborted || userBlocking() ? { interrupted: true } : {}),
            timing: { queueWaitMs, fontsMs, animateMs },
          });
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
          await startSpeech(text, h);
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
        setMessages((m) => [...m, { key: ++msgKey.current, who: msg.entry.who, text: msg.entry.text, shown: msg.entry.text.length }]);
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
        setPlan({ plan: msg.plan, files: msg.files });
        setPlanSent(true);
        // The session is over: close the tab if the browser lets a page do
        // that, otherwise the "done" screen below stays up.
        setTimeout(() => { try { window.close(); } catch { /* ignore */ } }, 1200);
        break;
      case "cancelled":
        setFinishing(false);
        setCancelled(true);
        setCancelledOverlay(true);
        setTimeout(() => { try { window.close(); } catch { /* ignore */ } }, 1200);
        break;
      case "title":
        setTitle(msg.title);
        document.title = `${msg.title} · Skiss`;
        break;
      case "export":
        if (!api) break;
        void enqueue(async () => {
          const elements = api.getSceneElements();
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
  }, [api]);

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
      ws.onopen = () => { setConnected(true); setSessionEnded(false); retry = 500; void loadVoiceStatus(); };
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
    return () => { closed = true; wsRef.current?.close(); };
  }, [api, onServerMessage, loadVoiceStatus]);

  // Tell the server what the user drew, and which of Claude's boxes they moved.
  const onBoardChange = useCallback((elements: readonly ExcalidrawElement[]) => {
    clearTimeout(reportTimer.current);
    reportTimer.current = setTimeout(() => {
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
      const user = elements.filter((e) => !isClaude(e) && !e.isDeleted);
      send({ type: "user_board", elements: user, summary: describeUserBoard(elements), moved });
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
    return [...(l.components || []), ...(l.edges || []), ...(l.groups || [])]
      .map((x) => x.label)
      .filter((x): x is string => Boolean(x))
      .flatMap((t) => String(t).split(/\n/));
  };

  const userSaid = (text: string, source?: "voice" | "typed", timing: ClientTiming | null = null): void => {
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
      if (recRef.current === state) setDraft((b.finalText + interim).trim());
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
      if (b.stopMode === "send" && text) userSaid(text, "voice", { mode: "browser", sttMs, totalInputMs: sttMs });
      else if (b.stopMode === "cancel") setDraft("");
    };
    try { rec.start(); } catch { return null; }
    return b;
  };

  const startTalk = async ({ auto = false }: { auto?: boolean } = {}): Promise<void> => {
    if (recRef.current) return;
    setMicError("");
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
      if (mode !== "send" || !rec || rec.seconds < 0.5) { setDraft(""); return; }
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
        if (text) userSaid(text, "voice", timing);
        else if (!st.auto && previewText) userSaid(previewText, "voice", timing);
        else setDraft("");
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
        if (previewText) {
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

  // Hands-free: the mic stays open and a pause ends your turn.
  useEffect(() => {
    const mic = micRef.current!;
    mic.speakingOut = () => speakingRef.current;
    if (!handsFree || !cloudStt || cancelled || planSent) { mic.onVoice = null; return; }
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
      if (e.code === "Escape") {
        if (recRef.current) { stopTalk("cancel"); return; }
        if (!listeningRef.current) { cutIn(); return; }
      }
      if (e.code !== "Space" || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) void startTalk();
    };
    const up = (e: KeyboardEvent): void => {
      if (e.code !== "Space" || (!recRef.current && (e.metaKey || e.ctrlKey || e.altKey)) || typing(e.target)) return;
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
    // Starting to type while Claude is talking counts as cutting in.
    cutIn();
  };

  const finish = (): void => {
    if (finishing) return;
    cutIn();
    setFinishing(true);
    send({ type: "finish" });
  };

  const cancel = (): void => {
    if (finishing || cancelled) return;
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
      ? { text: `${host} is writing up the plan…`, cls: "busy" }
    : planSent && !listening
      ? { text: `Plan sent to ${host}`, cls: "you" }
    : cancelled && !listening
      ? { text: `Cancelled — back in ${hostProduct}`, cls: "" }
    : recording
      ? { text: "Listening to you…", cls: "rec" }
    : transcribing
      ? { text: "Got it…", cls: "busy" }
    : interrupted
      ? { text: `Stopping ${host}…`, cls: "rec" }
    : drawing
      ? { text: speaking ? `${host} is drawing and talking…` : `${host} is drawing…`, cls: "busy" }
    : speaking
      ? { text: `${host} is talking…`, cls: "busy" }
    : listening
      ? { text: handsFree && cloudStt ? "Your turn, just talk" : "Your turn", cls: "you" }
      : { text: `${host} is thinking…`, cls: "think" };

  const voiceLabel = tts === "off" ? "🔇 Voice off" : `🔊 ${NAMES[tts]}`;
  const bVoices = settingsOpen ? browserVoices() : [];
  const talkHint = handsFree && cloudStt
    ? "Hands-free: just talk, a pause sends it · Space still works · Enter sends typed text"
    : "Hold Space or the 🎤 to talk · Enter sends typed text";

  const lastClaude = [...messages].reverse().find((m) => m.who === "claude");
  const metricTurns = (metrics?.turns || []).filter((t) => t.turn > 0 || t.steps?.length > 0);
  const lastUserTurn = [...metricTurns].reverse().find((t) => t.turn > 0);
  const copyMetricsJson = (): void => {
    if (!metrics) return;
    navigator.clipboard?.writeText(JSON.stringify(metrics, null, 2)).then(() => {
      setMetricsCopied(true);
      setTimeout(() => setMetricsCopied(false), 1500);
    }).catch(() => {});
  };

  // Showing or hiding the chat changes the board's width: refit the drawing.
  useEffect(() => {
    localStorage.setItem("wb-chat", chatOpen ? "1" : "0");
    const t = setTimeout(() => {
      const anim = animRef.current;
      if (anim && anim.rendered.size) void anim.ensureVisible([...anim.rendered.values()]);
    }, 120);
    return () => clearTimeout(t);
  }, [chatOpen]);

  return (
    <div className="app">
      <header>
        <div className="title">{title}</div>
        <div className={`status ${status.cls}`}><span className="dot" />{status.text}</div>
        <label className="ctl" title="Animation speed">
          Speed
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            <option value={0.5}>slow</option>
            <option value={1}>normal</option>
            <option value={2}>fast</option>
          </select>
        </label>
        <button className="chatbtn" onClick={() => setChatOpen((o) => !o)} title={chatOpen ? "Hide the chat to give the board more room" : "Show the chat"}>
          {chatOpen ? "Hide chat" : "Show chat"}
        </button>
        <button
          className="metricsbtn"
          onClick={() => { setMetricsOpen((o) => !o); setSettingsOpen(false); }}
          title="Step-by-step timing metrics for debugging"
        >
          ⏱{lastUserTurn?.totals?.totalMs ? ` ${(lastUserTurn.totals.totalMs / 1000).toFixed(1)}s` : ""}
        </button>
        <button className={`voicebtn ${staleServer ? "warn" : ""}`} onClick={() => { setSettingsOpen((o) => !o); setMetricsOpen(false); void loadVoiceStatus(); }} title="Voice settings">{voiceLabel}{staleServer ? " ⚠" : ""} ▾</button>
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
          onClick={finish}
          disabled={!connected || finishing || cancelled}
          title={`End the session: ${host} writes up the plan and hands it back to your ${hostProduct} conversation`}
        >
          {finishing ? "Writing plan…" : planSent ? "✓ Plan sent" : "✓ Finish & send plan"}
        </button>
      </header>
      {metricsOpen && (
        <div className="metricspanel" role="dialog" aria-label="Timing metrics">
          <div className="mhead">
            <span>Timing metrics</span>
            <div className="mhead-actions">
              <button className="small" onClick={copyMetricsJson} disabled={!metrics}>{metricsCopied ? "Copied ✓" : "Copy JSON"}</button>
              <button className="small" onClick={() => setMetricsOpen(false)}>Done</button>
            </div>
          </div>
          {metrics?.logFile && <div className="mpath" title={metrics.logFile}>Log: {metrics.logFile}</div>}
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
        </div>
      )}
      {settingsOpen && (
        <div className="voicepanel" role="dialog" aria-label="Voice settings">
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
          <button className="small vclose" onClick={() => setSettingsOpen(false)}>Done</button>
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
            <div className="donetitle">Plan sent to {host}</div>
            <div className="donesub">It's waiting in your {hostProduct} conversation. You can close this tab.</div>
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
        <div className="board">
          <Excalidraw
            excalidrawAPI={(a) => { window.__wbApi = a; setApi(a); }}
            onChange={onBoardChange}
            initialData={{ appState: { viewBackgroundColor: "#ffffff", currentItemFontFamily: 5 } }}
            UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false } }}
          />
          {pen && <div className="pen" style={{ left: pen.x, top: pen.y }}>✏️</div>}
        </div>
        {!chatOpen && lastClaude && (
          <div className="caption">{lastClaude.text.slice(0, lastClaude.shown)}</div>
        )}
        <aside className={`chat ${chatOpen ? "" : "closed"}`}>
          <div className="messages">
            {messages.length === 0 && <div className="empty">{host} will say hello here. You can type at any time.</div>}
            {messages.map((m) => (
              <div key={m.key} className={`msg ${m.who}`}>
                <div className="who">{m.who === "user" ? "You" : host}</div>
                <div className="text">{m.text.slice(0, m.shown)}{m.shown < m.text.length && <span className="caret">▍</span>}</div>
              </div>
            ))}
            {connected && !listening && !speaking && !drawing && !planSent && !cancelled && !transcribing && messages.length > 0 && (
              <div className="msg claude thinking"><div className="text"><span>●</span><span>●</span><span>●</span></div></div>
            )}
            <div ref={chatEndRef} />
          </div>
          <form onSubmit={submit} className={recording ? "recording" : ""}>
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
                {recording ? "■" : "🎤"}
              </button>
              {connected && !listening && !planSent && !cancelled && !recording && (
                <button
                  type="button"
                  className="stopbtn"
                  onClick={cutIn}
                  title="Stop and listen to me (Esc)"
                  aria-label="Stop assistant"
                >
                  ⏹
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
                rows={3}
                readOnly={recording || transcribing}
                className={recording || transcribing ? "live" : ""}
              />
            </div>
            <div className="hint">
              {micError || (recording
                ? (recRef.current?.auto ? "Pause to send · Esc to cancel" : "Release Space (or click ■) to send · Esc to cancel")
                : talkHint)}
            </div>
          </form>
        </aside>
      </main>
    </div>
  );
}
