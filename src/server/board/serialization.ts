import type { Direction } from "../../shared/types.js";
import type { BoardStateView, SerializedBoardState } from "./types.js";

export interface SerializableBoard extends BoardStateView {
  userElements: unknown[];
  reset: () => void;
  syncActiveDrawingMeta: () => void;
}

export function exportBoardState(board: SerializableBoard): SerializedBoardState {
  board.ensureMigrated();
  return {
    version: 1,
    direction: board.direction,
    root: board.root,
    activeDrawing: board.activeDrawing,
    drawings: [...board.drawings.values()],
    components: [...board.components.values()],
    edges: [...board.edges.values()],
    groups: [...board.groups.values()],
    notes: [...board.notes.values()],
    items: [...board.items.values()],
    marks: [...board.marks.values()],
    order: [...board.order.entries()],
    pinned: [...board.pinned.entries()],
    files: [...board.files.values()],
    userElements: board.userElements,
    userSummary: board.userSummary,
  };
}

export function importBoardState(board: SerializableBoard, state: SerializedBoardState): void {
  board.reset();
  const validDirs = new Set<Direction>(["LR", "TB", "RL", "BT"]);
  board.direction = validDirs.has(state.direction) ? state.direction : "LR";
  board.root = typeof state.root === "string" ? state.root : null;
  if (Array.isArray(state.drawings) && state.drawings.length > 0) {
    for (const d of state.drawings) {
      if (!d?.id) continue;
      board.drawings.set(d.id, {
        id: d.id,
        title: d.title || d.id,
        direction: validDirs.has(d.direction) ? d.direction : "LR",
        root: typeof d.root === "string" ? d.root : null,
        explicit: Boolean(d.explicit),
        createdAt: typeof d.createdAt === "number" ? d.createdAt : Date.now(),
        lastAdded: typeof d.lastAdded === "string" ? d.lastAdded : null,
      });
    }
    board.activeDrawing =
      typeof state.activeDrawing === "string" && board.drawings.has(state.activeDrawing)
        ? state.activeDrawing
        : [...board.drawings.keys()][0] || "main";
    board.syncActiveDrawingMeta();
  }
  for (const c of state.components || []) if (c?.id) board.components.set(c.id, c);
  for (const e of state.edges || []) if (e?.id) board.edges.set(e.id, e);
  for (const g of state.groups || []) if (g?.id) board.groups.set(g.id, g);
  for (const n of state.notes || []) if (n?.id) board.notes.set(n.id, n);
  for (const it of state.items || []) if (it?.id) board.items.set(it.id, it);
  for (const m of state.marks || []) if (m?.id) board.marks.set(m.id, m);
  for (const pair of state.order || []) {
    if (Array.isArray(pair) && pair[0] && (pair[1] === "front" || pair[1] === "back")) {
      board.order.set(pair[0], pair[1]);
    }
  }
  for (const pair of state.pinned || []) {
    if (Array.isArray(pair) && pair[0] && pair[1] && Number.isFinite(pair[1].x) && Number.isFinite(pair[1].y)) {
      board.pinned.set(pair[0], { x: pair[1].x, y: pair[1].y });
    }
  }
  for (const f of state.files || []) if (f?.id) board.files.set(f.id, f);
  board.userElements = Array.isArray(state.userElements) ? state.userElements : [];
  board.userSummary = Array.isArray(state.userSummary) ? state.userSummary : [];
  board.ensureMigrated(
    typeof state.title === "string" && state.title && state.title !== "Skiss" && state.title !== "Whiteboard"
      ? state.title
      : "Overview",
  );
  board.highlights.clear();
  board.lastLayout = null;
  board.rev = 1;
}
