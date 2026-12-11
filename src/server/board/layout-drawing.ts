import dagre, { type EdgeLabel } from "@dagrejs/dagre";
import type {
  Direction,
  LayoutComponent,
  LayoutEdge,
  LayoutGroup,
  LayoutItem,
  LayoutNote,
  Point,
  Rect,
  Side,
  Size,
} from "../../shared/types.js";
import { DAGRE_GRAPH_DEFAULTS, GROUP_PAD } from "../constants.js";
import {
  IMPORTANCE,
  KINDS,
  componentLabel,
  componentSize,
  edgeLabelSize,
  formatEdgeLabel,
  itemSize,
  itemText,
} from "./catalog.js";
import { boundsOf, centerOn, clipRect, paddedRect, pairKey, placeRel } from "./geometry.js";
import { foldHorizontalLayout } from "./layout-fold.js";
import { placeNotes } from "./layout-notes.js";
import { applyTreeLayout, computeHubFlips, coreIds } from "./layout-tree.js";
import type {
  BlockLayout,
  BoardComponent,
  BoardDrawing,
  BoardEdge,
  BoardGroup,
  BoardItem,
  BoardNote,
  BoardStateView,
} from "./types.js";

type DagreEdgeData = EdgeLabel & {
  elbow?: boolean;
  x?: number;
  y?: number;
  points?: Array<{ x: number; y: number }>;
};

export interface SingleDrawingLayout {
  components: LayoutComponent[];
  edges: LayoutEdge[];
  groups: LayoutGroup[];
  notes: LayoutNote[];
  items: LayoutItem[];
  rects: Map<string, Rect>;
  frames: Map<string, Rect>;
  noteRects: Map<string, Rect>;
}

