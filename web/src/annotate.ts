import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BoardLayout, Point, Rect } from "../../src/shared/types.js";

export type AnnotateTool = "freedraw" | "arrow" | "text" | "eraser";

export const ANNOTATE_COLORS = [
  { name: "red", hex: "#e03131" },
  { name: "orange", hex: "#e8590c" },
  { name: "blue", hex: "#1971c2" },
  { name: "green", hex: "#2f9e44" },
] as const;

export const DEFAULT_ANNOTATE_COLOR = "#e03131";

export interface AnnotationSummary {
  items: string[];
  targets: string[];
  drawingIds: string[];
}

const COLOR_NAMES: Record<string, string> = Object.fromEntries(
  ANNOTATE_COLORS.map((c) => [c.hex.toLowerCase(), c.name]),
);

const TARGET_WB_KINDS = new Set(["component", "item", "group", "note", "edge"]);

export function colorNameOf(hex: string | undefined): string {
  if (!hex) return "marked";
  const lower = hex.trim().toLowerCase();
  return COLOR_NAMES[lower] || lower || "marked";
}

function hasPoints(el: ExcalidrawElement): el is ExcalidrawElement & { points: readonly (readonly [number, number])[] } {
  return (
    (el.type === "freedraw" || el.type === "arrow" || el.type === "line") &&
    "points" in el &&
    Array.isArray((el as { points?: unknown }).points) &&
    ((el as { points: readonly unknown[] }).points.length > 0)
  );
}

export function elementWorldBounds(el: ExcalidrawElement): Rect {
  if (hasPoints(el)) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of el.points) {
      const wx = el.x + pt[0];
      const wy = el.y + pt[1];
      if (wx < minX) minX = wx;
      if (wy < minY) minY = wy;
      if (wx > maxX) maxX = wx;
      if (wy > maxY) maxY = wy;
    }
    return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
  }
  const x1 = Math.min(el.x, el.x + el.width);
  const x2 = Math.max(el.x, el.x + el.width);
  const y1 = Math.min(el.y, el.y + el.height);
  const y2 = Math.max(el.y, el.y + el.height);
  return { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) };
}

function expandRect(r: Rect, pad: number): Rect {
  return { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
}

function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}

function rectContains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

function pointInRect(p: Point, r: Rect): boolean {
  return p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.y && p[1] <= r.y + r.h;
}

function distToRect(p: Point, r: Rect): number {
  const dx = p[0] < r.x ? r.x - p[0] : p[0] > r.x + r.w ? p[0] - (r.x + r.w) : 0;
  const dy = p[1] < r.y ? r.y - p[1] : p[1] > r.y + r.h ? p[1] - (r.y + r.h) : 0;
  return Math.hypot(dx, dy);
}

function rectDistance(a: Rect, b: Rect): number {
  const dx = a.x + a.w < b.x ? b.x - (a.x + a.w) : b.x + b.w < a.x ? a.x - (b.x + b.w) : 0;
  const dy = a.y + a.h < b.y ? b.y - (a.y + a.h) : b.y + b.h < a.y ? a.y - (b.y + b.h) : 0;
  return Math.hypot(dx, dy);
}

function relativeSide(subject: Rect, target: Rect): string {
  const scx = subject.x + subject.w / 2;
  const scy = subject.y + subject.h / 2;
  const tcx = target.x + target.w / 2;
  const tcy = target.y + target.h / 2;
  const dx = scx - tcx;
  const dy = scy - tcy;
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? "left of" : "right of";
  return dy < 0 ? "above" : "below";
}

interface BoardTarget {
  id: string;
  wb: string;
  label: string;
  bounds: Rect;
}

function formatTargetRef(t: BoardTarget): string {
  const cleanLabel = t.label.replace(/\s+/g, " ").trim();
  if (!cleanLabel || cleanLabel.toLowerCase() === t.id.toLowerCase()) return t.id;
  return `${t.id} ("${cleanLabel}")`;
}

function buildLayoutLabelMap(layout: BoardLayout | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!layout) return map;
  for (const c of layout.components) map.set(`component:${c.id}`, c.label);
  for (const it of layout.items || []) map.set(`item:${it.id}`, it.content || it.text || it.title || it.id);
  for (const g of layout.groups || []) map.set(`group:${g.id}`, g.label);
  for (const n of layout.notes || []) map.set(`note:${n.id}`, n.text);
  for (const e of layout.edges || []) map.set(`edge:${e.id}`, e.label || `${e.from} -> ${e.to}`);
  return map;
}

function boundTextOf(el: ExcalidrawElement, byId: Map<string, ExcalidrawElement>): string {
  const bound = (el.boundElements || []).find((b) => b.type === "text");
  const txt = bound ? byId.get(bound.id) : undefined;
  return txt && txt.type === "text" ? txt.text.trim() : "";
}

