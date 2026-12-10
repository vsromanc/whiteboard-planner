import dagre, { type EdgeLabel } from "@dagrejs/dagre";
import type {
  BoardLayout,
  Direction,
  LayoutComponent,
  LayoutDrawing,
  LayoutEdge,
  LayoutGroup,
  LayoutItem,
  LayoutMark,
  LayoutNote,
  Point,
  Rect,
  Side,
  Size,
  ViewportInfo,
} from "../../shared/types.js";
import {
  IMPORTANCE,
  KINDS,
  componentSize,
  componentLabel,
  edgeLabelSize,
  formatEdgeLabel,
  itemSize,
  itemText,
  noteSize,
} from "./catalog.js";
import {
  boundsOf,
  centerOn,
  clipRect,
  overlaps,
  paddedRect,
  pairKey,
  placeRel,
  segHitsRect,
} from "./geometry.js";
import { foldHorizontalLayout } from "./layout-fold.js";
import { applyTreeLayout } from "./layout-tree.js";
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

const GROUP_PAD = { top: 52, right: 32, bottom: 32, left: 32 };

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
  return { width: 1100, height: 720, zoom: null, known: false };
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
  const crowded = fitZoom < 0.78;
  const tooWide = d.w > usableW / 0.78 && d.w > d.h * 1.6;
  const tooTall = d.h > usableH / 0.78 && d.h >= d.w * 0.9;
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

// The hub of the drawing: boxes marked core, or else the one box clearly
// more connected than any other.
export function coreIds(comps: BoardComponent[], edges: BoardEdge[]): string[] {
  const compIds = new Set(comps.map((c) => c.id));
  const explicit = comps.filter((c) => c.importance === "core").map((c) => c.id);
  if (explicit.length) return explicit;
  const deg = new Map<string, number>();
  for (const e of edges) {
    if (!compIds.has(e.from) || !compIds.has(e.to)) continue;
    for (const n of [e.from, e.to]) deg.set(n, (deg.get(n) || 0) + 1);
  }
  const ranked = [...deg].sort((a, b) => b[1] - a[1]);
  if (ranked.length && ranked[0][1] >= 3 && (ranked.length < 2 || ranked[0][1] > ranked[1][1])) return [ranked[0][0]];
  return [];
}

// Decide, once and for all, which side of each hub its leaf boxes sit on,
// so the hub ends up in the middle with its helpers around it instead of at
// one end of a long row. Decisions stick, so the drawing stays put as it
// grows. `links` are the layout edges as [from, to] node ids.
export function computeHubFlips(
  links: Array<[string, string]>,
  cores: Set<string>,
  sides: Map<string, "flip" | "keep">,
): Set<string> {
  const flips = new Set<string>(); // "a|b" pair keys whose edges are laid out reversed
  const nbrs = new Map<string, Set<string>>();
  for (const [a, b] of links) {
    if (a === b) continue;
    if (!nbrs.has(a)) nbrs.set(a, new Set());
    if (!nbrs.has(b)) nbrs.set(b, new Set());
    nbrs.get(a)!.add(b);
    nbrs.get(b)!.add(a);
  }
  for (const c of cores) {
    const around = [...(nbrs.get(c) || [])];
    const natural = (n: string): "out" | "in" => {
      let out = 0;
      let inn = 0;
      for (const [a, b] of links) {
        if (a === c && b === n) out++;
        if (a === n && b === c) inn++;
      }
      return out >= inn ? "out" : "in";
    };
    const sideOf = (n: string): "out" | "in" => {
      const s = natural(n);
      return sides.get(`${c}|${n}`) === "flip" ? (s === "out" ? "in" : "out") : s;
    };
    for (const n of around) {
      const key = `${c}|${n}`;
      if (sides.has(key) || (nbrs.get(n)?.size ?? 0) !== 1) continue;
      let out = 0;
      let inn = 0;
      for (const m of around) {
        if (m === n) continue;
        const counted = sides.has(`${c}|${m}`) || (nbrs.get(m)?.size ?? 0) > 1;
        if (counted) sideOf(m) === "out" ? out++ : inn++;
      }
      const s = natural(n);
      const same = s === "out" ? out : inn;
      const other = s === "out" ? inn : out;
      sides.set(key, same - other >= 3 ? "flip" : "keep");
    }
    for (const n of around) {
      if (sides.get(`${c}|${n}`) !== "flip") continue;
      // A flipped box may have grown its own branch since. Flip the whole
      // branch with it so it keeps growing away from the hub, as long as
      // the branch hangs off the hub only through this box.
      const branch = new Set([n]);
      const queue = [n];
      let tied = false;
      while (queue.length && !tied) {
        const x = queue.shift()!;
        for (const y of nbrs.get(x) || []) {
          if (y === c) {
            if (x !== n) tied = true;
            continue;
          }
          if (!branch.has(y)) {
            branch.add(y);
            queue.push(y);
          }
        }
      }
      if (tied || branch.size > 12) continue;
      flips.add(pairKey(c, n));
      for (const [a, b] of links) if (branch.has(a) && branch.has(b)) flips.add(pairKey(a, b));
    }
  }
  return flips;
}