export function layoutDrawing(
  board: BoardStateView,
  {
    drawing,
    comps,
    items,
    edges: drawingEdges,
    groups: drawingGroups,
    notes: drawingNotes,
    viewport,
  }: {
    drawing: BoardDrawing;
    comps: BoardComponent[];
    items: BoardItem[];
    edges: BoardEdge[];
    groups: BoardGroup[];
    notes: BoardNote[];
    viewport: { width: number; height: number };
  },
): SingleDrawingLayout {
  const dir = drawing.direction || "LR";
  const attachSides = new Set<Side>(["below", "above", "left", "right"]);
  const compIds = new Set(comps.map((c) => c.id));
  const itemIds = new Set(items.map((it) => it.id));
  const groupIds = new Set(drawingGroups.map((g) => g.id));
  const noteIds = new Set(drawingNotes.map((n) => n.id));
  const edgeById = new Map(drawingEdges.map((e) => [e.id, e]));
  const inDrawing = (id: string): boolean => compIds.has(id) || itemIds.has(id) || groupIds.has(id) || noteIds.has(id) || edgeById.has(id);

  const attachedTo = (it: BoardItem): string | null =>
    it.type !== "raw" && it.place && attachSides.has(it.place.side) && compIds.has(it.place.anchor) && !board.pinned.has(it.id)
      ? it.place.anchor
      : null;
  const freeItem = (it: BoardItem): boolean =>
    it.type !== "raw" &&
    !board.pinned.has(it.id) &&
    (!it.place || (it.place.side === "inside" && groupIds.has(it.place.anchor)));
  const movedComp = (c: BoardComponent): boolean => Boolean(c.place && inDrawing(c.place.anchor) && c.place.anchor !== c.id);

  const sizes = new Map<string, Size>();
  for (const c of comps) sizes.set(c.id, componentSize(c));
  for (const it of items) sizes.set(it.id, itemSize(it));

  const nodeOf = (id: string): string | null => {
    if (compIds.has(id)) return movedComp(board.components.get(id)!) ? null : id;
    const it = board.items.get(id);
    if (!it || !itemIds.has(id)) return null;
    if (freeItem(it)) return id;
    const a = attachedTo(it);
    if (a && !movedComp(board.components.get(a)!)) return a;
    return null;
  };

  const cores = new Set(coreIds(comps, drawingEdges));
  const links: Array<[string, string]> = [];
  for (const e of drawingEdges) {
    const a = nodeOf(e.from);
    const b = nodeOf(e.to);
    if (!a || !b || a === b) continue;
    links.push([a, b]);
  }
  const depth = new Map<string, number>();
  const root = drawing.root ? nodeOf(drawing.root) : null;
  if (root) {
    depth.set(root, 0);
    const queue = [root];
    while (queue.length) {
      const x = queue.shift()!;
      for (const [a, b] of links) {
        const y = a === x ? b : b === x ? a : null;
        if (y && !depth.has(y)) {
          depth.set(y, depth.get(x)! + 1);
          queue.push(y);
        }
      }
    }
  }
  const flowMode = !root && (dir === "LR" || dir === "RL");
  const flips = flowMode ? computeHubFlips(links, cores, board.sides) : new Set<string>();
  const reversed = (a: string, b: string): boolean =>
    root && depth.has(a) && depth.has(b) ? depth.get(a)! > depth.get(b)! : flips.has(pairKey(a, b));

  const busy = new Map<string, Set<"in" | "out">>();
  for (const [a, b] of links) {
    const [v, w] = reversed(a, b) ? [b, a] : [a, b];
    if (!busy.has(v)) busy.set(v, new Set());
    if (!busy.has(w)) busy.set(w, new Set());
    busy.get(v)!.add("out");
    busy.get(w)!.add("in");
  }
  const vertical = dir === "TB" || dir === "BT";
  const flowSide: Record<Direction, { in: Side; out: Side }> = {
    LR: { in: "left", out: "right" },
    RL: { in: "right", out: "left" },
    TB: { in: "above", out: "below" },
    BT: { in: "below", out: "above" },
  };
  const crossSide: Side = vertical ? "right" : "below";
  const sideFor = (compId: string, side: Side): Side => {
    const b = busy.get(compId);
    const fs = flowSide[dir];
    if (b && ((side === fs.in && b.has("in")) || (side === fs.out && b.has("out")))) return crossSide;
    return side;
  };

  // Blocks: a box plus whatever is stacked on its sides.
  const blocks = new Map<string, BlockLayout>();
  for (const c of comps) {
    const { w, h } = sizes.get(c.id)!;
    const parts = new Map<string, { rx: number; ry: number }>();
    let minX = 0;
    let minY = 0;
    let maxX = w;
    let maxY = h;
    const stack = { below: h, above: 0, right: w, left: 0 };
    for (const it of items) {
      if (attachedTo(it) !== c.id || !it.place) continue;
      const s = sizes.get(it.id)!;
      const gap = it.place.gap ?? 24;
      const al = it.place.align;
      const side = sideFor(c.id, it.place.side);
      const alongX = al === "start" ? 0 : al === "end" ? w - s.w : (w - s.w) / 2;
      const alongY = al === "start" ? 0 : al === "end" ? h - s.h : (h - s.h) / 2;
      let rx: number;
      let ry: number;
      if (side === "below") { rx = alongX; ry = stack.below + gap; stack.below = ry + s.h; }
      else if (side === "above") { rx = alongX; ry = stack.above - gap - s.h; stack.above = ry; }
      else if (side === "right") { rx = stack.right + gap; ry = vertical ? 0 : alongY; stack.right = rx + s.w; }
      else { rx = stack.left - gap - s.w; ry = vertical ? 0 : alongY; stack.left = rx; }
      parts.set(it.id, { rx: Math.round(rx), ry: Math.round(ry) });
      minX = Math.min(minX, rx);
      minY = Math.min(minY, ry);
      maxX = Math.max(maxX, rx + s.w);
      maxY = Math.max(maxY, ry + s.h);
    }
    if (!root && vertical) { const e = Math.max(-minX, maxX - w); minX = -e; maxX = w + e; }
    else if (!root) { const e = Math.max(-minY, maxY - h); minY = -e; maxY = h + e; }
    blocks.set(c.id, { w: maxX - minX, h: maxY - minY, ox: -minX, oy: -minY, parts });
  }

  const g = new dagre.graphlib.Graph({ compound: true, multigraph: true });
  g.setGraph({ rankdir: dir, ...DAGRE_GRAPH_DEFAULTS });
  g.setDefaultEdgeLabel(() => ({}));
  for (const c of comps) if (!movedComp(c)) g.setNode(c.id, { width: blocks.get(c.id)!.w, height: blocks.get(c.id)!.h });
  for (const it of items) if (freeItem(it)) g.setNode(it.id, { width: sizes.get(it.id)!.w, height: sizes.get(it.id)!.h });
  for (const grp of drawingGroups) {
    const ms = grp.members.filter((m) => g.hasNode(m));
    if (!ms.length) continue;
    g.setNode(`grp:${grp.id}`, { label: grp.label, paddingTop: 56, paddingLeft: 36, paddingRight: 36, paddingBottom: 36 });
    for (const m of ms) g.setParent(m, `grp:${grp.id}`);
  }
  for (const it of items) {
    if (freeItem(it) && it.place?.side === "inside" && g.hasNode(`grp:${it.place.anchor}`)) g.setParent(it.id, `grp:${it.place.anchor}`);
  }

  const routed = new Map<string, [string, string]>();
  for (const e of drawingEdges) {
    const a = nodeOf(e.from);
    const b = nodeOf(e.to);
    if (!a || !b || a === b) continue;
    const rev = reversed(a, b);
    const { w, h } = edgeLabelSize(formatEdgeLabel(e.label));
    const weight = cores.has(a) || cores.has(b) ? 3 : 2;
    const [v, wv] = rev ? [b, a] : [a, b];
    g.setEdge(v, wv, { weight, minlen: 1, width: w, height: h, labelpos: "c" }, e.id);
    routed.set(e.id, [v, wv]);
  }
  const connected = new Set<string>();
  for (const [a, b] of links) { connected.add(a); connected.add(b); }
  for (const x of [...comps, ...items]) {
    if (!g.hasNode(x.id) || connected.has(x.id) || !x.near) continue;
    const n = nodeOf(x.near);
    if (n && n !== x.id && g.hasNode(n)) g.setEdge(n, x.id, { weight: 1, minlen: 1 }, `near-${x.id}`);
  }

  if (root) applyTreeLayout(g, { direction: dir, root, links, reversed, blocks, sizes, routed, nodeOf, edges: drawingEdges });
  else if (g.nodeCount() > 0) {
    dagre.layout(g);
    const hasCustomPlaced =
      comps.some((c) => movedComp(c) || board.pinned.has(c.id)) ||
      items.some((it) => freeItem(it) && board.pinned.has(it.id));
    if (!hasCustomPlaced && (dir === "LR" || dir === "RL")) {
      foldHorizontalLayout(g, { dir, drawingEdges, drawingGroups, routed, viewport });
    }
  }

  const rects = new Map<string, Rect>();
  const blockRects = new Map<string, Rect>();
  const placeBlock = (c: BoardComponent, bx: number, by: number): void => {
    const b = blocks.get(c.id)!;
    const { w, h } = sizes.get(c.id)!;
    const cx = bx + b.ox;
    const cy = by + b.oy;
    rects.set(c.id, { x: Math.round(cx), y: Math.round(cy), w, h });
    blockRects.set(c.id, { x: Math.round(bx), y: Math.round(by), w: b.w, h: b.h });
    for (const [iid, p] of b.parts) {
      const s = sizes.get(iid)!;
      rects.set(iid, { x: Math.round(cx + p.rx), y: Math.round(cy + p.ry), w: s.w, h: s.h });
    }
  };
  for (const c of comps) {
    if (!g.hasNode(c.id)) continue;
    const n = g.node(c.id);
    placeBlock(c, n.x - n.width / 2, n.y - n.height / 2);
  }
  for (const it of items) {
    if (!g.hasNode(it.id)) continue;
    const n = g.node(it.id);
    rects.set(it.id, { x: Math.round(n.x - n.width / 2), y: Math.round(n.y - n.height / 2), w: Math.round(n.width), h: Math.round(n.height) });
  }

  for (const c of comps) {
    const pin = board.pinned.get(c.id);
    const r = rects.get(c.id);
    if (!pin || !r) continue;
    const b = blockRects.get(c.id)!;
    placeBlock(c, b.x + pin.x - r.x, b.y + pin.y - r.y);
  }

  const edgeRoutes = new Map<string, { pts: Point[]; label: { x: number; y: number } | null; elbow: boolean }>();
  for (const e of drawingEdges) {
    const r = routed.get(e.id);
    if (!r || board.pinned.has(e.from) || board.pinned.has(e.to)) continue;
    const ge = g.edge({ v: r[0], w: r[1], name: e.id }) as DagreEdgeData | undefined;
    if (!ge?.points) continue;
    let pts: Point[] = ge.points.map((p) => [Math.round(p.x), Math.round(p.y)]);
    const na = g.node(nodeOf(e.from)!);
    const d0 = Math.hypot(pts[0][0] - na.x, pts[0][1] - na.y);
    const d1 = Math.hypot(pts[pts.length - 1][0] - na.x, pts[pts.length - 1][1] - na.y);
    if (d1 < d0) pts.reverse();
    const formattedLbl = formatEdgeLabel(e.label);
    const label = formattedLbl && ge.x != null && ge.y != null ? { x: Math.round(ge.x), y: Math.round(ge.y) } : null;
    pts = centerOn(pts, label);
    edgeRoutes.set(e.id, { pts, label, elbow: !!ge.elbow });
  }

  const obstacles = (self?: string): Rect[] => [...rects].filter(([id]) => id !== self).map(([, r]) => r);
  const pending: Array<{ kind: "comp"; x: BoardComponent } | { kind: "item"; x: BoardItem }> = [];
  for (const c of comps) if (movedComp(c)) pending.push({ kind: "comp", x: c });
  for (const it of items) if (!rects.has(it.id) && it.type !== "raw") pending.push({ kind: "item", x: it });

  const frameRect = (gid: string): Rect | null => {
    const grp = board.groups.get(gid);
    if (!grp || !groupIds.has(gid)) return null;
    const b = boundsOf(grp.members.map((m) => blockRects.get(m) || rects.get(m)).filter((m): m is Rect => Boolean(m)));
    return b ? paddedRect(b, GROUP_PAD) : null;
  };
  const noteRects = new Map<string, Rect>();
  const edgeLabelRect = (id: string): Rect | null => {
    const r = edgeRoutes.get(id);
    if (r?.label) {
      const s = edgeLabelSize(formatEdgeLabel(edgeById.get(id)?.label));
      return { x: r.label.x - s.w / 2, y: r.label.y - s.h / 2, w: s.w, h: s.h };
    }
    const e = edgeById.get(id);
    if (!e) return null;
    const a = rects.get(e.from);
    const b = rects.get(e.to);
    if (!a || !b) return null;
    return { x: (a.x + a.w / 2 + b.x + b.w / 2) / 2 - 10, y: (a.y + a.h / 2 + b.y + b.h / 2) / 2 - 10, w: 20, h: 20 };
  };
  const anchorRect = (id: string): Rect | null =>
    rects.get(id) || (groupIds.has(id) ? frameRect(id) : null) || noteRects.get(id) || edgeLabelRect(id);

  for (let pass = 0; pass < 6 && pending.length; pass++) {
    for (let i = 0; i < pending.length; i++) {
      const p = pending[i];
      if (p.kind === "item" && rects.has(p.x.id)) { pending.splice(i--, 1); continue; }
      const pin = board.pinned.get(p.x.id);
      const place = p.x.place;
      const ar = place ? anchorRect(place.anchor) : null;
      if (place && !ar && !pin) continue;
      if (p.kind === "comp") {
        const b = blocks.get(p.x.id)!;
        const own = new Set([p.x.id, ...b.parts.keys()]);
        const r = pin
          ? { x: pin.x - b.ox, y: pin.y - b.oy }
          : placeRel(ar!, place!, b.w, b.h, [...rects].filter(([id]) => !own.has(id)).map(([, v]) => v));
        placeBlock(p.x, r.x, r.y);
      } else {
        const s = sizes.get(p.x.id)!;
        let r: { x: number; y: number };
        if (pin) r = { x: pin.x, y: pin.y };
        else if (ar && place) r = placeRel(ar, place, s.w, s.h, obstacles(p.x.id));
        else {
          const all = obstacles();
          const maxX = all.length ? Math.max(...all.map((o) => o.x + o.w)) : 40;
          const minY = all.length ? Math.min(...all.map((o) => o.y)) : 40;
          r = { x: maxX + 60, y: minY };
        }
        rects.set(p.x.id, { x: Math.round(r.x), y: Math.round(r.y), w: s.w, h: s.h });
      }
      pending.splice(i--, 1);
    }
  }
  for (const it of items) {
    if (it.type !== "raw") continue;
    const s = sizes.get(it.id)!;
    const ar = it.anchor ? anchorRect(it.anchor) : null;
    const pin = board.pinned.get(it.id);
    rects.set(it.id, { x: pin ? pin.x : (ar ? ar.x : 0), y: pin ? pin.y : (ar ? ar.y : 0), w: s.w, h: s.h });
  }

  const components: LayoutComponent[] = comps
    .filter((c) => rects.has(c.id))
    .map((c) => {
      const imp = IMPORTANCE[c.importance] || IMPORTANCE.normal;
      return {
        ...c,
        ...rects.get(c.id)!,
        drawing: drawing.id,
        label: componentLabel(c),
        core: cores.has(c.id),
        fontSize: imp.font,
        strokeWidth: imp.stroke,
        style: KINDS[c.kind],
        highlight: board.highlights.has(c.id),
      };
    });

  const edges: LayoutEdge[] = drawingEdges.map((e) => {
    const route = edgeRoutes.get(e.id);
    const a = rects.get(e.from);
    const b = rects.get(e.to);
    if (!route || !a || !b) return { ...e };
    const pts: Point[] = route.pts.map((p) => [p[0], p[1]]);
    if (pts.length >= 2) {
      pts[0] = clipRect(a, pts[1]);
      pts[pts.length - 1] = clipRect(b, pts[pts.length - 2]);
    }
    const label = route.label;
    const formattedLbl = formatEdgeLabel(e.label);
    return {
      ...e,
      ...(formattedLbl !== undefined ? { label: formattedLbl } : {}),
      points: pts,
      elbow: route.elbow,
      labelBox: label ? (({ w, h }) => ({ x: label.x - w / 2, y: label.y - h / 2, w, h }))(edgeLabelSize(formattedLbl)) : null,
    };
  });

  const liveGroups = drawingGroups.filter((grp) => grp.members.some((m) => rects.has(m)));
  const groupOfAny = (id: string): boolean => drawingGroups.some((gItem) => gItem.members.includes(id));
  const tagAlong = (gid: string): Set<string> => {
    const inside = new Set(board.groups.get(gid)!.members);
    let grew = true;
    while (grew) {
      grew = false;
      for (const it of items) {
        if (inside.has(it.id) || !it.place || (it.place.side === "inside" && it.place.anchor === gid)) continue;
        if (inside.has(it.place.anchor) && !groupOfAny(it.id)) { inside.add(it.id); grew = true; }
      }
    }
    return inside;
  };
  const frames = new Map<string, Rect>(
    liveGroups.map((grp) => {
      const ms = [...tagAlong(grp.id)].map((m) => blockRects.get(m) || rects.get(m)).filter((m): m is Rect => Boolean(m));
      for (const it of items) if (it.place?.side === "inside" && it.place.anchor === grp.id && rects.has(it.id)) ms.push(rects.get(it.id)!);
      return [grp.id, paddedRect(boundsOf(ms)!, GROUP_PAD)];
    }),
  );
  const groupOf = (id: string): string | undefined => liveGroups.find((grp) => grp.members.includes(id))?.id;

  const notes = placeNotes(board, { direction: dir, drawingNotes, rects, edges, frames, groupOf, anchorRect });
  for (const n of notes) noteRects.set(n.id, n);

  for (const grp of liveGroups) {
    const f = frames.get(grp.id)!;
    for (const n of notes) {
      if (!grp.members.includes(n.target)) continue;
      const x2 = Math.max(f.x + f.w, n.x + n.w + 16);
      const y2 = Math.max(f.y + f.h, n.y + n.h + 16);
      f.x = Math.min(f.x, n.x - 16);
      f.y = Math.min(f.y, n.y - 16);
      f.w = x2 - f.x;
      f.h = y2 - f.y;
    }
  }
  const groups: LayoutGroup[] = liveGroups.map((grp) => ({ ...grp, ...frames.get(grp.id)!, drawing: drawing.id, highlight: board.highlights.has(grp.id) }));

  const outItems: LayoutItem[] = items
    .filter((it) => rects.has(it.id))
    .map((it) => ({
      ...it,
      ...rects.get(it.id)!,
      drawing: drawing.id,
      content: itemText(it),
      highlight: board.highlights.has(it.id),
    }));

  return { components, edges, groups, notes, items: outItems, rects, frames, noteRects };
}
