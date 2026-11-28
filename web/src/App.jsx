import { useCallback, useEffect, useRef, useState } from "react";
import { Excalidraw, exportToBlob, serializeAsJSON } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { Animator } from "./animator.js";
import { buildSkeleton, toElements, isClaude } from "./scene.js";
import { describeUserBoard } from "./describe.js";

const CHAR_MS = 28; // caption typing speed, roughly speaking pace

export default function App() {
  const [api, setApi] = useState(null);
  const [title, setTitle] = useState("Whiteboard");
  const [messages, setMessages] = useState([]); // {key, who, text, shown}
  const [listening, setListening] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [connected, setConnected] = useState(false);
  const [pen, setPen] = useState(null);
  const [voice, setVoice] = useState(() => localStorage.getItem("wb-voice") === "1");
  const [speed, setSpeed] = useState(() => Number(localStorage.getItem("wb-speed") || 1));
  const [draft, setDraft] = useState("");
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState("");
  const [finishing, setFinishing] = useState(false);
  const [plan, setPlan] = useState(null); // {plan, files}
  const [planSent, setPlanSent] = useState(false);

  const wsRef = useRef(null);
  const animRef = useRef(null);
  const queueRef = useRef(Promise.resolve());
  const pinsRef = useRef(new Map());
  const layoutRef = useRef(null);
  const sayRef = useRef(null); // {finish: () => void} for the caption being typed
  const voiceRef = useRef(voice);
  const chatEndRef = useRef(null);
  const reportTimer = useRef(null);
  const msgKey = useRef(0);
  const recRef = useRef(null); // {rec, finalText, interim, stopMode}
  const pressRef = useRef(0);

  voiceRef.current = voice;

  useEffect(() => { localStorage.setItem("wb-voice", voice ? "1" : "0"); }, [voice]);
  useEffect(() => {
    localStorage.setItem("wb-speed", String(speed));
    if (animRef.current) animRef.current.speed = speed;
  }, [speed]);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const send = (msg) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
  };

  const finalElements = (layout) => {
    layoutRef.current = layout;
    const a = animRef.current?.api;
    if (a && layout.files?.length) {
      a.addFiles(layout.files.map((f) => ({ id: f.id, mimeType: f.mimeType, dataURL: f.dataURL, created: Date.now() })));
    }
    const prev = animRef.current?.rendered;
    return toElements(buildSkeleton(layout, pinsRef.current), prev);
  };

  // Type a caption into the chat at speaking pace (and speak it if voice is on).
  const showCaption = (entry) =>
    new Promise((resolve) => {
      const key = ++msgKey.current;
      const full = entry.text;
      setMessages((m) => [...m, { key, who: "claude", text: full, shown: 0 }]);
      setSpeaking(true);
      let shown = 0;
      let done = false;
      let timer = null;
      let utterDone = !voiceRef.current;
      let typedDone = false;
      const finish = (interrupted) => {
        if (done) return;
        done = true;
        clearInterval(timer);
        if (interrupted) window.speechSynthesis?.cancel();
        setMessages((m) => m.map((x) => (x.key === key ? { ...x, shown: full.length } : x)));
        setSpeaking(false);
        sayRef.current = null;
        resolve({ interrupted: !!interrupted });
      };
      const maybeFinish = () => { if (typedDone && utterDone) setTimeout(() => finish(false), 250); };
      sayRef.current = { finish };
      if (document.hidden) { finish(false); return; }
      if (voiceRef.current && window.speechSynthesis) {
        const u = new SpeechSynthesisUtterance(full);
        u.rate = 1.05;
        u.onend = u.onerror = () => { utterDone = true; maybeFinish(); };
        window.speechSynthesis.speak(u);
      }
      timer = setInterval(() => {
        shown = Math.min(full.length, shown + 1);
        setMessages((m) => m.map((x) => (x.key === key ? { ...x, shown } : x)));
        if (shown >= full.length) { clearInterval(timer); typedDone = true; maybeFinish(); }
      }, CHAR_MS);
    });

  const enqueue = (job) => {
    queueRef.current = queueRef.current.then(job).catch((err) => console.error(err));
    return queueRef.current;
  };

  const onServerMessage = useCallback((msg) => {
    const anim = animRef.current;
    switch (msg.type) {
      case "snapshot": {
        setListening(!!msg.listening);
        if (!msg.transcript.length) setPlanSent(false);
        if (msg.title) { setTitle(msg.title); document.title = `${msg.title} · Whiteboard`; }
        setMessages(msg.transcript.map((t) => ({ key: ++msgKey.current, who: t.who, text: t.text, shown: t.text.length })));
        enqueue(async () => {
          if (anim && api) {
            const hasUser = api.getSceneElements().some((e) => !isClaude(e));
            if (!hasUser && msg.userElements?.length) {
              api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...msg.userElements] });
            }
            if (!msg.userElements?.length && msg.layout.components.length === 0) {
              // Fresh board: drop anything the user drew in an earlier session.
              api.updateScene({ elements: api.getSceneElements().filter(isClaude) });
            }
            pinsRef.current = new Map();
            const els = finalElements(msg.layout);
            anim.instant(els);
            await anim.ensureVisible(els);
          }
        });
        break;
      }
      case "step":
        enqueue(async () => {
          if (anim) await anim.step(finalElements(msg.layout));
          send({ type: "ack", seq: msg.seq });
        });
        break;
      case "say":
        enqueue(async () => {
          const res = await showCaption(msg.entry);
          send({ type: "ack", seq: msg.seq, ...res });
        });
        break;
      case "transcript":
        setMessages((m) => [...m, { key: ++msgKey.current, who: msg.entry.who, text: msg.entry.text, shown: msg.entry.text.length }]);
        break;
      case "listening":
        setListening(msg.on);
        break;
      case "plan":
        setFinishing(false);
        setPlan({ plan: msg.plan, files: msg.files });
        setPlanSent(true);
        window.speechSynthesis?.cancel();
        // The session is over: close the tab if the browser lets a page do
        // that, otherwise the "done" screen below stays up.
        setTimeout(() => { try { window.close(); } catch { /* ignore */ } }, 1200);
        break;
      case "title":
        setTitle(msg.title);
        document.title = `${msg.title} · Whiteboard`;
        break;
      case "export":
        enqueue(async () => {
          const elements = api.getSceneElements();
          const appState = api.getAppState();
          const files = api.getFiles();
          const scene = JSON.parse(serializeAsJSON(elements, appState, files, "local"));
          let png = null;
          try {
            const blob = await exportToBlob({ elements, appState: { ...appState, exportBackground: true, viewBackgroundColor: "#ffffff" }, files, mimeType: "image/png", exportPadding: 24 });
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
    const connect = () => {
      const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
      wsRef.current = ws;
      ws.onopen = () => { setConnected(true); retry = 500; };
      ws.onmessage = (ev) => onServerMessage(JSON.parse(ev.data));
      ws.onclose = () => {
        setConnected(false);
        if (!closed) setTimeout(connect, (retry = Math.min(5000, retry * 1.5)));
      };
    };
    connect();
    return () => { closed = true; wsRef.current?.close(); };
  }, [api, onServerMessage]);

  // Tell the server what the user drew, and which of Claude's boxes they moved.
  const onBoardChange = useCallback((elements) => {
    clearTimeout(reportTimer.current);
    reportTimer.current = setTimeout(() => {
      const anim = animRef.current;
      if (!anim || anim.busy) return;
      const moved = [];
      for (const el of elements) {
        if (!isClaude(el) || el.isDeleted || !["component", "item"].includes(el.customData?.wb)) continue;
        if (el.customData.wb === "item" && el.id.includes(":r:")) continue;
        const r = anim.rendered.get(el.id);
        if (r && (Math.abs(r.x - el.x) > 2 || Math.abs(r.y - el.y) > 2)) {
          moved.push({ id: el.customData.key, x: el.x, y: el.y });
          pinsRef.current.set(el.customData.key, { x: el.x, y: el.y });
          anim.rendered.set(el.id, el);
          anim.live.set(el.id, el);
        }
      }
      const user = elements.filter((e) => !isClaude(e) && !e.isDeleted);
      send({ type: "user_board", elements: user, summary: describeUserBoard(elements), moved });
    }, 700);
  }, []);

  // ---- push-to-talk (browser speech-to-text) ----------------------------
  const SpeechRec = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);

  const startTalk = () => {
    if (recRef.current) return;
    if (!SpeechRec) { setMicError("Voice input needs Chrome, Edge or Safari. You can still type."); return; }
    setMicError("");
    // Talking over Claude interrupts it, like in a real conversation.
    if (sayRef.current) sayRef.current.finish(true);
    window.speechSynthesis?.cancel();
    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || "en-US";
    const state = { rec, finalText: "", interim: "", stopMode: null };
    recRef.current = state;
    rec.onresult = (ev) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) state.finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      state.interim = interim;
      setDraft((state.finalText + interim).trim());
    };
    rec.onerror = (ev) => {
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        setMicError("Microphone access is blocked. Allow it in the address bar, or type instead.");
        state.stopMode = "cancel";
      } else if (ev.error === "network") {
        setMicError("Speech recognition needs an internet connection. You can still type.");
        state.stopMode = "cancel";
      }
    };
    rec.onend = () => {
      // Chrome ends a session after a long silence; keep listening until the user stops.
      if (!state.stopMode) { try { rec.start(); return; } catch { /* fall through */ } }
      recRef.current = null;
      setRecording(false);
      const text = (state.finalText + " " + state.interim).trim();
      if (state.stopMode === "send" && text) {
        send({ type: "user_message", text, source: "voice" });
        setDraft("");
      } else if (state.stopMode === "cancel") setDraft("");
    };
    try { rec.start(); setRecording(true); } catch (err) { recRef.current = null; setMicError(String(err.message || err)); }
  };

  const stopTalk = (mode = "send") => {
    const st = recRef.current;
    if (!st) return;
    st.stopMode = mode;
    // Give the recognizer a moment to finalize the last words.
    setTimeout(() => { try { st.rec.stop(); } catch { /* already stopped */ } }, 350);
  };

  // Mic button: hold it to talk, or click once to start and again to send.
  const onMicDown = (e) => {
    e.preventDefault();
    if (recRef.current) { stopTalk("send"); pressRef.current = 0; return; }
    pressRef.current = Date.now();
    startTalk();
  };
  const onMicUp = () => {
    if (pressRef.current && Date.now() - pressRef.current > 450) stopTalk("send");
    pressRef.current = 0;
  };

  // Hold Space anywhere (except while typing) to talk.
  useEffect(() => {
    const typing = (el) => el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable);
    const down = (e) => {
      if (e.code === "Escape" && recRef.current) { stopTalk("cancel"); return; }
      if (e.code !== "Space" || typing(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) startTalk();
    };
    const up = (e) => {
      if (e.code !== "Space" || typing(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      stopTalk("send");
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    return () => { window.removeEventListener("keydown", down, true); window.removeEventListener("keyup", up, true); };
  });

  const submit = (e) => {
    e.preventDefault();
    const t = draft.trim();
    if (!t) return;
    send({ type: "user_message", text: t });
    setDraft("");
  };

  const onDraftChange = (e) => {
    setDraft(e.target.value);
    // Starting to type while Claude is talking counts as cutting in.
    if (sayRef.current) sayRef.current.finish(true);
  };

  const finish = () => {
    if (finishing) return;
    if (sayRef.current) sayRef.current.finish(true);
    window.speechSynthesis?.cancel();
    setFinishing(true);
    send({ type: "finish" });
  };

  const status = !connected
    ? { text: "Reconnecting to Claude…", cls: "off" }
    : finishing
      ? { text: "Claude is writing up the plan…", cls: "busy" }
    : planSent && !listening
      ? { text: "Plan sent to Claude", cls: "you" }
    : recording
      ? { text: "Listening to you…", cls: "rec" }
    : listening
      ? { text: "Your turn", cls: "you" }
      : drawing
        ? { text: "Claude is drawing…", cls: "busy" }
        : speaking
          ? { text: "Claude is talking…", cls: "busy" }
          : { text: "Claude is thinking…", cls: "think" };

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
        <label className="ctl" title="Read Claude's replies aloud with the browser's voice">
          <input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} /> Voice
        </label>
        <button
          className="finish"
          onClick={finish}
          disabled={!connected || finishing}
          title="End the session: Claude writes up the plan and hands it back to your Claude Code conversation"
        >
          {finishing ? "Writing plan…" : planSent ? "✓ Plan sent" : "✓ Finish & send plan"}
        </button>
      </header>
      {plan && (
        <div className="donewrap">
          <div className="done">
            <div className="donecheck">✓</div>
            <div className="donetitle">Plan sent to Claude</div>
            <div className="donesub">It's waiting in your Claude Code conversation. You can close this tab.</div>
            <button className="doneback" onClick={() => setPlan(null)}>Back to the board</button>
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
        <aside className="chat">
          <div className="messages">
            {messages.length === 0 && <div className="empty">Claude will say hello here. You can type at any time.</div>}
            {messages.map((m) => (
              <div key={m.key} className={`msg ${m.who}`}>
                <div className="who">{m.who === "user" ? "You" : "Claude"}</div>
                <div className="text">{m.text.slice(0, m.shown)}{m.shown < m.text.length && <span className="caret">▍</span>}</div>
              </div>
            ))}
            {connected && !listening && !speaking && !drawing && !planSent && messages.length > 0 && (
              <div className="msg claude thinking"><div className="text"><span>●</span><span>●</span><span>●</span></div></div>
            )}
            <div ref={chatEndRef} />
          </div>
          <form onSubmit={submit} className={recording ? "recording" : ""}>
            <div className="inputrow">
              <button
                type="button"
                className={`mic ${recording ? "on" : ""} ${listening && !recording ? "invite" : ""}`}
                onPointerDown={onMicDown}
                onPointerUp={onMicUp}
                onPointerLeave={onMicUp}
                title="Hold to talk, or click to start and click again to send"
                aria-label={recording ? "Stop and send" : "Talk"}
              >
                {recording ? "■" : "🎤"}
              </button>
              <textarea
                value={draft}
                onChange={onDraftChange}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    if (recRef.current) { e.preventDefault(); stopTalk("send"); } else submit(e);
                  }
                }}
                placeholder={recording ? "Listening… release to send" : listening ? "Your turn: hold Space to talk, or type and press Enter" : "Hold Space to talk, or type to cut in…"}
                rows={3}
                readOnly={recording}
              />
            </div>
            <div className="hint">
              {micError || (recording
                ? "Release Space (or click ■) to send · Esc to cancel"
                : "Hold Space or the 🎤 to talk · Enter sends typed text")}
            </div>
          </form>
        </aside>
      </main>
    </div>
  );
}