// A note goes right next to what it talks about, in the first free spot
// around it, the way you'd scribble beside a box rather than in a corner.
export function placeNotes(
  board: BoardStateView,
  {
    direction,
    drawingNotes,
    rects,
    edges,
    frames,
    groupOf,
    anchorRect,
  }: {
    direction: Direction;
    drawingNotes: BoardNote[];
    rects: Map<string, Rect>;
    edges: LayoutEdge[];
    frames: Map<string, Rect>;
    groupOf: (id: string) => string | undefined;
    anchorRect: (id: string) => Rect | null;
  },
): LayoutNote[] {
  const placed: Rect[] = [];
  const boxes: Rect[] = [...rects.values()];
  const labels: Rect[] = edges.filter((e): e is LayoutEdge & { labelBox: Rect } => Boolean(e.labelBox)).map((e) => e.labelBox);
  const segs: Array<[Point, Point]> = [];
  for (const e of edges) {
    if (!e.points) continue;
    for (let i = 1; i < e.points.length; i++) segs.push([e.points[i - 1], e.points[i]]);
  }
  const gap = 30;
  const preferBelow = !(direction === "TB" || direction === "BT");
  const out: LayoutNote[] = [];

  for (const n of drawingNotes) {
    const { w, h } = noteSize(n.text);
    const t = rects.get(n.target) || frames.get(n.target) || anchorRect(n.target);
    if (!t) continue;
    if (n.place) {
      const ar = anchorRect(n.place.anchor) || t;
      const r = placeRel(ar, n.place, w, h, [...boxes, ...placed]);
      const spot: Rect = { x: Math.round(r.x), y: Math.round(r.y), w, h };
      placed.push(spot);
      boxes.push(spot);
      out.push({ ...n, ...spot });
      continue;
    }
    const ownGroup = board.components.has(n.target) || board.items.has(n.target) ? groupOf(n.target) : n.target;
    const own = ownGroup ? frames.get(ownGroup) : undefined;
    const members = new Set(ownGroup ? (board.groups.get(ownGroup)?.members || []) : []);
    // A note on a box inside a frame stretches the frame; don't let that
    // stretch swallow boxes that aren't in the group.
    const stretchHits = (r: Rect): boolean => {
      if (!own) return false;
      const x1 = Math.min(own.x, r.x - 16);
      const y1 = Math.min(own.y, r.y - 16);
      const f: Rect = { x: x1, y: y1, w: Math.max(own.x + own.w, r.x + r.w + 16) - x1, h: Math.max(own.y + own.h, r.y + r.h + 16) - y1 };
      return (
        [...rects].some(([id, c]) => !members.has(id) && overlaps(f, c, 8) && !overlaps(own, c, 0)) ||
        [...frames].some(([gid, g]) => gid !== ownGroup && overlaps(f, g, 8))
      );
    };
    const blocked = (r: Rect): boolean =>
      boxes.some((b) => overlaps(r, b, 22)) ||
      labels.some((b) => overlaps(r, b, 6)) ||
      placed.some((b) => overlaps(r, b, 12)) ||
      [...frames].some(([gid, f]) => gid !== ownGroup && overlaps(r, f, 10)) ||
      segs.some(([p, q]) => segHitsRect(p, q, { x: r.x - 6, y: r.y - 6, w: r.w + 12, h: r.h + 12 })) ||
      stretchHits(r);
    const cx = t.x + t.w / 2;
    const cy = t.y + t.h / 2;
    const spots = (d: number): Point[] => {
      const below: Point[] = [[cx - w / 2, t.y + t.h + d], [t.x, t.y + t.h + d], [t.x + t.w - w, t.y + t.h + d]];
      const above: Point[] = [[cx - w / 2, t.y - h - d], [t.x, t.y - h - d], [t.x + t.w - w, t.y - h - d]];
      const right: Point[] = [[t.x + t.w + d, cy - h / 2], [t.x + t.w + d, t.y], [t.x + t.w + d, t.y + t.h - h]];
      const left: Point[] = [[t.x - w - d, cy - h / 2], [t.x - w - d, t.y], [t.x - w - d, t.y + t.h - h]];
      return preferBelow ? [...below, ...above, ...right, ...left] : [...right, ...left, ...below, ...above];
    };
    let spot: Rect | null = null;
    for (let k = 0; k < 8 && !spot; k++) {
      for (const [x, y] of spots(gap + k * 36)) {
        const r: Rect = { x: Math.round(x), y: Math.round(y), w, h };
        if (!blocked(r)) {
          spot = r;
          break;
        }
      }
    }
    if (!spot) spot = { x: Math.round(cx - w / 2), y: Math.round(t.y + t.h + gap), w, h };
    placed.push(spot);
    boxes.push(spot);
    out.push({ ...n, ...spot });
  }
  return out;
}

