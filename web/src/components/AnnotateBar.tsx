import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import { ANNOTATE_COLORS, type AnnotateTool } from "../annotate.js";

export interface AnnotateBarProps {
  annotating: boolean;
  hasSubmittedAnnotations: boolean;
  listening: boolean;
  annotateCount: number;
  annotateTool: AnnotateTool;
  annotateColor: string;
  annotatePrompt: string;
  setAnnotatePrompt: (v: string) => void;
  annotateSubmitting: boolean;
  recording: boolean;
  transcribing: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onApplyTool: (tool: AnnotateTool) => void;
  onApplyColor: (hex: string) => void;
  onClearActive: () => void;
  onCancel: () => void;
  onSubmit: () => void;
  onClearSubmitted: () => void;
  onMicDown: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onMicUp: () => void;
}

export function AnnotateBar({
  annotating,
  hasSubmittedAnnotations,
  listening,
  annotateCount,
  annotateTool,
  annotateColor,
  annotatePrompt,
  setAnnotatePrompt,
  annotateSubmitting,
  recording,
  transcribing,
  inputRef,
  onApplyTool,
  onApplyColor,
  onClearActive,
  onCancel,
  onSubmit,
  onClearSubmitted,
  onMicDown,
  onMicUp,
}: AnnotateBarProps) {
  return (
    <>
      {annotating && (
        <div className="annotate-bar" role="region" aria-label="Annotate mode toolbar">
          <div className="annotate-bar-top">
            <span className="annotate-badge">
              ✎ Annotate
              {annotateCount > 0 && <span className="annotate-count">{annotateCount} {annotateCount === 1 ? "mark" : "marks"}</span>}
            </span>
            <div className="annotate-tools" role="group" aria-label="Annotation tools">
              {([
                ["freedraw", "Pen"],
                ["arrow", "Arrow"],
                ["text", "Text"],
                ["eraser", "Eraser"],
              ] as const).map(([toolId, label]) => (
                <button
                  key={toolId}
                  type="button"
                  className={`annotate-tool ${annotateTool === toolId ? "active" : ""}`}
                  aria-pressed={annotateTool === toolId}
                  onClick={() => onApplyTool(toolId)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="annotate-colors" role="group" aria-label="Annotation colors">
              {ANNOTATE_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  className={`annotate-color ${annotateColor.toLowerCase() === c.hex.toLowerCase() ? "active" : ""}`}
                  style={{ backgroundColor: c.hex }}
                  aria-label={c.name}
                  aria-pressed={annotateColor.toLowerCase() === c.hex.toLowerCase()}
                  title={c.name}
                  onClick={() => onApplyColor(c.hex)}
                />
              ))}
            </div>
            <button
              type="button"
              className="annotate-clear"
              onClick={onClearActive}
              disabled={annotateCount === 0}
              title="Clear current markup strokes"
            >
              Clear
            </button>
          </div>
          <form
            className="annotate-bar-bottom"
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
          >
            <input
              ref={inputRef}
              type="text"
              className="annotate-prompt"
              value={transcribing ? (annotatePrompt || "Transcribing…") : annotatePrompt}
              onChange={(e) => setAnnotatePrompt(e.target.value)}
              placeholder="Optional note (e.g. 'make this async') — or just draw and hit Send"
              readOnly={recording || transcribing}
            />
            <button
              type="button"
              className={`annotate-mic ${recording ? "on" : ""}`}
              onPointerDown={onMicDown}
              onPointerUp={onMicUp}
              onPointerLeave={onMicUp}
              title="Hold to dictate note, or click to start and click again to finish"
              aria-label={recording ? "Stop dictation" : "Dictate note"}
            >
              {recording ? "■" : "🎤"}
            </button>
            <button
              type="button"
              className="annotate-cancel"
              onClick={onCancel}
              title="Discard markup and exit (Esc)"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="annotate-send"
              disabled={annotateSubmitting || (annotateCount === 0 && !annotatePrompt.trim())}
            >
              {annotateSubmitting ? "Sending…" : "Done & send"}
            </button>
          </form>
        </div>
      )}
      {!annotating && hasSubmittedAnnotations && listening && (
        <button
          type="button"
          className="clear-markup-pill"
          onClick={onClearSubmitted}
          title="Remove sent annotation markup from the canvas"
        >
          Clear markup ×
        </button>
      )}
    </>
  );
}
