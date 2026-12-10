import { useCallback, useEffect, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from "react";
import type { ClientTiming, ElevenVoice, SttMode, TtsMode, VoiceStatus } from "../../../src/shared/types.js";
import { CLOUD_PROVIDERS, PROVIDER_NAMES, ls } from "../canvasUtils.js";
import type { SpeechRecognitionInstance } from "../env.js";
import { Mic, Speaker, voiceApi } from "../voice.js";

export interface BrowserRecHandle {
  rec: SpeechRecognitionInstance;
  finalText: string;
  interim: string;
  stopMode: "send" | "cancel" | null;
  releasedAt?: number;
}

export type RecState =
  | { cloud: false; b?: BrowserRecHandle; auto?: undefined }
  | { cloud: true; auto: boolean; provider: SttMode; opening: boolean; stopMode: "send" | "cancel" | null; stopping?: boolean; preview?: BrowserRecHandle | null };

export interface UseVoiceInputOptions {
  title: string;
  settingsOpen: boolean;
  handsFreeBlocked: boolean;
  speakingRef: MutableRefObject<boolean>;
  annotatingRef: MutableRefObject<boolean>;
  annotatePromptRef: MutableRefObject<string>;
  annotatePromptBaseRef: MutableRefObject<string>;
  setAnnotatePrompt: (v: string) => void;
  setDraft: (v: string) => void;
  dismissStart: () => void;
  cutIn: () => void;
  userSaid: (text: string, source?: "voice" | "typed", timing?: ClientTiming | null) => void;
  boardHints: () => string[];
}

export function useVoiceInput(opts: UseVoiceInputOptions) {
  const {
    title,
    settingsOpen,
    handsFreeBlocked,
    speakingRef,
    annotatingRef,
    annotatePromptRef,
    annotatePromptBaseRef,
    setAnnotatePrompt,
    setDraft,
    dismissStart,
    cutIn,
    userSaid,
    boardHints,
  } = opts;

  const [ttsPick, setTtsPick] = useState(() => ls("wb-tts", "auto"));
  const [sttPick, setSttPick] = useState(() => ls("wb-stt", "auto"));
  const [voiceName, setVoiceName] = useState(() => ls("wb-voice-name", ""));
  const [elevenVoicePick, setElevenVoicePick] = useState(() => ls("wb-eleven-voice", ""));
  const [handsFree, setHandsFree] = useState(() => ls("wb-handsfree", "0") === "1");
  const [vstatus, setVstatus] = useState<VoiceStatus | null>(null);
  const [staleServer, setStaleServer] = useState(false);
  const [elevenVoices, setElevenVoices] = useState<ElevenVoice[]>([]);
  const [keyDraft, setKeyDraft] = useState<Record<string, string>>({});
  const [keyMsg, setKeyMsg] = useState<Record<string, string>>({});
  const [transcribing, setTranscribing] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [level, setLevel] = useState(0);
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState("");

  const speakerRef = useRef<Speaker | null>(null);
  if (!speakerRef.current) speakerRef.current = new Speaker();
  const micRef = useRef<Mic | null>(null);
  if (!micRef.current) micRef.current = new Mic();
  const transcribingRef = useRef(false);
  transcribingRef.current = transcribing;
  const recRef = useRef<RecState | null>(null);
  const lastSayRef = useRef<string | null>(null);
  const pressRef = useRef(0);

  const keys: Partial<Record<string, boolean>> = vstatus?.keys || {};
  const tts: TtsMode = (
    ttsPick === "auto" ? (vstatus?.tts || "browser") : (CLOUD_PROVIDERS.has(ttsPick) && !keys[ttsPick] ? "browser" : ttsPick)
  ) as TtsMode;
  const stt: SttMode = (
    sttPick === "auto" ? (vstatus?.stt || "browser") : (CLOUD_PROVIDERS.has(sttPick) && !keys[sttPick] ? "browser" : sttPick)
  ) as SttMode;
  const cloudStt = CLOUD_PROVIDERS.has(stt);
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
      if (CLOUD_PROVIDERS.has(sttRef.current) && !micRef.current?.open) {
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

  const SpeechRec = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : undefined;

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
      if (recRef.current !== state) return;
      if (annotatingRef.current) setAnnotatePrompt([annotatePromptBaseRef.current, spoken].filter(Boolean).join(" "));
      else setDraft(spoken);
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
      if (!b.stopMode) { try { rec.start(); return; } catch { /* fall through */ } }
      if (!sendWhenDone) return;
      if (recRef.current === state) recRef.current = null;
      setRecording(false);
      const text = (b.finalText + " " + b.interim).trim();
      const sttMs = b.releasedAt ? Date.now() - b.releasedAt : 0;
      if (annotatingRef.current) {
        if (b.stopMode === "send" && text) setAnnotatePrompt([annotatePromptBaseRef.current, text].filter(Boolean).join(" "));
        else if (b.stopMode === "cancel") setAnnotatePrompt(annotatePromptBaseRef.current);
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
    dismissStart();
    if (annotatingRef.current) annotatePromptBaseRef.current = annotatePromptRef.current;
    cutIn();
    const mode = sttRef.current;
    if (!CLOUD_PROVIDERS.has(mode)) {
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
      const b = st.b;
      setTimeout(() => { try { b.rec.stop(); } catch { /* already stopped */ } }, 350);
      return;
    }
    if (st.opening) { st.stopMode = mode; return; }
    if (st.stopping) return;
    st.stopping = true;
    const releasedAt = Date.now();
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
      const applySpoken = (spoken: string, timing: ClientTiming): void => {
        if (annotatingRef.current) {
          setAnnotatePrompt(spoken ? [annotatePromptBaseRef.current, spoken].filter(Boolean).join(" ") : annotatePromptBaseRef.current);
          return;
        }
        if (spoken) userSaid(spoken, "voice", timing);
        else setDraft("");
      };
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
        applySpoken(text || (!st.auto ? previewText : ""), timing);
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
          applySpoken(previewText, timing);
          setMicError(`${PROVIDER_NAMES[st.provider]} didn't answer (${errMsg.slice(0, 80)}), so I used the browser's transcription.`);
        } else {
          applySpoken("", timing);
          setMicError(`${PROVIDER_NAMES[st.provider]} couldn't transcribe that: ${errMsg.slice(0, 120)}`);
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
    if (!handsFree || !cloudStt || handsFreeBlocked) { mic.onVoice = null; return; }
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
    if ((!handsFree || handsFreeBlocked) && micRef.current?.open && !recRef.current) {
      micRef.current.close();
    }
  }, [handsFree, handsFreeBlocked]);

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
    } catch { /* best-effort voice preference */ }
  };

  const previewVoice = (): void => {
    speakerRef.current!.stop();
    const h = speakerRef.current!.prepare("Hi, this is how I sound. Shall we sketch something?");
    speakerRef.current!.play(h, () => {});
  };

  const replayLastSay = (): void => {
    setNeedsTap(false);
    if (lastSayRef.current) {
      const h = speakerRef.current!.prepare(lastSayRef.current);
      speakerRef.current!.play(h, () => {});
    }
  };

  const toggleMute = (): void => {
    if (tts === "off") setTtsPick("auto");
    else {
      speakerRef.current?.stop();
      setTtsPick("off");
    }
  };

  return {
    ttsPick,
    setTtsPick,
    sttPick,
    setSttPick,
    voiceName,
    setVoiceName,
    elevenVoicePick,
    handsFree,
    setHandsFree,
    vstatus,
    staleServer,
    elevenVoices,
    keyDraft,
    setKeyDraft,
    keyMsg,
    transcribing,
    needsTap,
    level,
    recording,
    micError,
    keys,
    tts,
    stt,
    cloudStt,
    speakerRef,
    recRef,
    transcribingRef,
    lastSayRef,
    loadVoiceStatus,
    startTalk,
    stopTalk,
    onMicDown,
    onMicUp,
    saveKey,
    pickElevenVoice,
    previewVoice,
    replayLastSay,
    toggleMute,
  };
}