function collectTargets(
  allElements: readonly ExcalidrawElement[],
  byId: Map<string, ExcalidrawElement>,
  layout: BoardLayout | null,
): BoardTarget[] {
  const layoutLabels = buildLayoutLabelMap(layout);
  const targets: BoardTarget[] = [];
  for (const el of allElements) {
    if (el.isDeleted || typeof el.id !== "string" || !el.id.startsWith("wb:")) continue;
    const wb = el.customData?.wb as string | undefined;
    const key = el.customData?.key as string | undefined;
    if (!wb || !key || !TARGET_WB_KINDS.has(wb)) continue;
    if (el.type === "text" && el.containerId) continue;
    const label = boundTextOf(el, byId) || layoutLabels.get(`${wb}:${key}`) || key;
    targets.push({
      id: key,
      wb,
      label,
      bounds: elementWorldBounds(el),
    });
  }
  return targets;
}

function findSpatialRelation(
  ab: Rect,
  targets: readonly BoardTarget[],
): { text: string; refs: BoardTarget[] } | null {
  const inner = targets.filter((t) => t.wb !== "group");
  const groups = targets.filter((t) => t.wb === "group");

  const check = (pool: readonly BoardTarget[]): { text: string; refs: BoardTarget[] } | null => {
    const expandedAnn = expandRect(ab, 16);
    const enclosed = pool.filter((t) => rectContains(expandedAnn, t.bounds));
    if (enclosed.length > 0) {
      return {
        text: `enclosing ${enclosed.map(formatTargetRef).join(", ")}`,
        refs: enclosed,
      };
    }
    const overlapping = pool.filter((t) => rectsIntersect(ab, expandRect(t.bounds, 8)));
    if (overlapping.length > 0) {
      return {
        text: `overlapping ${overlapping.map(formatTargetRef).join(", ")}`,
        refs: overlapping,
      };
    }
    let best: BoardTarget | null = null;
    let bestDist = 350;
    for (const t of pool) {
      const d = rectDistance(ab, t.bounds);
      if (d < bestDist) {
        bestDist = d;
        best = t;
      }
    }
    if (best) {
      return {
        text: `${relativeSide(ab, best.bounds)} ${formatTargetRef(best)}`,
        refs: [best],
      };
    }
    return null;
  };

  return check(inner) || check(groups);
}

