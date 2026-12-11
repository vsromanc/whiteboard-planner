import type { Direction, LayoutEdge, LayoutNote, Point, Rect } from "../../shared/types.js";
import { noteSize } from "./catalog.js";
import { overlaps, placeRel, segHitsRect } from "./geometry.js";
import type { BoardNote, BoardStateView } from "./types.js";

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
