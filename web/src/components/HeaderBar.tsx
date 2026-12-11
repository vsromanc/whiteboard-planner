import { PROVIDER_NAMES } from "../canvasUtils.js";
import type { ResolvedTheme } from "../constants.js";
import type { TtsMode } from "../../../src/shared/types.js";

export interface HeaderBarProps {
  title: string;
  host: string;
  hostProduct: string;
  status: { text: string; cls: string };
  drawingsOpen: boolean;
  drawingCount: number;
  annotating: boolean;
  annotateCount: number;
  annotatePrompt: string;
  annotateSubmitting: boolean;
  tts: TtsMode;
  speed: number;
  staleServer: boolean;
  connected: boolean;
  finishing: boolean;
  cancelled: boolean;
  sessionEnded: boolean;
  planSent: boolean;
  onToggleDrawings: () => void;
  onEnterAnnotate: () => void;
  onCancelAnnotate: () => void;
  onSubmitAnnotate: () => void;
  onOpenSettings: () => void;
  resolvedTheme: ResolvedTheme;
  onToggleTheme: () => void;
  onCancel: () => void;
  onOpenFinish: () => void;
}

export function HeaderBar({
  title,
  host,
  hostProduct,
  status,
  drawingsOpen,
  drawingCount,
  annotating,
  annotateCount,
  annotatePrompt,
  annotateSubmitting,
  tts,
  speed,
  staleServer,
  connected,
  finishing,
  cancelled,
  sessionEnded,
  planSent,
  onToggleDrawings,
  onEnterAnnotate,
  onCancelAnnotate,
  onSubmitAnnotate,
  onOpenSettings,
  resolvedTheme,
  onToggleTheme,
  onCancel,
  onOpenFinish,
}: HeaderBarProps) {
  return (
    <header>
      <button
        type="button"
        className={`drawingsbtn ${drawingsOpen ? "on" : ""}`}
        onClick={onToggleDrawings}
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
        {drawingCount > 1 && <span className="drawingsbtn-count">{drawingCount}</span>}
      </button>
      <div className="title">{title}</div>
      <div className={`status ${status.cls}`}><span className="dot" />{status.text}</div>
      {annotating ? (
        annotateCount > 0 || annotatePrompt.trim() ? (
          <button
            type="button"
            className="annotatebtn send"
            onClick={onSubmitAnnotate}
            disabled={annotateSubmitting}
            title="Send annotated markup to the assistant (Cmd/Ctrl+Enter)"
          >
            ✓ Send markup
          </button>
        ) : (
          <button
            type="button"
            className="annotatebtn on"
            onClick={onCancelAnnotate}
            title="Exit annotate mode (Esc)"
          >
            ✕ Exit annotate
          </button>
        )
      ) : (
        <button
          type="button"
          className="annotatebtn"
          onClick={onEnterAnnotate}
          disabled={!connected || finishing || cancelled || sessionEnded}
          title="Draw hand-drawn feedback on the board with an optional prompt (Alt+A)"
        >
          ✎ Annotate
        </button>
      )}
      <button
        type="button"
        className="themebtn"
        onClick={onToggleTheme}
        aria-label={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        title={resolvedTheme === "dark" ? "Switch to light mode (Shift+Alt+D)" : "Switch to dark mode (Shift+Alt+D)"}
      >
        {resolvedTheme === "dark" ? (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="8" cy="8" r="3" />
            <line x1="8" y1="1.5" x2="8" y2="3" />
            <line x1="8" y1="13" x2="8" y2="14.5" />
            <line x1="1.5" y1="8" x2="3" y2="8" />
            <line x1="13" y1="8" x2="14.5" y2="8" />
            <line x1="3.4" y1="3.4" x2="4.5" y2="4.5" />
            <line x1="11.5" y1="11.5" x2="12.6" y2="12.6" />
            <line x1="12.6" y1="3.4" x2="11.5" y2="4.5" />
            <line x1="4.5" y1="11.5" x2="3.4" y2="12.6" />
          </svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M13.5 9.8A5.5 5.5 0 0 1 6.2 2.5a5.5 5.5 0 1 0 7.3 7.3Z" />
          </svg>
        )}
      </button>
      <button
        className={`settingsbtn ${staleServer ? "warn" : ""}`}
        data-voice={tts}
        onClick={onOpenSettings}
        title={`Settings — Voice: ${PROVIDER_NAMES[tts]} · Speed: ${speed === 0.5 ? "slow" : speed === 2 ? "fast" : "normal"}`}
      >
        ⚙ Settings{tts === "off" ? <span className="settingsbtn-badge" aria-label="Voice muted">🔇</span> : null}{staleServer ? " ⚠" : ""}
      </button>
      <button
        className="cancelbtn"
        onClick={onCancel}
        disabled={!connected || finishing || cancelled}
        title={`Cancel without saving a plan and go back to your ${hostProduct} conversation`}
      >
        Cancel
      </button>
      <button
        className="finish"
        onClick={onOpenFinish}
        disabled={!connected || finishing || cancelled}
        title={`Finish the session and tell ${host} what to do with this drawing`}
      >
        {finishing ? "Finishing…" : planSent ? "✓ Sent" : "✓ Done"}
      </button>
    </header>
  );
}
