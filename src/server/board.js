// Board model and automatic layout.
//
// Claude never places shapes by coordinates. It adds components, connections,
// groups and notes; this module keeps that semantic model and computes the
// positions with dagre. The browser page diffs each new layout against what is
// on screen and animates the difference, so moving boxes, new boxes and new
// arrows all appear gradually.

import dagre from "@dagrejs/dagre";

export const KINDS = {
  service: { shape: "rectangle", bg: "#a5d8ff", stroke: "#1971c2" },
  database: { shape: "ellipse", bg: "#b2f2bb", stroke: "#2f9e44" },
  queue: { shape: "rectangle", bg: "#ffec99", stroke: "#f08c00" },
  cache: { shape: "rectangle", bg: "#ffc9c9", stroke: "#e03131" },
  client: { shape: "rectangle", bg: "#e9ecef", stroke: "#495057" },
  storage: { shape: "ellipse", bg: "#d0bfff", stroke: "#6741d9" },
  external: { shape: "rectangle", bg: "transparent", stroke: "#495057", dashed: true },
  generic: { shape: "rectangle", bg: "transparent", stroke: "#1e1e1e" },
  decision: { shape: "diamond", bg: "#fff3bf", stroke: "#f08c00" },
};

const NOTE_WIDTH = 180;

function slug(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "item";
}

// Models often send a literal backslash-n instead of a newline. Normalize, and
// turn "- " / "* " list markers into bullets.
export function cleanText(t) {
  return String(t ?? "")
    .replace(/\\n/g, "\n")
    .split("\n")
    .map((l) => l.trim().replace(/^[-*]\s+/, "• "))
    .filter((l, i, a) => l || (i > 0 && i < a.length - 1))
    .join("\n");
}

// Wrap on word boundaries so the board never breaks a word in half.
export function wrap(text, max) {
  const out = [];
  for (const para of String(text).split("\n")) {
    const bullet = para.startsWith("• ");
    const words = para.split(/\s+/).filter(Boolean);
    let line = "";
    for (const w of words) {
      if (line && (line + " " + w).length > max) {
        out.push(line);
        line = (bullet ? "  " : "") + w;
      } else line = line ? `${line} ${w}` : w;
    }
    out.push(line);
  }
  return out.join("\n");
}

const CHAR_W = 11.5; // 20px Excalifont, roughly
const LINE_H = 25;

// How much a box matters to the picture. Core boxes are drawn bigger and
// bolder and the layout puts them in the middle; detail boxes are smaller.
export const IMPORTANCE = {
  core: { scale: 1.3, font: 26, stroke: 3 },
  normal: { scale: 1, font: 20, stroke: 2 },
  detail: { scale: 0.85, font: 16, stroke: 1.5 },
};

function sizeFor(label, kind, importance = "normal") {
  const imp = IMPORTANCE[importance] || IMPORTANCE.normal;
  const k = imp.font / 20;
  const lines = String(label).split("\n");
  const longest = Math.max(...lines.map((l) => l.length));
  const tw = longest * CHAR_W * k;
  const th = lines.length * LINE_H * k;
  const s = imp.scale;
  const shape = (KINDS[kind] || KINDS.generic).shape;
  // Text must fit the inside of the shape: half the width/height for a
  // diamond, about 70% for an ellipse.
  if (shape === "diamond") return { w: Math.round(Math.max(180 * s, tw * 2 + 30)), h: Math.round(Math.max(100 * s, th * 2 + 30)) };
  if (shape === "ellipse") return { w: Math.round(Math.max(160 * s, tw * 1.45 + 30)), h: Math.round(Math.max(80 * s, th * 1.45 + 24)) };
  return { w: Math.round(Math.max(140 * s, tw + 44 * s)), h: Math.round(Math.max(60 * s, th + 30 * s)) };
}

function noteSize(text) {
  const lines = String(text).split("\n");
  const longest = Math.max(...lines.map((l) => l.length));
  return { w: Math.round(Math.max(150, longest * 9.2 + 30)), h: Math.round(lines.length * 21 + 26) };
}

const EDGE_FONT_W = 9; // 16px Excalifont
function edgeLabelSize(label) {
  if (!label) return { w: 0, h: 0 };
  const lines = String(label).split("\n");
  return { w: Math.round(Math.max(...lines.map((l) => l.length)) * EDGE_FONT_W + 16), h: lines.length * 20 + 8 };
}

