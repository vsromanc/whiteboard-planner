import type { FormEvent } from "react";
import type { LayoutDrawing } from "../../../src/shared/types.js";

export interface DrawingsRailProps {
  open: boolean;
  drawings: LayoutDrawing[];
  viewedDrawingId: string | null;
  navHistory: string[];
  addingDrawing: boolean;
  setAddingDrawing: (v: boolean) => void;
  newDrawingDraft: string;
  setNewDrawingDraft: (v: string) => void;
  connected: boolean;
  sessionEnded: boolean;
  onToggle: () => void;
  onNavigate: (id: string | "all", opts?: { recordBack?: boolean }) => void;
  onGoBack: () => void;
  onSubmitNew: (e: FormEvent) => void;
}

export function DrawingsRail({
  open,
  drawings,
  viewedDrawingId,
  navHistory,
  addingDrawing,
  setAddingDrawing,
  newDrawingDraft,
  setNewDrawingDraft,
  connected,
  sessionEnded,
  onToggle,
  onNavigate,
  onGoBack,
  onSubmitNew,
}: DrawingsRailProps) {
  const backId = navHistory.length > 0 ? navHistory[navHistory.length - 1] : null;
  const backDrawing = backId ? drawings.find((d) => d.id === backId) : null;

  return (
    <aside className={`drawings-rail ${open ? "" : "closed"}`} aria-label="Board structure">
      <div className="drawings-head">
        <span className="drawings-title">Structure {drawings.length > 0 ? <span className="drawings-count">{drawings.length}</span> : null}</span>
        <div className="drawings-head-actions">
          {drawings.length > 1 && (
            <button
              type="button"
              className="drawings-fitall"
              onClick={() => onNavigate("all")}
              title="Zoom out to see all drawings side by side (Alt+0)"
            >
              ⊞ All
            </button>
          )}
          <button
            type="button"
            className="drawings-close"
            onClick={onToggle}
            title="Hide structure sidebar"
            aria-label="Hide structure sidebar"
          >
            ×
          </button>
        </div>
      </div>
      {backId && (
        <button type="button" className="drawing-back" onClick={onGoBack} title="Return to previous drawing">
          ← Back to {backDrawing?.title || backId}
        </button>
      )}
      <div className="drawings-list">
        {drawings.length === 0 ? (
          <div className="drawings-empty">Start drawing or add a side-by-side drawing below.</div>
        ) : (
          drawings.map((d, idx) => {
            const isViewed = viewedDrawingId ? d.id === viewedDrawingId : d.active;
            return (
              <div key={d.id} className={`drawing-entry ${isViewed ? "viewed" : ""}`}>
                <button
                  type="button"
                  className={`drawing-item ${isViewed ? "viewed" : ""} ${d.active ? "agent-active" : ""}`}
                  onClick={() => onNavigate(d.id, { recordBack: true })}
                  title={`Jump to "${d.title}"${idx < 9 ? ` (Alt+${idx + 1})` : ""}`}
                >
                  <span className="drawing-idx">{idx + 1}</span>
                  <span className="drawing-name">{d.title}</span>
                  {d.active && drawings.length > 1 && <span className="drawing-active-dot" title="Active drawing for assistant" />}
                  <span className="drawing-meta">{d.elementCount}</span>
                </button>
                {d.linkedTo && d.linkedTo.length > 0 && (
                  <div className="drawing-sublinks">
                    {d.linkedTo.map((tid) => {
                      const target = drawings.find((x) => x.id === tid);
                      return (
                        <button
                          key={tid}
                          type="button"
                          className="drawing-sublink"
                          onClick={() => onNavigate(tid, { recordBack: true })}
                          title={`Follow link to "${target?.title || tid}"`}
                        >
                          ↗ {target?.title || tid}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      <div className="drawings-footer">
        {addingDrawing ? (
          <form className="drawings-newform" onSubmit={onSubmitNew}>
            <input
              type="text"
              value={newDrawingDraft}
              onChange={(e) => setNewDrawingDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setAddingDrawing(false);
                  setNewDrawingDraft("");
                }
              }}
              placeholder="Drawing title…"
              autoFocus
            />
            <div className="drawings-newactions">
              <button type="submit" className="small" disabled={!newDrawingDraft.trim()}>Add</button>
              <button type="button" className="small link" onClick={() => { setAddingDrawing(false); setNewDrawingDraft(""); }}>Cancel</button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="drawings-addbtn"
            onClick={() => setAddingDrawing(true)}
            disabled={!connected || sessionEnded}
            title="Create a new independent side-by-side drawing"
          >
            + New drawing
          </button>
        )}
      </div>
    </aside>
  );
}
