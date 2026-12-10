import type { RecentBoard, TtsMode } from "../../../src/shared/types.js";
import { TEMPLATES, fmtAgo } from "../canvasUtils.js";

export interface StartStripProps {
  visible: boolean;
  recentBoards: RecentBoard[];
  resumeMenuOpen: boolean;
  setResumeMenuOpen: (fn: (open: boolean) => boolean) => void;
  tts: TtsMode;
  onDismiss: () => void;
  onResumeBoard: (id: string) => void;
  onStartPrompt: (prompt: string) => void;
  onToggleMute: () => void;
}

export function StartStrip({
  visible,
  recentBoards,
  resumeMenuOpen,
  setResumeMenuOpen,
  tts,
  onDismiss,
  onResumeBoard,
  onStartPrompt,
  onToggleMute,
}: StartStripProps) {
  if (!visible) return null;

  return (
    <div className="startstrip" role="region" aria-label="Quick start options">
      <div className="startstrip-head">
        <span>Quick start — or hold Space, type, or draw</span>
        <button
          type="button"
          className="startstrip-close"
          onClick={onDismiss}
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
              onClick={() => onResumeBoard(recentBoards[0].id)}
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
                    onClick={() => onResumeBoard(b.id)}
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
          onClick={() => onStartPrompt("Map out this codebase on the board first — take a quick look at the project and sketch the current architecture.")}
        >
          🗺 Map this repo
        </button>
        {TEMPLATES.map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            className="startchip"
            onClick={() => onStartPrompt(tpl.prompt)}
          >
            {tpl.icon} {tpl.label}
          </button>
        ))}
        <button
          type="button"
          className={`startchip ${tts === "off" ? "active" : ""}`}
          onClick={onToggleMute}
          aria-pressed={tts === "off"}
          title={tts === "off" ? "Unmute assistant voice" : "Mute assistant voice (captions only)"}
        >
          {tts === "off" ? "🔇 Voice off" : "🔊 Mute voice"}
        </button>
      </div>
    </div>
  );
}