// ---- geometry helpers for placing notes ----------------------------------

const overlaps = (a, b, pad = 0) =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

function segHitsRect([x1, y1], [x2, y2], r) {
  // Liang-Barsky clip of the segment against the rectangle.
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  const checks = [[-dx, x1 - r.x], [dx, r.x + r.w - x1], [-dy, y1 - r.y], [dy, r.y + r.h - y1]];
  for (const [p, q] of checks) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
    else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}

// Make the label point the exact middle vertex of the polyline, so the
// arrow's label (which Excalidraw puts on the middle vertex) sits where the
// layout made room for it.
function centerOn(points, label) {
  if (!label || points.length < 2) return points;
  let best = 0, bd = Infinity;
  points.forEach(([x, y], i) => {
    const d = Math.hypot(x - label.x, y - label.y);
    if (d < bd) { bd = d; best = i; }
  });
  let a, b;
  if (bd < 2 && best > 0 && best < points.length - 1) {
    a = points.slice(0, best + 1);
    b = points.slice(best);
  } else {
    // No vertex at the label: put one at the middle of the polyline.
    const mid = [label.x, label.y];
    let si = 0, sd = Infinity;
    for (let i = 1; i < points.length; i++) {
      const d = Math.hypot((points[i][0] + points[i - 1][0]) / 2 - mid[0], (points[i][1] + points[i - 1][1]) / 2 - mid[1]);
      if (d < sd) { sd = d; si = i; }
    }
    a = [...points.slice(0, si), mid];
    b = [mid, ...points.slice(si)];
  }
  const pad = (arr) => {
    // Split the longest segment in half.
    let li = 1, ld = -1;
    for (let i = 1; i < arr.length; i++) {
      const d = Math.hypot(arr[i][0] - arr[i - 1][0], arr[i][1] - arr[i - 1][1]);
      if (d > ld) { ld = d; li = i; }
    }
    const m = [(arr[li][0] + arr[li - 1][0]) / 2, (arr[li][1] + arr[li - 1][1]) / 2];
    arr.splice(li, 0, m);
  };
  while (a.length < b.length) pad(a);
  while (b.length < a.length) pad(b);
  return [...a, ...b.slice(1)];
}

export class Board {
  constructor() {
    this.reset();
  }

  reset() {
    this.components = new Map(); // id -> {id,label,kind,near}
    this.edges = new Map(); // id -> {id,from,to,label,style}
    this.groups = new Map(); // id -> {id,label,members:[]}
    this.notes = new Map(); // id -> {id,target,text}
    this.pinned = new Map(); // id -> {x,y} positions the user dragged by hand
    this.highlights = new Set();
    this.direction = "LR";
    this.userElements = []; // raw Excalidraw elements the user drew
    this.userSummary = []; // [{id, desc}]
    this.rev = 0;
    this.lastAdded = null;
    this.sides = new Map(); // "core|neighbor" -> "flip" | "keep": which side of a hub a leaf sits on
  }

  // ---- mutations -------------------------------------------------------

  addComponent({ id, label, kind = "service", near, importance }) {
    id = id ? slug(id) : slug(label);
    if (!KINDS[kind]) kind = "generic";
    label = wrap(cleanText(label), KINDS[kind].shape === "rectangle" ? 18 : 14);
    const existed = this.components.has(id);
    // Without a hint, a new box goes next to the one drawn just before it,
    // the way you keep drawing where your pen already is.
    const prev = this.lastAdded && this.lastAdded !== id ? this.lastAdded : undefined;
    const keepNear = existed ? this.components.get(id).near : undefined;
    if (!IMPORTANCE[importance]) importance = existed ? this.components.get(id).importance : "normal";
    this.components.set(id, { id, label, kind, importance, near: near ? slug(near) : keepNear || prev });
    if (!existed) this.lastAdded = id;
    return { id, existed };
  }

  connect({ from, to, label, style = "solid" }) {
    from = slug(from); to = slug(to);
    for (const end of [from, to]) {
      if (!this.components.has(end)) throw new Error(`Unknown component "${end}". Add it with add_component first.`);
    }
    const id = `e-${from}-${to}`;
    this.edges.set(id, { id, from, to, label, style });
    return { id };
  }

