import type { MetricsSnapshot, TtsMode } from "../../../src/shared/types.js";
import { PROVIDER_NAMES, fmtMs } from "../canvasUtils.js";
import { THEME_OPTIONS, type ThemePreference } from "../constants.js";
import { browserVoices } from "../voice.js";

export interface SettingsModalProps {
  open: boolean;
  tab: "general" | "timing";
  setTab: (t: "general" | "timing") => void;
  onClose: () => void;
  themePreference: ThemePreference;
  onSetThemePreference: (t: ThemePreference) => void;
  host: string;
  speed: number;
  setSpeed: (s: number) => void;
  tts: TtsMode;
  ttsPick: TtsMode;
  setTtsPick: (v: TtsMode) => void;
  voiceName: string;
  setVoiceName: (v: string) => void;
  onPreview: () => void;
  metrics: MetricsSnapshot | null;
  metricsCopied: boolean;
  onCopyMetrics: () => void;
}

export function SettingsModal({
  open,
  tab,
  setTab,
  onClose,
  themePreference,
  onSetThemePreference,
  host,
  speed,
  setSpeed,
  tts,
  ttsPick,
  setTtsPick,
  voiceName,
  setVoiceName,
  onPreview,
  metrics,
  metricsCopied,
  onCopyMetrics,
}: SettingsModalProps) {
  if (!open) return null;

  const bVoices = browserVoices();
  const metricTurns = (metrics?.turns || []).filter((t) => t.turn > 0 || t.steps?.length > 0);
  const lastUserTurn = [...metricTurns].reverse().find((t) => t.turn > 0);

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="settings-modal" role="dialog" aria-modal="true" aria-label="Settings">
        <div className="modal-header">
          <span className="modal-title">Settings</span>
          <div className="modal-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "general"}
              className={`modal-tab ${tab === "general" ? "active" : ""}`}
              onClick={() => setTab("general")}
            >
              Settings
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "timing"}
              className={`modal-tab ${tab === "timing" ? "active" : ""}`}
              onClick={() => setTab("timing")}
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
            onClick={onClose}
            aria-label="Close settings"
            title="Close (Esc)"
          >
            ×
          </button>
        </div>
        <div className="modal-body">
          {tab === "general" ? (
            <>
              <div className="settings-section">
                <div className="settings-section-title">Appearance</div>
                <div className="vrow">
                  <label>Theme</label>
                  <div className="speed-segment" role="group" aria-label="Appearance">
                    {THEME_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={themePreference === opt.id ? "active" : ""}
                        aria-pressed={themePreference === opt.id}
                        onClick={() => onSetThemePreference(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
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
                  <select value={ttsPick} onChange={(e) => setTtsPick(e.target.value as TtsMode)}>
                    <option value="browser">Browser voice (free)</option>
                    <option value="off">Off, captions only</option>
                  </select>
                  <button className="small" onClick={onPreview} disabled={tts === "off"}>Play</button>
                </div>
                {tts === "browser" && bVoices.length > 0 && (
                  <div className="vrow">
                    <label>Voice</label>
                    <select value={voiceName.replace(/^browser:/, "")} onChange={(e) => setVoiceName(`browser:${e.target.value}`)}>
                      <option value="">Most natural one</option>
                      {bVoices.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
                    </select>
                  </div>
                )}
              </div>
              <div className="vnote">Voice runs locally in your browser — no API keys required.</div>
            </>
          ) : (
            <>
              <div className="mhead">
                <span className="mpath" title={metrics?.logFile || ""}>
                  {metrics?.logFile ? `Log: ${metrics.logFile}` : "Step-by-step timing breakdown"}
                </span>
                <div className="mhead-actions">
                  <button className="small" onClick={onCopyMetrics} disabled={!metrics}>{metricsCopied ? "Copied ✓" : "Copy JSON"}</button>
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
            Voice: {PROVIDER_NAMES[tts]} · Speed: {speed === 0.5 ? "Slow" : speed === 2 ? "Fast" : "Normal"} ·{" "}
            <a href="/THIRD_PARTY_LICENSES.txt" target="_blank" rel="noreferrer">Open source licenses</a>
          </span>
          <button type="button" className="modal-done" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
