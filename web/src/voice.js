// Speech on the board page.
//
// Speaker: Claude's voice. A cloud voice (ElevenLabs or OpenAI, through the
// local server) or the browser's own voice as the free fallback. Sentences are
// fetched the moment they arrive, so the audio is ready by the time earlier
// speech and drawing have played.
//
// Mic: records the user as 16 kHz WAV for cloud speech-to-text, keeps a short
// pre-roll so the first word isn't clipped, and detects when someone starts
// and stops talking (for hands-free mode and for cutting in).

import { sessionHeaders } from "./session.js";

export const voiceApi = async (path, opts = {}) => {
  const res = await fetch(path, { ...opts, headers: { "x-wb": "1", ...sessionHeaders(), ...(opts.headers || {}) } });
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
};

// ---- browser voices ---------------------------------------------------------

// The built-in voices vary a lot. These names are the natural-sounding ones on
// macOS, Windows, Chrome and Edge; anything else is the robotic default.
const GOOD_VOICE = [/natural/i, /neural/i, /premium/i, /enhanced/i, /siri/i, /^Google (US|UK) English/i, /^(Ava|Evan|Zoe|Samantha|Alex|Daniel|Karen|Moira|Serena|Tom)\b/i];

export function browserVoices() {
  return (window.speechSynthesis?.getVoices() || []).filter((v) => v.lang?.startsWith((navigator.language || "en").split("-")[0]));
}

export function bestBrowserVoice(name) {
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

// ---- Speaker ----------------------------------------------------------------

const CHARS_PER_SEC = 15; // a relaxed speaking pace, used to time captions

export class Speaker {
  constructor() {
    this.settings = { tts: "browser", voice: "", rate: 1 };
    this.current = null; // {stop}
    this.previous = "";
    this.onError = () => {};
  }

  // Start getting the audio for a sentence now; play it later.
  prepare(text) {
    const { tts, voice, rate } = this.settings;
    const h = { text, tts, audio: null, failed: null };
    if (tts === "elevenlabs" || tts === "openai") {
      h.ready = voiceApi("/api/tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider: tts, text, voice, previous: this.previous, rate }),
      })
        .then(({ url }) => {
          const a = new Audio(url);
          a.preload = "auto";
          h.audio = a;
        })
        .catch((err) => { h.failed = err; this.onError(err); });
      this.previous = `${this.previous} ${text}`.slice(-400);
    } else h.ready = Promise.resolve();
    return h;
  }

  // Play a prepared sentence. onProgress(fraction) drives the caption.
  // Returns {started, ended}; ended resolves to {interrupted}.
  play(h, onProgress) {
    let resolveStart;
    const started = new Promise((r) => (resolveStart = r));
    const ended = new Promise((resolveEnd) => {
      let finished = false;
      let tick = null;
      const done = (interrupted) => {
        if (finished) return;
        finished = true;
        clearInterval(tick);
        resolveStart();
        onProgress(1);
        if (this.current?.h === h) this.current = null;
        resolveEnd({ interrupted });
      };
      const typeAlong = (getSecs, total) => {
        tick = setInterval(() => onProgress(Math.min(0.98, getSecs() / total)), 40);
      };
      const estimate = Math.max(1.2, h.text.length / CHARS_PER_SEC);

      const captionsOnly = () => {
        const t0 = performance.now();
        resolveStart();
        typeAlong(() => (performance.now() - t0) / 1000, estimate * 0.75);
        const timer = setTimeout(() => done(false), estimate * 750 + 250);
        this.current = { h, stop: () => { clearTimeout(timer); done(true); } };
      };

      const browserVoice = () => {
        const synth = window.speechSynthesis;
        if (!synth) { captionsOnly(); return; }
        const u = new SpeechSynthesisUtterance(h.text);
        const v = bestBrowserVoice(this.settings.tts === "browser" ? this.settings.voice : "");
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
      };

      if (h.tts === "off") { captionsOnly(); return; }
      if (h.tts === "browser") { browserVoice(); return; }
      h.ready.then(() => {
        if (finished) return;
        if (h.failed || !h.audio) { browserVoice(); return; }
        const a = h.audio;
        a.playbackRate = 1;
        a.onplaying = () => resolveStart();
        a.onended = () => done(false);
        a.onerror = () => { if (!finished) { clearInterval(tick); browserVoice(); } };
        typeAlong(() => a.currentTime, Number.isFinite(a.duration) && a.duration > 0 ? a.duration : estimate);
        a.ondurationchange = () => {
          if (Number.isFinite(a.duration) && a.duration > 0) { clearInterval(tick); typeAlong(() => a.currentTime, a.duration); }
        };
        this.current = { h, stop: () => { a.pause(); done(true); } };
        a.play().catch((err) => {
          // Autoplay blocked (no click on the page yet): fall back to captions.
          this.onError(err);
          if (!finished) { clearInterval(tick); captionsOnly(); }
        });
      });
      this.current = this.current || { h, stop: () => done(true) };
    });
    return { started, ended };
  }

  stop() {
    this.current?.stop();
    this.current = null;
    window.speechSynthesis?.cancel();
  }
}