  group({ id, label, members }) {
    id = slug(id || label);
    members = members.map(slug);
    for (const m of members) {
      if (!this.components.has(m)) throw new Error(`Unknown component "${m}".`);
    }
    // A component can only sit in one group for layout purposes.
    for (const g of this.groups.values()) {
      if (g.id !== id) g.members = g.members.filter((m) => !members.includes(m));
    }
    this.groups.set(id, { id, label, members });
    return { id };
  }

  annotate({ target, text }) {
    target = slug(target);
    if (!this.components.has(target) && !this.groups.has(target)) {
      throw new Error(`Unknown component or group "${target}".`);
    }
    text = wrap(cleanText(text), 26);
    let n = 1;
    while (this.notes.has(`n-${target}-${n}`)) n++;
    const id = `n-${target}-${n}`;
    this.notes.set(id, { id, target, text });
    return { id };
  }

  update({ id, label, kind, text, importance }) {
    id = slug(id);
    if (this.components.has(id)) {
      const c = this.components.get(id);
      if (importance && IMPORTANCE[importance]) c.importance = importance;
      if (kind && KINDS[kind]) c.kind = kind;
      if (label) c.label = wrap(cleanText(label), KINDS[c.kind].shape === "rectangle" ? 18 : 14);
      if (kind && KINDS[kind]) c.kind = kind;
      return;
    }
    if (this.groups.has(id)) { if (label) this.groups.get(id).label = cleanText(label); return; }
    if (this.notes.has(id)) { if (text || label) this.notes.get(id).text = wrap(cleanText(text || label), 26); return; }
    if (this.edges.has(id)) { if (label !== undefined) this.edges.get(id).label = label; return; }
    throw new Error(`Nothing on the board has id "${id}".`);
  }

  remove(id) {
    const sid = slug(id);
    if (this.components.has(sid)) {
      this.components.delete(sid);
      if (this.lastAdded === sid) this.lastAdded = null;
      for (const c of this.components.values()) if (c.near === sid) c.near = undefined;
      this.pinned.delete(sid);
      for (const [eid, e] of this.edges) if (e.from === sid || e.to === sid) this.edges.delete(eid);
      for (const [nid, n] of this.notes) if (n.target === sid) this.notes.delete(nid);
      for (const k of [...this.sides.keys()]) if (k.split("|").includes(sid)) this.sides.delete(k);
      for (const g of this.groups.values()) g.members = g.members.filter((m) => m !== sid);
      return;
    }
    for (const map of [this.edges, this.groups, this.notes]) {
      if (map.has(id)) { map.delete(id); return; }
      if (map.has(sid)) { map.delete(sid); return; }
    }
    throw new Error(`Nothing on the board has id "${id}".`);
  }

  // ---- layout ------------------------------------------------------------

  // The hub of the drawing: boxes marked core, or else the one box clearly
  // more connected than any other.
  coreIds() {
    const explicit = [...this.components.values()].filter((c) => c.importance === "core").map((c) => c.id);
    if (explicit.length) return explicit;
    const deg = new Map();
    for (const e of this.edges.values()) for (const n of [e.from, e.to]) deg.set(n, (deg.get(n) || 0) + 1);
    const ranked = [...deg].sort((a, b) => b[1] - a[1]);
    if (ranked.length && ranked[0][1] >= 3 && (ranked.length < 2 || ranked[0][1] > ranked[1][1])) return [ranked[0][0]];
    return [];
  }

