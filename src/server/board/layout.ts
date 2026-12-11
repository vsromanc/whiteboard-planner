import { DRAWING_LINK_RE, MIN_READABLE_ZOOM } from "../../shared/constants.js";
import type {
  BoardLayout,
  LayoutComponent,
  LayoutDrawing,
  LayoutEdge,
  LayoutGroup,
  LayoutItem,
  LayoutMark,
  LayoutNote,
  Point,
  Rect,
  ViewportInfo,
} from "../../shared/types.js";
import { DEFAULT_VIEWPORT, DRAWING_GAP, DRAWING_PAD, EMPTY_FRAME_SIZE, MIN_FRAME_SIZE } from "../constants.js";
import { boundsOf } from "./geometry.js";
import { layoutDrawing } from "./layout-drawing.js";
import { computeHubFlips, coreIds } from "./layout-tree.js";
import type { BoardEdge, BoardStateView } from "./types.js";

export { computeHubFlips, coreIds };

export function effectiveViewport(viewport: ViewportInfo | null): { width: number; height: number; zoom: number | null; known: boolean } {
  if (
    viewport &&
    Number.isFinite(viewport.width) &&
    Number.isFinite(viewport.height) &&
    viewport.width >= 300 &&
    viewport.height >= 200
  ) {
    return {
      width: Math.round(viewport.width),
      height: Math.round(viewport.height),
      zoom: Number.isFinite(viewport.zoom) ? viewport.zoom : null,
      known: true,
    };
  }
  return { ...DEFAULT_VIEWPORT };
}

export function computeViewportReport(board: BoardStateView, drawingId?: string): {
  drawingId: string;
  drawingW: number;
  drawingH: number;
  viewportW: number;
  viewportH: number;
  viewportKnown: boolean;
  currentZoom: number | null;
  fitZoom: number;
  crowded: boolean;
  tooWide: boolean;
  tooTall: boolean;
  elementCount: number;
} | null {
  const L = board.lastLayout || board.layout();
  const targetId = drawingId || board.activeDrawing;
  const d = L.drawings.find((x) => x.id === targetId) || L.drawings[0];
  if (!d || d.elementCount === 0) return null;
  const vp = effectiveViewport(board.viewport);
  const usableW = Math.max(320, vp.width - 72);
  const usableH = Math.max(240, vp.height - 124);
  const fitZoom = Math.min(1, usableW / Math.max(1, d.w), usableH / Math.max(1, d.h));
  const crowded = fitZoom < MIN_READABLE_ZOOM;
  const tooWide = d.w > usableW / MIN_READABLE_ZOOM && d.w > d.h * 1.6;
  const tooTall = d.h > usableH / MIN_READABLE_ZOOM && d.h >= d.w * 0.9;
  return {
    drawingId: d.id,
    drawingW: Math.round(d.w),
    drawingH: Math.round(d.h),
    viewportW: vp.width,
    viewportH: vp.height,
    viewportKnown: vp.known,
    currentZoom: vp.zoom,
    fitZoom,
    crowded,
    tooWide,
    tooTall,
    elementCount: d.elementCount,
  };
}