// ---- Mic --------------------------------------------------------------------

const RATE = 16000;
const PREROLL_SEC = 0.35;

function encodeWav(samples) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); w(8, "WAVEfmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

export class Mic {
  constructor() {
    this.ctx = null;
    this.stream = null;
    this.preroll = []; // recent Float32Array chunks at 16 kHz
    this.prerollLen = 0;
    this.rec = null; // chunks while recording
    this.level = 0;
    this.noise = 0.01;
    this.vad = { talking: false, since: 0, quietSince: 0 };
    this.onVoice = null; // (event: "start" | "end") => void
    this.speakingOut = () => false; // is Claude talking right now (needs a louder voice to count)
  }

  get open() { return !!this.stream; }

  async ensureOpen() {
    if (this.stream) { if (this.ctx.state === "suspended") await this.ctx.resume(); return; }
    if (!this.opening) this.opening = this._open().finally(() => { this.opening = null; });
    return this.opening;
  }

  async _open() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    this.ctx = new AudioContext();
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    const src = this.ctx.createMediaStreamSource(this.stream);
    const proc = this.ctx.createScriptProcessor(2048, 1, 1);
    const ratio = this.ctx.sampleRate / RATE;
    proc.onaudioprocess = (e) => {
      const input = e.inputBuffer.getChannelData(0);
      const n = Math.floor(input.length / ratio);
      const out = new Float32Array(n);
      let sum = 0;
      for (let i = 0; i < n; i++) {
        // Average the samples that fall into each output sample (a cheap low-pass).
        const a = Math.floor(i * ratio), b = Math.floor((i + 1) * ratio);
        let acc = 0;
        for (let j = a; j < b; j++) acc += input[j];
        out[i] = acc / Math.max(1, b - a);
        sum += out[i] * out[i];
      }
      const rms = Math.sqrt(sum / Math.max(1, n));
      this.level = rms;
      this._vad(rms, (n / RATE) * 1000);
      if (this.rec) this.rec.push(out);
      this.preroll.push(out);
      this.prerollLen += n;
      while (this.prerollLen - this.preroll[0].length > PREROLL_SEC * RATE) this.prerollLen -= this.preroll.shift().length;
    };
    src.connect(proc);
    // A silent sink keeps the processor running without echoing the mic.
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    proc.connect(mute);
    mute.connect(this.ctx.destination);
    this.proc = proc;
  }

  _vad(rms, ms) {
    const now = performance.now();
    const v = this.vad;
    if (!v.talking) this.noise = this.noise * 0.995 + Math.min(rms, 0.05) * 0.005;
    const loud = this.speakingOut() ? 0.06 : 0.022;
    const threshold = Math.max(loud, this.noise * 3.5);
    if (rms > threshold) {
      v.quietSince = 0;
      if (!v.since) v.since = now;
      const need = this.speakingOut() ? 350 : 180;
      if (!v.talking && now - v.since > need) { v.talking = true; this.onVoice?.("start"); }
    } else {
      v.since = 0;
      if (v.talking) {
        if (!v.quietSince) v.quietSince = now;
        if (now - v.quietSince > 1100) { v.talking = false; v.quietSince = 0; this.onVoice?.("end"); }
      }
    }
    void ms;
  }

  start() {
    this.rec = [...this.preroll];
  }

  // Stop recording and return {wav, seconds}, or null if nothing was recorded.
  stop() {
    const chunks = this.rec;
    this.rec = null;
    if (!chunks) return null;
    const len = chunks.reduce((n, c) => n + c.length, 0);
    const all = new Float32Array(len);
    let o = 0;
    for (const c of chunks) { all.set(c, o); o += c.length; }
    return { wav: encodeWav(all), seconds: len / RATE };
  }

  get recording() { return !!this.rec; }

  close() {
    this.rec = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.ctx?.close();
    this.ctx = null;
    this.vad = { talking: false, since: 0, quietSince: 0 };
  }
}
