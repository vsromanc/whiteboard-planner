import type { NormalizedPlace, Point, Rect } from "../../shared/types.js";

export const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

export const overlaps = (a: Rect, b: Rect, pad = 0): boolean =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

export function boundsOf(rects: readonly Rect[]): Rect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    if (!Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.w) || !Number.isFinite(r.h)) continue;
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function paddedRect(r: Rect, pad: { top: number; right: number; bottom: number; left: number }): Rect {
  return {
    x: r.x - pad.left,
    y: r.y - pad.top,
    w: r.w + pad.left + pad.right,
    h: r.h + pad.top + pad.bottom,
  };
}

export function segHitsRect([x1, y1]: Point, [x2, y2]: Point, r: Rect): boolean {
  // Liang-Barsky clip of the segment against the rectangle.
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const checks: Array<[number, number]> = [
    [-dx, x1 - r.x],
    [dx, r.x + r.w - x1],
    [-dy, y1 - r.y],
    [dy, r.y + r.h - y1],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return true;
}

// Make the label point the exact middle vertex of the polyline, so the
// arrow's label (which Excalidraw puts on the middle vertex) sits where the
// layout made room for it.
export function centerOn(points: Point[], label: { x: number; y: number } | null): Point[] {
  if (!label || points.length < 2) return points;
  let best = 0;
  let bd = Infinity;
  points.forEach(([x, y], i) => {
    const d = Math.hypot(x - label.x, y - label.y);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  let a: Point[];
  let b: Point[];
  if (bd < 2 && best > 0 && best < points.length - 1) {
    a = points.slice(0, best + 1);
    b = points.slice(best);
  } else {
    // No vertex at the label: put one at the middle of the polyline.
    const mid: Point = [label.x, label.y];
    let si = 0;
    let sd = Infinity;
    for (let i = 1; i < points.length; i++) {
      const d = Math.hypot((points[i][0] + points[i - 1][0]) / 2 - mid[0], (points[i][1] + points[i - 1][1]) / 2 - mid[1]);
      if (d < sd) {
        sd = d;
        si = i;
      }
    }
    a = [...points.slice(0, si), mid];
    b = [mid, ...points.slice(si)];
  }
  const pad = (arr: Point[]): void => {
    // Split the longest segment in half.
    let li = 1;
    let ld = -1;
    for (let i = 1; i < arr.length; i++) {
      const d = Math.hypot(arr[i][0] - arr[i - 1][0], arr[i][1] - arr[i - 1][1]);
      if (d > ld) {
        ld = d;
        li = i;
      }
    }
    const m: Point = [(arr[li][0] + arr[li - 1][0]) / 2, (arr[li][1] + arr[li - 1][1]) / 2];
    arr.splice(li, 0, m);
  };
  while (a.length < b.length) pad(a);
  while (b.length < a.length) pad(b);
  return [...a, ...b.slice(1)];
}

// Where a w x h thing goes on a side of an anchor rectangle: right next to
// it, sliding further out until it is clear of everything else.
export function placeRel(a: Rect, place: NormalizedPlace, w: number, h: number, obstacles: Rect[]): { x: number; y: number } {
  const side = place.side || "below";
  const gap = place.gap ?? 28;
  const al = place.align;
  const ax = al === "start" ? a.x : al === "end" ? a.x + a.w - w : a.x + a.w / 2 - w / 2;
  const ay = al === "start" ? a.y : al === "end" ? a.y + a.h - h : a.y + a.h / 2 - h / 2;
  if (side === "over" || side === "inside") {
    const y = side === "inside" ? Math.max(a.y + 8, a.y + a.h - h - 10) : a.y + a.h / 2 - h / 2;
    return { x: a.x + a.w / 2 - w / 2, y };
  }
  const at = (d: number): { x: number; y: number } =>
    side === "below" ? { x: ax, y: a.y + a.h + d } :
    side === "above" ? { x: ax, y: a.y - h - d } :
    side === "right" ? { x: a.x + a.w + d, y: ay } :
    { x: a.x - w - d, y: ay };
  for (let k = 0; k < 20; k++) {
    const r: Rect = { ...at(gap + k * 24), w, h };
    if (!obstacles.some((o) => overlaps(r, o, 16) && !overlaps(o, a, -1))) return r;
  }
  return at(gap);
}

// Point where the line from the rectangle's centre towards p leaves it.
export function clipRect(r: Rect, p: Point): Point {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const dx = p[0] - cx;
  const dy = p[1] - cy;
  if (!dx && !dy) return [Math.round(cx), Math.round(cy)];
  const sx = dx ? (r.w / 2 + 4) / Math.abs(dx) : Infinity;
  const sy = dy ? (r.h / 2 + 4) / Math.abs(dy) : Infinity;
  const k = Math.min(sx, sy, 1);
  return [Math.round(cx + dx * k), Math.round(cy + dy * k)];
}
