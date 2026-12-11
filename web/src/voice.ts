// Speech on the board page using the browser's built-in SpeechSynthesis
// (with a captions-only mode when muted).

import type { TtsMode } from "../../src/shared/types.js";
import { GOOD_VOICE_PATTERNS, SPEECH_CHARS_PER_SEC } from "./constants.js";

const GOOD_VOICE = GOOD_VOICE_PATTERNS;

export function browserVoices(): SpeechSynthesisVoice[] {
  return (window.speechSynthesis?.getVoices() || []).filter((v) => v.lang?.startsWith((navigator.language || "en").split("-")[0]));
}

export function bestBrowserVoice(name?: string): SpeechSynthesisVoice | null {
  const voices = browserVoices();
  if (name) {
    const v = voices.find((x) => x.name === name);
    if (v) return v;
  }
  for (const re of GOOD_VOICE) {
    const v = voices.find((x) => re.test(x.name));
    if (v) return v;
  }
  return voices.find((v) => v.default) || voices[0] || null;
}

const CHARS_PER_SEC = SPEECH_CHARS_PER_SEC;

export interface SpeakerSettings {
  tts: TtsMode;
  voice: string;
  rate: number;
}

export interface PreparedSpeech {
  text: string;
  tts: TtsMode;
}

export interface PlayResult {
  started: Promise<void>;
  ended: Promise<{ interrupted: boolean }>;
}

export class Speaker {
  settings: SpeakerSettings;
  current: { h: PreparedSpeech; stop: () => void } | null;

  constructor() {
    this.settings = { tts: "browser", voice: "", rate: 1 };
    this.current = null;
  }

  prepare(text: string): PreparedSpeech {
    return { text, tts: this.settings.tts };
  }

  // Play a prepared sentence. onProgress(fraction) drives the caption.
  // Returns {started, ended}; ended resolves to {interrupted}.
  play(h: PreparedSpeech, onProgress: (fraction: number) => void): PlayResult {
    let resolveStart!: () => void;
    const started = new Promise<void>((r) => { resolveStart = r; });
    const ended = new Promise<{ interrupted: boolean }>((resolveEnd) => {
      let finished = false;
      let tick: ReturnType<typeof setInterval> | undefined;
      const done = (interrupted: boolean): void => {
        if (finished) return;
        finished = true;
        clearInterval(tick);
        resolveStart();
        onProgress(1);
        if (this.current?.h === h) this.current = null;
        resolveEnd({ interrupted });
      };
      const estimate = Math.max(1.2, h.text.length / CHARS_PER_SEC);

      const captionsOnly = (): void => {
        const t0 = performance.now();
        resolveStart();
        tick = setInterval(() => onProgress(Math.min(0.98, ((performance.now() - t0) / 1000) / (estimate * 0.75))), 40);
        const timer = setTimeout(() => done(false), estimate * 750 + 250);
        this.current = { h, stop: () => { clearTimeout(timer); done(true); } };
      };

      const synth = window.speechSynthesis;
      if (h.tts === "off" || !synth) { captionsOnly(); return; }

      const u = new SpeechSynthesisUtterance(h.text);
      const v = bestBrowserVoice(this.settings.voice);
      if (v) u.voice = v;
      u.rate = 1.02 * (this.settings.rate || 1);
      let t0 = 0;
      let charAt = 0;
      u.onstart = () => { t0 = performance.now(); resolveStart(); };
      u.onboundary = (e) => { charAt = e.charIndex; };
      u.onend = () => done(false);
      u.onerror = (e) => done(e.error === "interrupted" || e.error === "canceled");
      tick = setInterval(() => {
        if (!t0) return;
        const byTime = (performance.now() - t0) / 1000 / estimate;
        onProgress(Math.min(0.98, Math.max(byTime, charAt / h.text.length)));
      }, 40);
      // Some browsers never fire onstart; don't hold the drawing up for it.
      setTimeout(() => resolveStart(), 600);
      this.current = { h, stop: () => { synth.cancel(); done(true); } };
      synth.speak(u);
    });
    return { started, ended };
  }

  stop(): void {
    this.current?.stop();
    this.current = null;
    window.speechSynthesis?.cancel();
  }
}