  // Decide, once and for all, which side of each hub its leaf boxes sit on,
  // so the hub ends up in the middle with its helpers around it instead of at
  // one end of a long row. Decisions stick, so the drawing stays put as it
  // grows.
  hubFlips() {
    const flips = new Set(); // "a|b" pair keys whose edges are laid out reversed
    const nbrs = new Map();
    for (const e of this.edges.values()) {
      if (e.from === e.to) continue;
      if (!nbrs.has(e.from)) nbrs.set(e.from, new Set());
      if (!nbrs.has(e.to)) nbrs.set(e.to, new Set());
      nbrs.get(e.from).add(e.to);
      nbrs.get(e.to).add(e.from);
    }
    const pair = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
    for (const c of this.coreIds()) {
      const around = [...(nbrs.get(c) || [])];
      // Which side a neighbor naturally falls on: "out" if c mostly points at it.
      const natural = (n) => {
        let out = 0, inn = 0;
        for (const e of this.edges.values()) {
          if (e.from === c && e.to === n) out++;
          if (e.from === n && e.to === c) inn++;
        }
        return out >= inn ? "out" : "in";
      };
      const sideOf = (n) => {
        const s = natural(n);
        return this.sides.get(`${c}|${n}`) === "flip" ? (s === "out" ? "in" : "out") : s;
      };
      for (const n of around) {
        const key = `${c}|${n}`;
        if (this.sides.has(key)) continue;
        const leaf = nbrs.get(n).size === 1;
        if (!leaf) continue;
        let out = 0, inn = 0;
        for (const m of around) {
          if (m === n) continue;
          const counted = this.sides.has(`${c}|${m}`) || nbrs.get(m).size > 1;
          if (counted) sideOf(m) === "out" ? out++ : inn++;
        }
        const s = natural(n);
        const same = s === "out" ? out : inn, other = s === "out" ? inn : out;
        this.sides.set(key, same - other >= 1 ? "flip" : "keep");
      }
      for (const n of around) {
        if (this.sides.get(`${c}|${n}`) !== "flip") continue;
        // A flipped box may have grown its own branch since. Flip the whole
        // branch with it so it keeps growing away from the hub, as long as
        // the branch hangs off the hub only through this box.
        const branch = new Set([n]);
        const queue = [n];
        let tied = false;
        while (queue.length && !tied) {
          const x = queue.shift();
          for (const y of nbrs.get(x) || []) {
            if (y === c) { if (x !== n) tied = true; continue; }
            if (!branch.has(y)) { branch.add(y); queue.push(y); }
          }
        }
        if (tied || branch.size > 12) continue;
        flips.add(pair(c, n));
        for (const e of this.edges.values()) if (branch.has(e.from) && branch.has(e.to)) flips.add(pair(e.from, e.to));
      }
    }
    return flips;
  }