function findPointTarget(pt: Point, targets: readonly BoardTarget[]): BoardTarget | null {
  const pool = targets.filter((t) => t.wb !== "group");
  const fallback = targets.filter((t) => t.wb === "group");
  const search = (list: readonly BoardTarget[]): BoardTarget | null => {
    for (const t of list) {
      if (pointInRect(pt, expandRect(t.bounds, 12))) return t;
    }
    let best: BoardTarget | null = null;
    let bestD = 140;
    for (const t of list) {
      const d = distToRect(pt, t.bounds);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  };
  return search(pool) || search(fallback);
}

function classifyFreedraw(el: ExcalidrawElement, ab: Rect, color: string): string {
  if (!hasPoints(el) || el.points.length < 2) return `${color} freehand sketch`;
  const pts: Point[] = el.points.map(([px, py]) => [el.x + px, el.y + py]);
  const diag = Math.hypot(ab.w, ab.h);
  let pathLen = 0;
  for (let i = 1; i < pts.length; i++) {
    pathLen += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  const first = pts[0];
  const last = pts[pts.length - 1];
  const endDist = Math.hypot(last[0] - first[0], last[1] - first[1]);
  if (diag > 25 && pts.length >= 8 && endDist < diag * 0.42 && pathLen > diag * 1.8) {
    return `${color} circled/looped markup`;
  }
  if (diag > 25 && pathLen < diag * 1.35) {
    return `${color} line/strike markup`;
  }
  return `${color} freehand sketch`;
}

export function describeAnnotations(
  allElements: readonly ExcalidrawElement[],
  annotationElements: readonly ExcalidrawElement[],
  layout: BoardLayout | null,
): AnnotationSummary {
  const liveAll = allElements.filter((e) => !e.isDeleted);
  const byId = new Map(liveAll.map((e) => [e.id, e]));
  const annIds = new Set(annotationElements.map((e) => e.id));
  const targets = collectTargets(liveAll, byId, layout);

  const items: string[] = [];
  const targetRefs = new Set<string>();
  const drawingIds = new Set<string>();

  for (const a of annotationElements) {
    if (a.isDeleted) continue;
    if (a.type === "text" && a.containerId && annIds.has(a.containerId)) continue;

    const ab = elementWorldBounds(a);
    const color = colorNameOf(a.strokeColor);

    for (const d of layout?.drawings || []) {
      const dr = expandRect({ x: d.x, y: d.y, w: d.w, h: d.h }, 60);
      if (rectsIntersect(ab, dr)) drawingIds.add(d.id);
    }

    if (a.type === "text") {
      const textVal = a.text.trim();
      const rel = findSpatialRelation(ab, targets);
      if (rel) {
        for (const r of rel.refs) targetRefs.add(formatTargetRef(r));
        items.push(`${color} text note "${textVal}" (${rel.text})`);
      } else {
        items.push(`${color} text note "${textVal}"`);
      }
      continue;
    }

    if ((a.type === "arrow" || a.type === "line") && hasPoints(a)) {
      const firstPt = a.points[0];
      const lastPt = a.points[a.points.length - 1];
      const start: Point = [a.x + firstPt[0], a.y + firstPt[1]];
      const end: Point = [a.x + lastPt[0], a.y + lastPt[1]];
      const fromTarget = findPointTarget(start, targets);
      const toTarget = findPointTarget(end, targets);
      const labelText = boundTextOf(a, byId);
      const labelSuffix = labelText ? ` labeled "${labelText}"` : "";

      if (fromTarget && toTarget && fromTarget.id !== toTarget.id) {
        targetRefs.add(formatTargetRef(fromTarget));
        targetRefs.add(formatTargetRef(toTarget));
        items.push(`${color} ${a.type} from ${formatTargetRef(fromTarget)} to ${formatTargetRef(toTarget)}${labelSuffix}`);
      } else if (toTarget) {
        targetRefs.add(formatTargetRef(toTarget));
        items.push(`${color} ${a.type} pointing toward ${formatTargetRef(toTarget)}${labelSuffix}`);
      } else if (fromTarget) {
        targetRefs.add(formatTargetRef(fromTarget));
        items.push(`${color} ${a.type} starting from ${formatTargetRef(fromTarget)}${labelSuffix}`);
      } else {
        const rel = findSpatialRelation(ab, targets);
        if (rel) {
          for (const r of rel.refs) targetRefs.add(formatTargetRef(r));
          items.push(`${color} ${a.type}${labelSuffix} (${rel.text})`);
        } else {
          items.push(`${color} ${a.type}${labelSuffix}`);
        }
      }
      continue;
    }

    if (a.type === "freedraw") {
      const kind = classifyFreedraw(a, ab, color);
      const rel = findSpatialRelation(ab, targets);
      if (rel) {
        for (const r of rel.refs) targetRefs.add(formatTargetRef(r));
        items.push(`${kind} (${rel.text})`);
      } else {
        items.push(kind);
      }
      continue;
    }

    const boundText = boundTextOf(a, byId);
    const labelSuffix = boundText ? ` "${boundText}"` : "";
    const rel = findSpatialRelation(ab, targets);
    if (rel) {
      for (const r of rel.refs) targetRefs.add(formatTargetRef(r));
      items.push(`${color} ${a.type}${labelSuffix} (${rel.text})`);
    } else {
      items.push(`${color} ${a.type}${labelSuffix}`);
    }
  }

  return {
    items,
    targets: [...targetRefs],
    drawingIds: [...drawingIds],
  };
}

export function selectElementsForAnnotationExport(
  allElements: readonly ExcalidrawElement[],
  annotationElements: readonly ExcalidrawElement[],
  layout: BoardLayout | null,
): ExcalidrawElement[] {
  const live = allElements.filter((e) => !e.isDeleted);
  if (!layout?.drawings || layout.drawings.length <= 1 || annotationElements.length === 0) {
    return live;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of annotationElements) {
    const b = elementWorldBounds(el);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w > maxX) maxX = b.x + b.w;
    if (b.y + b.h > maxY) maxY = b.y + b.h;
  }
  const annUnion: Rect = { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };

  const matched = layout.drawings.filter((d) =>
    rectsIntersect(annUnion, expandRect({ x: d.x, y: d.y, w: d.w, h: d.h }, 200)),
  );
  if (matched.length === 0 || matched.length === layout.drawings.length) {
    return live;
  }

  let dMinX = Infinity;
  let dMinY = Infinity;
  let dMaxX = -Infinity;
  let dMaxY = -Infinity;
  for (const d of matched) {
    if (d.x < dMinX) dMinX = d.x;
    if (d.y < dMinY) dMinY = d.y;
    if (d.x + d.w > dMaxX) dMaxX = d.x + d.w;
    if (d.y + d.h > dMaxY) dMaxY = d.y + d.h;
  }
  const region: Rect = {
    x: dMinX - 80,
    y: dMinY - 90,
    w: dMaxX - dMinX + 160,
    h: dMaxY - dMinY + 150,
  };

  const annIds = new Set(annotationElements.map((e) => e.id));
  return live.filter((el) => annIds.has(el.id) || rectsIntersect(elementWorldBounds(el), region));
}