export function computeBoardLayout(board: BoardStateView): BoardLayout {
  board.ensureMigrated();
  const prevWorldCompPos = new Map<string, { x: number; y: number }>();
  for (const c of board.lastLayout?.components || []) {
    prevWorldCompPos.set(c.id, { x: c.x, y: c.y });
  }
  board.drawingOrigins.clear();

  if (board.drawings.size === 0 && board.components.size === 0 && board.items.size === 0) {
    board.lastLayout = {
      rev: ++board.rev,
      direction: board.direction,
      root: board.root,
      activeDrawing: board.activeDrawing,
      drawings: [],
      components: [],
      edges: [],
      groups: [],
      notes: [],
      items: [],
      marks: [],
      order: Object.fromEntries(board.order),
      files: [...board.files.values()],
    };
    return board.lastLayout;
  }

  const drawingsList = [...board.drawings.values()];
  if (!drawingsList.some((d) => d.id === board.activeDrawing) && drawingsList.length > 0) {
    board.activeDrawing = drawingsList[0]!.id;
  }
  const showFrames = drawingsList.length > 1 || drawingsList.some((d) => d.explicit);
  const vp = effectiveViewport(board.viewport);

  const allComponents: LayoutComponent[] = [];
  const allEdges: LayoutEdge[] = [];
  const allGroups: LayoutGroup[] = [];
  const allNotes: LayoutNote[] = [];
  const allItems: LayoutItem[] = [];
  const layoutDrawings: LayoutDrawing[] = [];
  const worldRects = new Map<string, Rect>();
  const worldFrames = new Map<string, Rect>();
  const worldNoteRects = new Map<string, Rect>();
  const crossEdges: BoardEdge[] = [];

  for (const e of board.edges.values()) {
    const df = board.drawingOf(e.from);
    const dt = board.drawingOf(e.to);
    if (df && dt && df !== dt) crossEdges.push(e);
  }

  let cursorX = 0;
  for (const d of drawingsList) {
    const comps = [...board.components.values()].filter((c) => (c.drawing || board.activeDrawing) === d.id);
    const items = [...board.items.values()].filter((it) => (it.drawing || board.activeDrawing) === d.id);
    const itemAndCompIds = new Set([...comps.map((c) => c.id), ...items.map((i) => i.id)]);
    const drawingNotes = [...board.notes.values()].filter((n) => board.drawingOf(n.target) === d.id);
    const noteIds = new Set(drawingNotes.map((n) => n.id));
    const drawingGroups = [...board.groups.values()].filter((g) => g.members.some((m) => itemAndCompIds.has(m)));
    const drawingEdges = [...board.edges.values()].filter((e) => {
      const df = board.drawingOf(e.from);
      const dt = board.drawingOf(e.to);
      return (df === d.id && dt === d.id) || ((itemAndCompIds.has(e.from) || noteIds.has(e.from)) && (itemAndCompIds.has(e.to) || noteIds.has(e.to)));
    });

    const local = layoutDrawing(board, {
      drawing: d,
      comps,
      items,
      edges: drawingEdges,
      groups: drawingGroups,
      notes: drawingNotes,
      viewport: vp,
    });
    const boundsList: Rect[] = [
      ...local.components.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h })),
      ...local.items.map((i) => ({ x: i.x, y: i.y, w: i.w, h: i.h })),
      ...local.groups.map((g) => ({ x: g.x, y: g.y, w: g.w, h: g.h })),
      ...local.notes.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h })),
    ];
    for (const e of local.edges) {
      if (e.labelBox) boundsList.push(e.labelBox);
      for (const [px, py] of e.points || []) boundsList.push({ x: px, y: py, w: 1, h: 1 });
    }
    const contentBounds = boundsOf(boundsList);

    let dx = 0;
    let dy = 0;
    let frame: Rect;
    if (!showFrames) {
      if (contentBounds) {
        const hasPinned =
          comps.some((c) => board.pinned.has(c.id)) ||
          items.some((it) => board.pinned.has(it.id));
        if (!hasPinned) {
          const anchor =
            local.components.find((c) => c.core && prevWorldCompPos.has(c.id)) ||
            local.components.find((c) => prevWorldCompPos.has(c.id));
          if (anchor) {
            const prevPos = prevWorldCompPos.get(anchor.id)!;
            dx = Math.round(prevPos.x - anchor.x);
            dy = Math.round(prevPos.y - anchor.y);
          }
        }
        frame = {
          x: contentBounds.x - DRAWING_PAD.x + dx,
          y: contentBounds.y - DRAWING_PAD.top + dy,
          w: contentBounds.w + DRAWING_PAD.x * 2,
          h: contentBounds.h + DRAWING_PAD.top + DRAWING_PAD.bottom,
        };
      } else {
        frame = { x: 0, y: 0, ...EMPTY_FRAME_SIZE };
      }
    } else if (contentBounds) {
      const frameW = Math.max(MIN_FRAME_SIZE.w, Math.round(contentBounds.w + DRAWING_PAD.x * 2));
      const frameH = Math.max(MIN_FRAME_SIZE.h, Math.round(contentBounds.h + DRAWING_PAD.top + DRAWING_PAD.bottom));
      dx = Math.round(cursorX + DRAWING_PAD.x - contentBounds.x);
      dy = Math.round(DRAWING_PAD.top - contentBounds.y);
      frame = { x: cursorX, y: 0, w: frameW, h: frameH };
      cursorX += frameW + DRAWING_GAP;
    } else {
      dx = cursorX + DRAWING_PAD.x;
      dy = DRAWING_PAD.top;
      frame = { x: cursorX, y: 0, ...EMPTY_FRAME_SIZE };
      cursorX += EMPTY_FRAME_SIZE.w + DRAWING_GAP;
    }

    board.drawingOrigins.set(d.id, { x: dx, y: dy });

    for (const c of local.components) {
      const shifted = { ...c, x: c.x + dx, y: c.y + dy };
      allComponents.push(shifted);
      worldRects.set(shifted.id, { x: shifted.x, y: shifted.y, w: shifted.w, h: shifted.h });
    }
    for (const it of local.items) {
      const shifted = { ...it, x: it.x + dx, y: it.y + dy };
      allItems.push(shifted);
      worldRects.set(shifted.id, { x: shifted.x, y: shifted.y, w: shifted.w, h: shifted.h });
    }
    for (const g of local.groups) {
      const shifted = { ...g, x: g.x + dx, y: g.y + dy };
      allGroups.push(shifted);
      worldFrames.set(shifted.id, { x: shifted.x, y: shifted.y, w: shifted.w, h: shifted.h });
    }
    for (const n of local.notes) {
      const shifted = { ...n, x: n.x + dx, y: n.y + dy };
      allNotes.push(shifted);
      worldNoteRects.set(shifted.id, { x: shifted.x, y: shifted.y, w: shifted.w, h: shifted.h });
    }
    for (const e of local.edges) {
      allEdges.push({
        ...e,
        ...(e.points ? { points: e.points.map(([px, py]): Point => [px + dx, py + dy]) } : {}),
        ...(e.labelBox ? { labelBox: { ...e.labelBox, x: e.labelBox.x + dx, y: e.labelBox.y + dy } } : {}),
      });
    }

    const linkedTo = new Set<string>();
    for (const x of [...comps, ...items, ...drawingGroups, ...drawingEdges]) {
      const link = x.look?.link?.trim();
      const m = link ? DRAWING_LINK_RE.exec(link) : null;
      if (m) {
        const target = board.resolveDrawing(m[1]);
        if (target && target.id !== d.id) linkedTo.add(target.id);
      }
    }

    layoutDrawings.push({
      id: d.id,
      title: d.title,
      direction: d.direction,
      root: d.root,
      x: frame.x,
      y: frame.y,
      w: frame.w,
      h: frame.h,
      elementCount: comps.length + items.length,
      active: d.id === board.activeDrawing,
      explicit: d.explicit,
      ...(linkedTo.size ? { linkedTo: [...linkedTo] } : {}),
    });
  }

  for (const e of crossEdges) allEdges.push({ ...e });

  const worldAnchorRect = (id: string): Rect | null =>
    worldRects.get(id) || worldFrames.get(id) || worldNoteRects.get(id) || null;

  const marks: LayoutMark[] = [...board.marks.values()]
    .map((m) => {
      const r = worldAnchorRect(m.target);
      return r ? { ...m, x: r.x, y: r.y, w: r.w, h: r.h } : null;
    })
    .filter((m): m is LayoutMark => Boolean(m));

  const activeD = board.drawings.get(board.activeDrawing);
  if (activeD) {
    board.direction = activeD.direction;
    board.root = activeD.root;
  }

  board.lastLayout = {
    rev: ++board.rev,
    direction: board.direction,
    root: board.root,
    activeDrawing: board.activeDrawing,
    drawings: layoutDrawings,
    components: allComponents,
    edges: allEdges,
    groups: allGroups,
    notes: allNotes,
    items: allItems,
    marks,
    order: Object.fromEntries(board.order),
    files: [...board.files.values()],
  };
  return board.lastLayout;
}