  layout() {
    const g = new dagre.graphlib.Graph({ compound: true, multigraph: true });
    g.setGraph({ rankdir: this.direction, nodesep: 60, edgesep: 24, ranksep: 70, marginx: 40, marginy: 40 });
    g.setDefaultEdgeLabel(() => ({}));

    const cores = new Set(this.coreIds());
    for (const c of this.components.values()) {
      const { w, h } = sizeFor(c.label, c.kind, c.importance);
      g.setNode(c.id, { width: w, height: h });
    }
    for (const grp of this.groups.values()) {
      if (grp.members.length === 0) continue;
      g.setNode(grp.id, { label: grp.label, paddingTop: 40, paddingLeft: 24, paddingRight: 24, paddingBottom: 24 });
      for (const m of grp.members) g.setParent(m, grp.id);
    }
    const flips = this.hubFlips();
    const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
    for (const e of this.edges.values()) {
      const rev = flips.has(pairKey(e.from, e.to));
      const { w, h } = edgeLabelSize(e.label);
      const weight = cores.has(e.from) || cores.has(e.to) ? 3 : 2;
      g.setEdge(rev ? e.to : e.from, rev ? e.from : e.to, { weight, minlen: 1, width: w, height: h, labelpos: "c" }, e.id);
    }
    // "near" hints for components without any connection.
    for (const c of this.components.values()) {
      const connected = [...this.edges.values()].some((e) => e.from === c.id || e.to === c.id);
      if (!connected && c.near && this.components.has(c.near)) {
        g.setEdge(c.near, c.id, { weight: 1, minlen: 1 }, `near-${c.id}`);
      }
    }

    dagre.layout(g);

    const pos = (id) => {
      const n = g.node(id);
      if (!n) return null;
      return { x: Math.round(n.x - n.width / 2), y: Math.round(n.y - n.height / 2), w: Math.round(n.width), h: Math.round(n.height) };
    };

    const components = [...this.components.values()].map((c) => {
      let p = pos(c.id);
      const pin = this.pinned.get(c.id);
      if (pin) p = { ...p, x: pin.x, y: pin.y };
      const imp = IMPORTANCE[c.importance] || IMPORTANCE.normal;
      return { ...c, ...p, core: cores.has(c.id), fontSize: imp.font, strokeWidth: imp.stroke, style: KINDS[c.kind], highlight: this.highlights.has(c.id) };
    });
    const byId = new Map(components.map((c) => [c.id, c]));

    // Arrows follow the routes the layout found, so two arrows between the
    // same boxes (one each way) run side by side and their labels don't sit
    // on top of each other.
    const edges = [...this.edges.values()].map((e) => {
      const rev = flips.has(pairKey(e.from, e.to));
      const ge = g.edge({ v: rev ? e.to : e.from, w: rev ? e.from : e.to, name: e.id });
      if (!ge || !ge.points || this.pinned.has(e.from) || this.pinned.has(e.to)) return { ...e };
      let pts = ge.points.map((p) => [Math.round(p.x), Math.round(p.y)]);
      // dagre reverses edges internally to break cycles; make sure we run from -> to.
      const a = byId.get(e.from);
      const d0 = Math.hypot(pts[0][0] - (a.x + a.w / 2), pts[0][1] - (a.y + a.h / 2));
      const d1 = Math.hypot(pts.at(-1)[0] - (a.x + a.w / 2), pts.at(-1)[1] - (a.y + a.h / 2));
      if (d1 < d0) pts.reverse();
      const label = e.label && ge.x != null ? { x: Math.round(ge.x), y: Math.round(ge.y) } : null;
      pts = centerOn(pts, label);
      return { ...e, points: pts, labelBox: label ? (({ w, h }) => ({ x: label.x - w / 2, y: label.y - h / 2, w, h }))(edgeLabelSize(e.label)) : null };
    });

    const frameOf = (grp) => {
      const ms = grp.members.map((m) => byId.get(m)).filter(Boolean);
      const x1 = Math.min(...ms.map((m) => m.x)) - 24;
      const y1 = Math.min(...ms.map((m) => m.y)) - 44;
      const x2 = Math.max(...ms.map((m) => m.x + m.w)) + 24;
      const y2 = Math.max(...ms.map((m) => m.y + m.h)) + 24;
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    };
    const liveGroups = [...this.groups.values()].filter((grp) => grp.members.length > 0);
    const frames = new Map(liveGroups.map((grp) => [grp.id, frameOf(grp)]));
    const groupOf = (id) => liveGroups.find((grp) => grp.members.includes(id))?.id;

    const notes = this.placeNotes({ components, edges, frames, groupOf });

    // Grow a group's frame to take in the notes on its members.
    for (const grp of liveGroups) {
      const f = frames.get(grp.id);
      for (const n of notes) {
        if (!grp.members.includes(n.target)) continue;
        const x2 = Math.max(f.x + f.w, n.x + n.w + 16), y2 = Math.max(f.y + f.h, n.y + n.h + 16);
        f.x = Math.min(f.x, n.x - 16); f.y = Math.min(f.y, n.y - 16);
        f.w = x2 - f.x; f.h = y2 - f.y;
      }
    }
    const groups = liveGroups.map((grp) => ({ ...grp, ...frames.get(grp.id), highlight: this.highlights.has(grp.id) }));

    return { rev: ++this.rev, direction: this.direction, components, edges, groups, notes };
  }

