import type { EdgeLabel, graphlib } from "@dagrejs/dagre";
import type { Direction } from "../../shared/types.js";
import { edgeLabelSize, formatEdgeLabel } from "./catalog.js";
import { boundsOf, pairKey } from "./geometry.js";
import type { BoardEdge, BoardGroup } from "./types.js";

type DagreEdgeData = EdgeLabel & {
  elbow?: boolean;
  x?: number;
  y?: number;
  points?: Array<{ x: number; y: number }>;
};

interface Col {
  nodes: string[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  cx: number;
}

export interface FoldLayoutOptions {
  dir: Direction;
  drawingEdges: BoardEdge[];
  drawingGroups: BoardGroup[];
  routed: Map<string, [string, string]>;
  viewport: { width: number; height: number };
}

function groupIntoColumns(g: graphlib.Graph, nodes: string[], dir: Direction): Col[] {
  const sorted = [...nodes].sort((a, b) => (dir === "RL" ? g.node(b).x - g.node(a).x : g.node(a).x - g.node(b).x));
  const cols: Col[] = [];
  for (const id of sorted) {
    const n = g.node(id);
    const nx1 = n.x - n.width / 2;
    const nx2 = n.x + n.width / 2;
    const ny1 = n.y - n.height / 2;
    const ny2 = n.y + n.height / 2;
    const last = cols[cols.length - 1];
    if (last && nx1 <= last.maxX + 8 && nx2 >= last.minX - 8) {
      last.nodes.push(id);
      last.minX = Math.min(last.minX, nx1);
      last.maxX = Math.max(last.maxX, nx2);
      last.minY = Math.min(last.minY, ny1);
      last.maxY = Math.max(last.maxY, ny2);
      last.cx = (last.minX + last.maxX) / 2;
    } else {
      cols.push({ nodes: [id], minX: nx1, maxX: nx2, minY: ny1, maxY: ny2, cx: (nx1 + nx2) / 2 });
    }
  }
  return cols;
}

function partitionRows(
  cols: Col[],
  maxRowW: number,
  drawingGroups: BoardGroup[],
  routed: Map<string, [string, string]>,
  nodeSet: Set<string>,
): number[][] {
  const colOf = new Map<string, number>();
  cols.forEach((col, ci) => {
    for (const id of col.nodes) colOf.set(id, ci);
  });

  const validCut = (k: number): boolean => {
    for (const grp of drawingGroups) {
      const ms = grp.members.filter((m) => colOf.has(m));
      if (ms.length < 2) continue;
      if (ms.some((m) => colOf.get(m)! < k) && ms.some((m) => colOf.get(m)! >= k)) return false;
    }
    const pairs = new Set<string>();
    for (const [u, v] of routed.values()) {
      if (!nodeSet.has(u) || !nodeSet.has(v)) continue;
      const cu = colOf.get(u);
      const cv = colOf.get(v);
      if (cu === undefined || cv === undefined) continue;
      if (Math.min(cu, cv) < k && Math.max(cu, cv) >= k) {
        if (Math.abs(cu - cv) !== 1) return false;
        pairs.add(pairKey(u, v));
      }
    }
    return pairs.size <= 2;
  };

  const rows: number[][] = [];
  let start = 0;
  while (start < cols.length) {
    if (rows.length >= 3) {
      const last: number[] = [];
      for (let i = start; i < cols.length; i++) last.push(i);
      rows.push(last);
      break;
    }
    let end = start;
    let spanMinX = cols[start]!.minX;
    let spanMaxX = cols[start]!.maxX;
    let splitAt: number | null = null;
    while (end + 1 < cols.length) {
      const nextCol = cols[end + 1]!;
      const nextMinX = Math.min(spanMinX, nextCol.minX);
      const nextMaxX = Math.max(spanMaxX, nextCol.maxX);
      if (nextMaxX - nextMinX > maxRowW) {
        for (let k = end + 1; k >= start + 1 && splitAt === null; k--) {
          if (validCut(k)) splitAt = k;
        }
        for (let k = end + 2; k < cols.length && splitAt === null; k++) {
          if (validCut(k)) splitAt = k;
        }
        break;
      }
      end++;
      spanMinX = nextMinX;
      spanMaxX = nextMaxX;
    }
    if (splitAt === null) {
      const rest: number[] = [];
      for (let i = start; i < cols.length; i++) rest.push(i);
      rows.push(rest);
      break;
    }
    const row: number[] = [];
    for (let i = start; i < splitAt; i++) row.push(i);
    rows.push(row);
    start = splitAt;
  }
  return rows;
}

function routeTurnEdges(
  g: graphlib.Graph,
  turnGroups: Map<string, Array<{ eid: string; v: string; w: string }>>,
  rowOf: Map<string, number>,
  edgeById: Map<string, BoardEdge>,
): void {
  for (const group of turnGroups.values()) {
    const count = group.length;
    group.forEach(({ eid, v, w }, idx) => {
      const ge = g.edge({ v, w, name: eid }) as DagreEdgeData | undefined;
      if (!ge) return;
      const rv = rowOf.get(v)!;
      const rw = rowOf.get(w)!;
      const topNode = rv < rw ? v : w;
      const botNode = topNode === v ? w : v;
      const tN = g.node(topNode);
      const bN = g.node(botNode);
      const offset = (idx - (count - 1) / 2) * 36;
      const tBottom = tN.y + tN.height / 2;
      const bTop = bN.y - bN.height / 2;
      const midY = (tBottom + bTop) / 2;
      const tx = tN.x + offset;
      const bx = bN.x + offset;
      const rawPts =
        Math.abs(tx - bx) <= 2
          ? [{ x: tx, y: tBottom }, { x: tx, y: midY }, { x: bx, y: bTop }]
          : [{ x: tx, y: tBottom }, { x: tx, y: midY }, { x: (tx + bx) / 2, y: midY }, { x: bx, y: midY }, { x: bx, y: bTop }];
      const pts = rawPts.filter((p, i, arr) => i === 0 || Math.hypot(p.x - arr[i - 1]!.x, p.y - arr[i - 1]!.y) > 1);
      if (pts.length < 2) pts.push({ x: bx, y: bTop });
      ge.points = pts;
      ge.elbow = true;
      const lbl = formatEdgeLabel(edgeById.get(eid)?.label);
      if (lbl) {
        ge.x = (tx + bx) / 2;
        ge.y = midY;
      } else {
        delete ge.x;
        delete ge.y;
      }
    });
  }
}

// Fold overly wide horizontal chains (LR/RL) into serpentine snake rows so
// they stay readable inside the user's browser viewport without shrinking
// into tiny pixels.
export function foldHorizontalLayout(
  g: graphlib.Graph,
  { dir, drawingEdges, drawingGroups, routed, viewport }: FoldLayoutOptions,
): void {
  const nodes = g.nodes().filter((n) => !n.startsWith("grp:"));
  if (nodes.length < 4) return;

  const initialBounds = boundsOf(
    nodes.map((id) => {
      const n = g.node(id);
      return { x: n.x - n.width / 2, y: n.y - n.height / 2, w: n.width, h: n.height };
    }),
  );
  if (!initialBounds) return;

  const usableW = Math.max(420, viewport.width - 120);
  const usableH = Math.max(280, viewport.height - 140);
  const maxRowW = Math.round(usableW / 0.82);
  const unfoldedFit = Math.min(1, usableW / Math.max(1, initialBounds.w), usableH / Math.max(1, initialBounds.h));
  if (initialBounds.w <= maxRowW * 1.04 || initialBounds.w / Math.max(1, initialBounds.h) < 1.65) return;

  const cols = groupIntoColumns(g, nodes, dir);
  if (cols.length < 4) return;

  const nodeSet = new Set(nodes);
  const rows = partitionRows(cols, maxRowW, drawingGroups, routed, nodeSet);
  if (rows.length < 2) return;

  const edgeById = new Map(drawingEdges.map((e) => [e.id, e]));
  const rowOf = new Map<string, number>();
  rows.forEach((rowCols, r) => {
    for (const ci of rowCols) {
      for (const id of cols[ci]!.nodes) rowOf.set(id, r);
    }
  });

  const rowTransforms: Array<{ mapX: (x: number) => number; mapY: (y: number) => number }> = [];
  const tentative = new Map<string, { x: number; y: number; w: number; h: number }>();
  let cursorY = 0;
  let prevExitX: number | null = null;

  for (let r = 0; r < rows.length; r++) {
    const rowCols = rows[r]!;
    const origMinX = Math.min(...rowCols.map((ci) => cols[ci]!.minX));
    const origMaxX = Math.max(...rowCols.map((ci) => cols[ci]!.maxX));
    const origMinY = Math.min(...rowCols.map((ci) => cols[ci]!.minY));
    const origMaxY = Math.max(...rowCols.map((ci) => cols[ci]!.maxY));
    const rowH = origMaxY - origMinY;
    const mirror = r % 2 === 1;
    const rawX = (x: number): number => (mirror ? origMinX + origMaxX - x : x);
    const shiftX = r === 0 ? -origMinX : prevExitX! - rawX(cols[rowCols[0]!]!.cx);
    const rowY = cursorY;
    const mapX = (x: number): number => rawX(x) + shiftX;
    const mapY = (y: number): number => y - origMinY + rowY;
    prevExitX = mapX(cols[rowCols[rowCols.length - 1]!]!.cx);
    rowTransforms.push({ mapX, mapY });

    const rowNodeIds = new Set<string>();
    for (const ci of rowCols) {
      for (const id of cols[ci]!.nodes) {
        rowNodeIds.add(id);
        const gn = g.node(id);
        tentative.set(id, { x: mapX(gn.x), y: mapY(gn.y), w: gn.width, h: gn.height });
      }
    }

    if (r < rows.length - 1) {
      const nextRowNodeIds = new Set<string>();
      for (const ci of rows[r + 1]!) {
        for (const id of cols[ci]!.nodes) nextRowNodeIds.add(id);
      }
      let hasLabel = false;
      let maxLabelH = 0;
      for (const [eid, [u, v]] of routed) {
        const inCurrAndNext =
          (rowNodeIds.has(u) && nextRowNodeIds.has(v)) || (rowNodeIds.has(v) && nextRowNodeIds.has(u));
        if (!inCurrAndNext) continue;
        const lbl = formatEdgeLabel(edgeById.get(eid)?.label);
        if (lbl) {
          hasLabel = true;
          maxLabelH = Math.max(maxLabelH, edgeLabelSize(lbl).h);
        }
      }
      const hasGroup = drawingGroups.some((grp) =>
        grp.members.some((m) => rowNodeIds.has(m) || nextRowNodeIds.has(m)),
      );
      const rowGap = (hasLabel ? Math.max(108, maxLabelH + 74) : 78) + (hasGroup ? 36 : 0);
      cursorY += rowH + rowGap;
    }
  }

  const foldedBounds = boundsOf(
    [...tentative.values()].map((rect) => ({ x: rect.x - rect.w / 2, y: rect.y - rect.h / 2, w: rect.w, h: rect.h })),
  );
  if (!foldedBounds) return;
  const foldedFit = Math.min(1, usableW / Math.max(1, foldedBounds.w), usableH / Math.max(1, foldedBounds.h));
  if (foldedFit <= unfoldedFit + 0.05) return;

  for (const [id, pos] of tentative) {
    const gn = g.node(id);
    gn.x = pos.x;
    gn.y = pos.y;
  }

  const turnGroups = new Map<string, Array<{ eid: string; v: string; w: string }>>();
  for (const [eid, [v, w]] of routed) {
    const rv = rowOf.get(v);
    const rw = rowOf.get(w);
    if (rv === undefined || rw === undefined) continue;
    const ge = g.edge({ v, w, name: eid }) as DagreEdgeData | undefined;
    if (!ge) continue;
    if (rv === rw) {
      const { mapX, mapY } = rowTransforms[rv]!;
      if (ge.points) ge.points = ge.points.map((p) => ({ x: mapX(p.x), y: mapY(p.y) }));
      if (ge.x != null && ge.y != null) {
        ge.x = mapX(ge.x);
        ge.y = mapY(ge.y);
      }
    } else {
      const key = pairKey(v, w);
      if (!turnGroups.has(key)) turnGroups.set(key, []);
      turnGroups.get(key)!.push({ eid, v, w });
    }
  }

  routeTurnEdges(g, turnGroups, rowOf, edgeById);
}
