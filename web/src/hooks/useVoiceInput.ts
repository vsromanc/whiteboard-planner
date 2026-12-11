import { useEffect, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from "react";
import type { ClientTiming, TtsMode } from "../../../src/shared/types.js";
import { ls } from "../canvasUtils.js";
import type { SpeechRecognitionInstance } from "../env.js";
import { Speaker } from "../voice.js";

export interface BrowserRecHandle {
  rec: SpeechRecognitionInstance;
  finalText: string;
  interim: string;
  stopMode: "send" | "cancel" | null;
  releasedAt?: number;
}

export interface UseVoiceInputOptions {
  annotatingRef: MutableRefObject<boolean>;
  annotatePromptRef: MutableRefObject<string>;
  annotatePromptBaseRef: MutableRefObject<string>;
  setAnnotatePrompt: (v: string) => void;
  setDraft: (v: string) => void;
  dismissStart: () => void;
  cutIn: () => void;
  userSaid: (text: string, source?: "voice" | "typed", timing?: ClientTiming | null) => void;
}

export function useVoiceInput(opts: UseVoiceInputOptions) {
  const {
    annotatingRef,
    annotatePromptRef,
    annotatePromptBaseRef,
    setAnnotatePrompt,
    setDraft,
    dismissStart,
    cutIn,
    userSaid,
  } = opts;

  const [ttsPick, setTtsPick] = useState<TtsMode>(() => (ls("wb-tts", "browser") === "off" ? "off" : "browser"));
  const [voiceName, setVoiceName] = useState(() => ls("wb-voice-name", ""));
  const [needsTap, setNeedsTap] = useState(false);
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState("");

  const speakerRef = useRef<Speaker | null>(null);
  if (!speakerRef.current) speakerRef.current = new Speaker();
  const recRef = useRef<BrowserRecHandle | null>(null);
  const lastSayRef = useRef<string | null>(null);
  const pressRef = useRef(0);

  const tts: TtsMode = ttsPick;
  speakerRef.current.settings = {
    tts,
    voice: voiceName.replace(/^browser:/, ""),
    rate: 1,
  };

  useEffect(() => { localStorage.setItem("wb-tts", ttsPick); }, [ttsPick]);
  useEffect(() => { localStorage.setItem("wb-voice-name", voiceName); }, [voiceName]);

  // Browsers only play sound after the first click or key press on the page.
  useEffect(() => {
    const unlock = (): void => { setNeedsTap(false); };
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    return () => { window.removeEventListener("pointerdown", unlock, true); window.removeEventListener("keydown", unlock, true); };
  }, []);

  const SpeechRec = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : undefined;

  const startBrowserRec = (): BrowserRecHandle | null => {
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
      if (recRef.current !== b) return;
      if (annotatingRef.current) setAnnotatePrompt([annotatePromptBaseRef.current, spoken].filter(Boolean).join(" "));
      else setDraft(spoken);
    };
    rec.onerror = (ev) => {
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
      if (recRef.current === b) recRef.current = null;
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

  const startTalk = (): void => {
    if (recRef.current) return;
    setMicError("");
    dismissStart();
    if (annotatingRef.current) annotatePromptBaseRef.current = annotatePromptRef.current;
    cutIn();
    if (!SpeechRec) { setMicError("Voice input needs Chrome, Edge or Safari. You can still type."); return; }
    const b = startBrowserRec();
    if (!b) { setMicError("Couldn't start the microphone."); return; }
    recRef.current = b;
    setRecording(true);
  };

  const stopTalk = (mode: "send" | "cancel" = "send"): void => {
    const b = recRef.current;
    if (!b) return;
    b.stopMode = mode;
    b.releasedAt = Date.now();
    setTimeout(() => { try { b.rec.stop(); } catch { /* already stopped */ } }, 350);
  };

  const onMicDown = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    e.preventDefault();
    if (recRef.current) { stopTalk("send"); pressRef.current = 0; return; }
    pressRef.current = Date.now();
    startTalk();
  };

  const onMicUp = (): void => {
    if (pressRef.current && Date.now() - pressRef.current > 450) stopTalk("send");
    pressRef.current = 0;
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
    if (tts === "off") setTtsPick("browser");
    else {
      speakerRef.current?.stop();
      setTtsPick("off");
    }
  };

  return {
    ttsPick,
    setTtsPick,
    voiceName,
    setVoiceName,
    needsTap,
    recording,
    micError,
    tts,
    speakerRef,
    recRef,
    lastSayRef,
    startTalk,
    stopTalk,
    onMicDown,
    onMicUp,
    previewVoice,
    replayLastSay,
    toggleMute,
  };
}