function layoutDrawing(
  board: BoardStateView,
  {
    drawing,
    comps,
    items,
    edges: drawingEdges,
    groups: drawingGroups,
    notes: drawingNotes,
  }: {
    drawing: BoardDrawing;
    comps: BoardComponent[];
    items: BoardItem[];
    edges: BoardEdge[];
    groups: BoardGroup[];
    notes: BoardNote[];
  },
): {
  components: LayoutComponent[];
  edges: LayoutEdge[];
  groups: LayoutGroup[];
  notes: LayoutNote[];
  items: LayoutItem[];
  rects: Map<string, Rect>;
  frames: Map<string, Rect>;
  noteRects: Map<string, Rect>;
} {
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
  g.setGraph({ rankdir: dir, nodesep: 68, edgesep: 32, ranksep: 72, marginx: 24, marginy: 24 });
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
  // "near" hints for things without any connection.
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
      foldHorizontalLayout(g, { dir, drawingEdges, drawingGroups, routed, viewport: effectiveViewport(board.viewport) });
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
  const DRAWING_GAP = 140;
  const PAD_X = 32;
  const PAD_TOP = 36;
  const PAD_BOTTOM = 32;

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

    const local = layoutDrawing(board, { drawing: d, comps, items, edges: drawingEdges, groups: drawingGroups, notes: drawingNotes });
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
          x: contentBounds.x - PAD_X + dx,
          y: contentBounds.y - PAD_TOP + dy,
          w: contentBounds.w + PAD_X * 2,
          h: contentBounds.h + PAD_TOP + PAD_BOTTOM,
        };
      } else {
        frame = { x: 0, y: 0, w: 460, h: 300 };
      }
    } else if (contentBounds) {
      const frameW = Math.max(360, Math.round(contentBounds.w + PAD_X * 2));
      const frameH = Math.max(240, Math.round(contentBounds.h + PAD_TOP + PAD_BOTTOM));
      dx = Math.round(cursorX + PAD_X - contentBounds.x);
      dy = Math.round(PAD_TOP - contentBounds.y);
      frame = { x: cursorX, y: 0, w: frameW, h: frameH };
      cursorX += frameW + DRAWING_GAP;
    } else {
      const frameW = 460;
      const frameH = 300;
      dx = cursorX + PAD_X;
      dy = PAD_TOP;
      frame = { x: cursorX, y: 0, w: frameW, h: frameH };
      cursorX += frameW + DRAWING_GAP;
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
      const m = link ? /^#drawing:([a-z0-9-]+)$/i.exec(link) : null;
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
