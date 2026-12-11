import type { EdgeLabel, graphlib } from "@dagrejs/dagre";
import type { Direction, Size } from "../../shared/types.js";
import { edgeLabelSize, formatEdgeLabel } from "./catalog.js";
import { pairKey } from "./geometry.js";
import type { BlockLayout, BoardComponent, BoardEdge } from "./types.js";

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
  const flips = new Set<string>();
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

type DagreEdgeData = EdgeLabel & {
  elbow?: boolean;
  x?: number;
  y?: number;
  points?: Array<{ x: number; y: number }>;
};

export interface TreeLayoutOptions {
  direction: Direction;
  root: string;
  links: Array<[string, string]>;
  reversed: (a: string, b: string) => boolean;
  blocks: Map<string, BlockLayout>;
  sizes: Map<string, Size>;
  routed: Map<string, [string, string]>;
  nodeOf: (id: string) => string | null;
  edges: BoardEdge[];
}

// A tidy tree: each parent centred over its children, every level on its
// own row, children evenly spaced, elbow connectors between levels. Works
// in all four directions. Fills in the graph's node positions and edge
// routes the same way dagre would.
export function applyTreeLayout(
  g: graphlib.Graph,
  { direction, root, links, reversed, blocks, sizes, routed, nodeOf: nodeOfEnd, edges }: TreeLayoutOptions,
): void {
  const vertical = direction === "TB" || direction === "BT";
  const nodes = g.nodes().filter((n) => !n.startsWith("grp:"));
  const dims = (n: string): { cross: number; flow: number; a: number; boxStart: number; boxEnd: number } => {
    const b = blocks.get(n);
    const s = sizes.get(n)!;
    // Block size, and where the box's centre sits inside it.
    const bw = b ? b.w : s.w;
    const bh = b ? b.h : s.h;
    const ax = b ? b.ox + s.w / 2 : bw / 2;
    const ay = b ? b.oy + s.h / 2 : bh / 2;
    return vertical
      ? { cross: bw, flow: bh, a: ax, boxStart: b ? b.oy : 0, boxEnd: b ? b.oy + s.h : bh }
      : { cross: bh, flow: bw, a: ay, boxStart: b ? b.ox : 0, boxEnd: b ? b.ox + s.w : bw };
  };

  const kids = new Map<string, string[]>(nodes.map((n) => [n, []]));
  const parent = new Map<string, string>();
  const treeEdges = new Set<string>();
  const seen = new Set<string>();

  const bfsTree = (start: string): void => {
    seen.add(start);
    const q = [start];
    while (q.length) {
      const x = q.shift()!;
      for (const [a, b] of links) {
        const [v, w] = reversed(a, b) ? [b, a] : [a, b];
        if (v === x && !seen.has(w) && kids.has(w)) {
          seen.add(w);
          parent.set(w, x);
          kids.get(x)!.push(w);
          q.push(w);
          treeEdges.add(`${v}>${w}`);
        }
      }
    }
  };

  bfsTree(root);
  // Anything not reachable from the root starts its own small tree, to the
  // right. Prefer a box nothing points into as that tree's root.
  const roots = [root];
  const pointedAt = new Set(links.map(([a, b]) => (reversed(a, b) ? a : b)));
  for (let unseen = nodes.filter((n) => !seen.has(n)); unseen.length > 0; unseen = nodes.filter((n) => !seen.has(n))) {
    const r = unseen.find((n) => !pointedAt.has(n)) || unseen[0]!;
    roots.push(r);
    bfsTree(r);
  }

  const depth = new Map<string, number>();
  const setDepth = (n: string, d: number): void => {
    depth.set(n, d);
    for (const k of kids.get(n) || []) setDepth(k, d + 1);
  };
  for (const r of roots) setDepth(r, 0);

  // Rows: one per level, as deep as its deepest block, with room between
  // rows for the connectors and their labels.
  const labelled = new Set<string>();
  for (const e of edges) {
    if (e.label) {
      labelled.add(`${e.from}|${e.to}`);
      labelled.add(`${e.to}|${e.from}`);
    }
  }
  const rowFlow: number[] = [];
  for (const n of nodes) {
    const d = depth.get(n) || 0;
    rowFlow[d] = Math.max(rowFlow[d] || 0, dims(n).flow);
  }
  const gapAfter = (d: number): number => {
    const hasLabel = nodes.some((n) => depth.get(n) === d + 1 && parent.has(n) && labelled.has(`${parent.get(n)}|${n}`));
    return hasLabel ? 150 : 110;
  };
  const rowStart = [0];
  for (let d = 1; d < rowFlow.length; d++) rowStart[d] = rowStart[d - 1] + (rowFlow[d - 1] || 0) + gapAfter(d - 1);

  // Subtree extents across the flow, measured from the box's centre line.
  const sep = 90;
  // Neighbours joined by a labelled arrow get room for the label.
  const gapBetween = (a: string, b: string): number => {
    let gGap = sep;
    for (const e of edges) {
      const ends = [nodeOfEnd(e.from), nodeOfEnd(e.to)];
      const fl = formatEdgeLabel(e.label);
      if (fl && ends.includes(a) && ends.includes(b)) gGap = Math.max(gGap, edgeLabelSize(fl).w + 70);
    }
    return gGap;
  };
  const ext = new Map<string, { L: number; R: number; offs: Map<string, number> }>();
  const measure = (n: string): void => {
    const dm = dims(n);
    const ks = kids.get(n) || [];
    const offs = new Map<string, number>();
    let L = dm.a;
    let R = dm.cross - dm.a;
    if (ks.length) {
      ks.forEach(measure);
      let pos = 0;
      const centres: number[] = [];
      ks.forEach((k, i) => {
        if (i > 0) pos += ext.get(ks[i - 1])!.R + gapBetween(ks[i - 1], k) + ext.get(k)!.L;
        centres.push(pos);
      });
      const mid = (centres[0] + centres[centres.length - 1]) / 2;
      ks.forEach((k, i) => {
        const o = centres[i] - mid;
        offs.set(k, o);
        L = Math.max(L, -o + ext.get(k)!.L);
        R = Math.max(R, o + ext.get(k)!.R);
      });
    }
    ext.set(n, { L, R, offs });
  };
  const centre = new Map<string, number>(); // n -> cross coordinate of the box centre line
  const assign = (n: string, c: number): void => {
    centre.set(n, c);
    for (const [k, o] of ext.get(n)!.offs) assign(k, c + o);
  };
  let cursor = 0;
  for (const r of roots) {
    measure(r);
    const e = ext.get(r)!;
    assign(r, cursor + e.L);
    cursor += e.L + e.R + sep * 2;
  }

  // Generic (cross, flow) -> board (x, y).
  const sign = direction === "BT" || direction === "RL" ? -1 : 1;
  const toXY = (cross: number, flow: number): { x: number; y: number } =>
    vertical ? { x: cross, y: sign * flow } : { x: sign * flow, y: cross };
  for (const n of nodes) {
    const dm = dims(n);
    const d = depth.get(n) || 0;
    const crossStart = centre.get(n)! - dm.a;
    const flowStart = sign > 0 ? rowStart[d] : rowStart[d] + dm.flow;
    const c = toXY(crossStart + dm.cross / 2, sign > 0 ? flowStart + dm.flow / 2 : flowStart - dm.flow / 2);
    const node = g.node(n);
    node.x = c.x;
    node.y = c.y;
  }

  // Elbow connectors along the tree; other links are drawn straight.
  const edgeById = new Map(edges.map((ed) => [ed.id, ed]));
  routed.clear();
  for (const e of g.edges()) {
    const v = e.v;
    const w = e.w;
    if (!treeEdges.has(`${v}>${w}`) || e.name?.startsWith("near-") || !e.name) continue;
    const dv = dims(v);
    const dw = dims(w);
    const dvDepth = depth.get(v) || 0;
    const dwDepth = depth.get(w) || 0;
    const pv = rowStart[dvDepth] + dv.boxEnd;
    const cw = rowStart[dwDepth] + dw.boxStart;
    const mid = rowStart[dwDepth] - gapAfter(dvDepth) / 2;
    const a = centre.get(v)!;
    const b = centre.get(w)!;
    const label = formatEdgeLabel(edgeById.get(e.name)?.label);
    const lp = toXY(b, label ? (mid + cw) / 2 + 6 : (mid + cw) / 2);
    const pts = [toXY(a, pv), toXY(a, mid), toXY(b, mid), lp, toXY(b, cw)]
      .filter((p, i, arr) => i === 0 || Math.hypot(p.x - arr[i - 1].x, p.y - arr[i - 1].y) > 1);
    const ge = g.edge(e) as DagreEdgeData;
    ge.points = pts;
    ge.elbow = true;
    if (label) {
      ge.x = lp.x;
      ge.y = lp.y;
    } else {
      delete ge.x;
      delete ge.y;
    }
    routed.set(e.name, [v, w]);
  }
}
