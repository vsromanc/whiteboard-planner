import type { RefObject } from "react";
import { FINISH_PRESETS, type FinishPresetId } from "../finish.js";
import type { PlanState } from "../canvasUtils.js";

export interface FinishModalProps {
  open: boolean;
  host: string;
  hostProduct: string;
  title: string;
  drawingCount: number;
  finishing: boolean;
  instruction: string;
  setInstruction: (v: string) => void;
  preset: FinishPresetId | null;
  onClearPreset: () => void;
  onPickPreset: (p: FinishPresetId) => void;
  onClose: () => void;
  onConfirm: () => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}

export function FinishModal({
  open,
  host,
  hostProduct,
  title,
  drawingCount,
  finishing,
  instruction,
  setInstruction,
  preset,
  onClearPreset,
  onPickPreset,
  onClose,
  onConfirm,
  textareaRef,
}: FinishModalProps) {
  if (!open) return null;
  return (
    <div
      className="modal-backdrop"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="finish-modal" role="dialog" aria-modal="true" aria-label="Finish whiteboard session">
        <div className="modal-header">
          <span className="modal-title">Finish session</span>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="Close finish modal"
            title="Close (Esc)"
          >
            ×
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onConfirm();
          }}
        >
          <div className="modal-body">
            <label className="finish-label" htmlFor="finish-instruction">
              What should {host} do with {drawingCount > 1 ? "these drawings" : "this drawing"}?
            </label>
            <textarea
              id="finish-instruction"
              ref={textareaRef}
              className="finish-textarea"
              rows={4}
              value={instruction}
              onChange={(e) => {
                setInstruction(e.target.value);
                onClearPreset();
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  onConfirm();
                }
              }}
              placeholder={`e.g. Create a plan for ${title !== "Skiss" ? title : "this feature"} based on this drawing.`}
            />
            <div className="finish-presets" role="group" aria-label="Suggested actions">
              {FINISH_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`finish-preset ${preset === p.id ? "active" : ""}`}
                  onClick={() => onPickPreset(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="vnote">
              Review or update the instruction before handing the board back to {hostProduct}.
            </div>
          </div>
          <div className="modal-footer">
            <span className="modal-summary">⌘↵ / Ctrl+Enter to send</span>
            <div className="finish-actions">
              <button type="button" className="cancelbtn" onClick={onClose}>
                Keep drawing
              </button>
              <button
                type="submit"
                className="finish finish-confirm"
                disabled={!instruction.trim() || finishing}
              >
                Send to {host}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export function SessionOverlays({
  plan,
  cancelledOverlay,
  host,
  hostProduct,
  onClearPlan,
  onDismissCancelled,
}: {
  plan: PlanState | null;
  cancelledOverlay: boolean;
  host: string;
  hostProduct: string;
  onClearPlan: () => void;
  onDismissCancelled: () => void;
}) {
  return (
    <>
      {plan && (
        <div className="donewrap">
          <div className="done">
            <div className="donecheck">✓</div>
            <div className="donetitle">Handed off to {host}</div>
            <div className="donesub">Your board and instructions are waiting in your {hostProduct} conversation. You can close this tab.</div>
            <button className="doneback" onClick={onClearPlan}>Back to the board</button>
          </div>
        </div>
      )}
      {cancelledOverlay && !plan && (
        <div className="donewrap">
          <div className="done">
            <div className="donecheck cancelicon">←</div>
            <div className="donetitle">Back to {hostProduct}</div>
            <div className="donesub">Whiteboard closed without saving a plan. You can continue your conversation there and close this tab.</div>
            <button className="doneback" onClick={onDismissCancelled}>Stay on the board</button>
          </div>
        </div>
      )}
    </>
  );
}