  // A note goes right next to what it talks about, in the first free spot
  // around it, the way you'd scribble beside a box rather than in a corner.
  placeNotes({ components, edges, frames, groupOf }) {
    const placed = [];
    const boxes = components.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h, id: c.id }));
    const labels = edges.filter((e) => e.labelBox).map((e) => e.labelBox);
    const segs = [];
    for (const e of edges) {
      if (!e.points) continue;
      for (let i = 1; i < e.points.length; i++) segs.push([e.points[i - 1], e.points[i]]);
    }
    const byId = new Map(components.map((c) => [c.id, c]));
    const gap = 22;
    const preferBelow = this.direction === "LR";

    for (const n of this.notes.values()) {
      const { w, h } = noteSize(n.text);
      const t = byId.get(n.target) || frames.get(n.target);
      if (!t) continue;
      const ownGroup = byId.has(n.target) ? groupOf(n.target) : n.target;
      const own = ownGroup && frames.get(ownGroup);
      const members = new Set(ownGroup ? (this.groups.get(ownGroup)?.members || []) : []);
      // A note on a box inside a frame stretches the frame; don't let that
      // stretch swallow boxes that aren't in the group.
      const stretchHits = (r) => {
        if (!own) return false;
        const x1 = Math.min(own.x, r.x - 16), y1 = Math.min(own.y, r.y - 16);
        const f = { x: x1, y: y1, w: Math.max(own.x + own.w, r.x + r.w + 16) - x1, h: Math.max(own.y + own.h, r.y + r.h + 16) - y1 };
        return components.some((c) => !members.has(c.id) && overlaps(f, c, 8)) ||
          [...frames].some(([gid, g]) => gid !== ownGroup && overlaps(f, g, 8));
      };
      const blocked = (r) =>
        boxes.some((b) => overlaps(r, b, 14)) ||
        labels.some((b) => overlaps(r, b, 6)) ||
        placed.some((b) => overlaps(r, b, 12)) ||
        [...frames].some(([gid, f]) => gid !== ownGroup && overlaps(r, f, 10)) ||
        segs.some(([p, q]) => segHitsRect(p, q, { x: r.x - 6, y: r.y - 6, w: r.w + 12, h: r.h + 12 })) ||
        stretchHits(r);
      const cx = t.x + t.w / 2, cy = t.y + t.h / 2;
      const spots = (d) => {
        const below = [[cx - w / 2, t.y + t.h + d], [t.x, t.y + t.h + d], [t.x + t.w - w, t.y + t.h + d]];
        const above = [[cx - w / 2, t.y - h - d], [t.x, t.y - h - d], [t.x + t.w - w, t.y - h - d]];
        const right = [[t.x + t.w + d, cy - h / 2], [t.x + t.w + d, t.y], [t.x + t.w + d, t.y + t.h - h]];
        const left = [[t.x - w - d, cy - h / 2], [t.x - w - d, t.y], [t.x - w - d, t.y + t.h - h]];
        return preferBelow ? [...below, ...above, ...right, ...left] : [...right, ...left, ...below, ...above];
      };
      let spot = null;
      for (let k = 0; k < 8 && !spot; k++) {
        for (const [x, y] of spots(gap + k * 36)) {
          const r = { x: Math.round(x), y: Math.round(y), w, h };
          if (!blocked(r)) { spot = r; break; }
        }
      }
      if (!spot) spot = { x: Math.round(cx - w / 2), y: Math.round(t.y + t.h + gap), w, h };
      placed.push(spot);
      boxes.push(spot);
    }
    return [...this.notes.values()].map((n, i) => ({ ...n, ...placed[i] })).filter((n) => n.x != null);
  }

  // ---- reading -----------------------------------------------------------

  summary() {
    const lines = [];
    if (this.components.size === 0 && this.userSummary.length === 0) return "The board is empty.";
    if (this.components.size) {
      lines.push("Components:");
      for (const c of this.components.values()) {
        const grp = [...this.groups.values()].find((g) => g.members.includes(c.id));
        lines.push(`- ${c.id}: "${c.label}" (${c.kind}${c.importance && c.importance !== "normal" ? `, ${c.importance}` : ""})${grp ? ` in group ${grp.id}` : ""}${this.pinned.has(c.id) ? " [moved by user]" : ""}`);
      }
    }
    if (this.edges.size) {
      lines.push("Connections:");
      for (const e of this.edges.values()) lines.push(`- ${e.from} -> ${e.to}${e.label ? ` "${e.label}"` : ""}${e.style === "dashed" ? " (dashed)" : ""}`);
    }
    if (this.groups.size) {
      lines.push("Groups:");
      for (const g of this.groups.values()) lines.push(`- ${g.id}: "${g.label}" = [${g.members.join(", ")}]`);
    }
    if (this.notes.size) {
      lines.push("Notes:");
      for (const n of this.notes.values()) lines.push(`- ${n.id} on ${n.target}: "${n.text}"`);
    }
    if (this.userSummary.length) {
      lines.push("Drawn by the user:");
      for (const u of this.userSummary) lines.push(`- ${u.desc}`);
    }
    return lines.join("\n");
  }
}
