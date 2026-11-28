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

function sizeFor(label, kind) {
  const lines = String(label).split("\n");
  const longest = Math.max(...lines.map((l) => l.length));
  const tw = longest * CHAR_W;
  const th = lines.length * LINE_H;
  const shape = (KINDS[kind] || KINDS.generic).shape;
  // Text must fit the inside of the shape: half the width/height for a
  // diamond, about 70% for an ellipse.
  if (shape === "diamond") return { w: Math.round(Math.max(180, tw * 2 + 30)), h: Math.round(Math.max(100, th * 2 + 30)) };
  if (shape === "ellipse") return { w: Math.round(Math.max(160, tw * 1.45 + 30)), h: Math.round(Math.max(80, th * 1.45 + 24)) };
  return { w: Math.round(Math.max(140, tw + 44)), h: Math.round(Math.max(60, th + 30)) };
}

function noteSize(text) {
  const lines = String(text).split("\n");
  const longest = Math.max(...lines.map((l) => l.length));
  return { w: Math.round(Math.max(150, longest * 9.2 + 30)), h: Math.round(lines.length * 21 + 26) };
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
  }

  // ---- mutations -------------------------------------------------------

  addComponent({ id, label, kind = "service", near }) {
    id = id ? slug(id) : slug(label);
    if (!KINDS[kind]) kind = "generic";
    label = wrap(cleanText(label), KINDS[kind].shape === "rectangle" ? 18 : 14);
    const existed = this.components.has(id);
    // Without a hint, a new box goes next to the one drawn just before it,
    // the way you keep drawing where your pen already is.
    const prev = this.lastAdded && this.lastAdded !== id ? this.lastAdded : undefined;
    const keepNear = existed ? this.components.get(id).near : undefined;
    this.components.set(id, { id, label, kind, near: near ? slug(near) : keepNear || prev });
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

  update({ id, label, kind, text }) {
    id = slug(id);
    if (this.components.has(id)) {
      const c = this.components.get(id);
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

  layout() {
    const g = new dagre.graphlib.Graph({ compound: true, multigraph: true });
    g.setGraph({ rankdir: this.direction, nodesep: 50, ranksep: 90, marginx: 40, marginy: 40 });
    g.setDefaultEdgeLabel(() => ({}));

    for (const c of this.components.values()) {
      const { w, h } = sizeFor(c.label, c.kind);
      g.setNode(c.id, { width: w, height: h });
    }
    for (const grp of this.groups.values()) {
      if (grp.members.length === 0) continue;
      g.setNode(grp.id, { label: grp.label, paddingTop: 40, paddingLeft: 24, paddingRight: 24, paddingBottom: 24 });
      for (const m of grp.members) g.setParent(m, grp.id);
    }
    for (const e of this.edges.values()) {
      g.setEdge(e.from, e.to, { weight: 2, minlen: 1, width: e.label ? e.label.length * 8 : 0, height: e.label ? 20 : 0, labelpos: "c" }, e.id);
    }
    // "near" hints for components without any connection.
    for (const c of this.components.values()) {
      const connected = [...this.edges.values()].some((e) => e.from === c.id || e.to === c.id);
      if (!connected && c.near && this.components.has(c.near)) {
        g.setEdge(c.near, c.id, { weight: 1, minlen: 1 }, `near-${c.id}`);
      }
    }
    // Notes sit next to what they annotate.
    for (const n of this.notes.values()) {
      const { w, h } = noteSize(n.text);
      g.setNode(n.id, { width: w, height: h });
      const anchor = this.components.has(n.target) ? n.target : this.groups.get(n.target)?.members[0];
      if (anchor) g.setEdge(anchor, n.id, { weight: 0.5, minlen: 1 }, `note-${n.id}`);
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
      return { ...c, ...p, style: KINDS[c.kind], highlight: this.highlights.has(c.id) };
    });
    const byId = new Map(components.map((c) => [c.id, c]));

    const groups = [...this.groups.values()]
      .filter((grp) => grp.members.length > 0)
      .map((grp) => {
        // Recompute from members so pinned members still sit inside the frame.
        const ms = grp.members.map((m) => byId.get(m)).filter(Boolean);
        const x1 = Math.min(...ms.map((m) => m.x)) - 24;
        const y1 = Math.min(...ms.map((m) => m.y)) - 44;
        const x2 = Math.max(...ms.map((m) => m.x + m.w)) + 24;
        const y2 = Math.max(...ms.map((m) => m.y + m.h)) + 24;
        return { ...grp, x: x1, y: y1, w: x2 - x1, h: y2 - y1, highlight: this.highlights.has(grp.id) };
      });

    const notes = [...this.notes.values()].map((n) => ({ ...n, ...pos(n.id) }));
    const edges = [...this.edges.values()];

    return { rev: ++this.rev, components, edges, groups, notes };
  }

  // ---- reading -----------------------------------------------------------

  summary() {
    const lines = [];
    if (this.components.size === 0 && this.userSummary.length === 0) return "The board is empty.";
    if (this.components.size) {
      lines.push("Components:");
      for (const c of this.components.values()) {
        const grp = [...this.groups.values()].find((g) => g.members.includes(c.id));
        lines.push(`- ${c.id}: "${c.label}" (${c.kind})${grp ? ` in group ${grp.id}` : ""}${this.pinned.has(c.id) ? " [moved by user]" : ""}`);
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
