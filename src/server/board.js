// Board model and automatic layout.
//
// Claude never places shapes by coordinates. It adds components, connections,
// groups and notes; this module keeps that semantic model and computes the
// positions with dagre. The browser page diffs each new layout against what is
// on screen and animates the difference, so moving boxes, new boxes and new
// arrows all appear gradually.

import dagre from "@dagrejs/dagre";

export const KINDS = {
  service: { shape: "rectangle", bg: "#d0ebff", stroke: "#1971c2" },
  database: { shape: "ellipse", bg: "#d3f9d8", stroke: "#2f9e44" },
  queue: { shape: "rectangle", bg: "#fff3bf", stroke: "#f08c00" },
  cache: { shape: "rectangle", bg: "#ffe3e3", stroke: "#e03131" },
  client: { shape: "rectangle", bg: "#f1f3f5", stroke: "#495057" },
  storage: { shape: "ellipse", bg: "#e5dbff", stroke: "#6741d9" },
  external: { shape: "rectangle", bg: "transparent", stroke: "#495057", dashed: true },
  generic: { shape: "rectangle", bg: "transparent", stroke: "#1e1e1e" },
  decision: { shape: "diamond", bg: "#fff9db", stroke: "#f08c00" },
};

// Named colours: stroke for lines and text, bg for fills.
export const COLORS = {
  black: { stroke: "#1e1e1e", bg: "#e9ecef" },
  gray: { stroke: "#495057", bg: "#e9ecef" },
  red: { stroke: "#e03131", bg: "#ffc9c9" },
  pink: { stroke: "#c2255c", bg: "#fcc2d7" },
  purple: { stroke: "#6741d9", bg: "#d0bfff" },
  blue: { stroke: "#1971c2", bg: "#a5d8ff" },
  cyan: { stroke: "#0c8599", bg: "#99e9f2" },
  teal: { stroke: "#099268", bg: "#96f2d7" },
  green: { stroke: "#2f9e44", bg: "#b2f2bb" },
  yellow: { stroke: "#f08c00", bg: "#ffec99" },
  orange: { stroke: "#e8590c", bg: "#ffd8a8" },
  white: { stroke: "#ffffff", bg: "#ffffff" },
};

// Simple pictures by name, drawn as an emoji (the board's stand-in for the
// editor's shape library).
export const ICONS = {
  user: "👤", person: "👤", users: "👥", team: "👥", cloud: "☁️", database: "🛢️", db: "🛢️", queue: "📨",
  message: "✉️", mail: "📧", email: "📧", browser: "🌐", web: "🌐", globe: "🌍", phone: "📱", mobile: "📱",
  laptop: "💻", desktop: "🖥️", server: "🖥️", lock: "🔒", key: "🔑", shield: "🛡️", file: "📄", document: "📄",
  folder: "📁", gear: "⚙️", settings: "⚙️", clock: "⏰", timer: "⏱️", bolt: "⚡", fast: "⚡", fire: "🔥",
  warning: "⚠️", money: "💰", payment: "💳", card: "💳", chart: "📊", metrics: "📈", search: "🔍", bell: "🔔",
  robot: "🤖", ai: "🤖", star: "⭐", check: "✅", cross: "❌", question: "❓", idea: "💡", bug: "🐞",
  puzzle: "🧩", package: "📦", box: "📦", link: "🔗", camera: "📷", image: "🖼️", clipboard: "📋",
  upload: "⬆️", download: "⬇️", home: "🏠", cart: "🛒", eye: "👁️", trash: "🗑️", calendar: "📅",
  pin: "📌", flag: "🚩", rocket: "🚀", tools: "🛠️", api: "🔌", plug: "🔌", cache: "⚡", log: "📜",
};

export function iconFor(icon) {
  if (!icon) return "";
  const k = String(icon).trim();
  return ICONS[k.toLowerCase()] || (/[^\x00-\x7f]/.test(k) && k.length <= 8 ? k : "");
}

export const FONT_SIZES = { small: 16, medium: 20, large: 28, xl: 36 };
export const SIDES = ["below", "above", "left", "right", "inside", "over"];
export const ITEM_TYPES = ["text", "list", "sticky", "rectangle", "ellipse", "diamond", "icon", "line", "arrow", "freedraw", "image"];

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

const CHAR_W = 13.4; // 20px Excalifont, measured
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
  if (shape === "diamond") return { w: Math.round(Math.max(190 * s, tw * 2 + 40)), h: Math.round(Math.max(110 * s, th * 2 + 40)) };
  if (shape === "ellipse") return { w: Math.round(Math.max(170 * s, tw * 1.45 + 40)), h: Math.round(Math.max(86 * s, th * 1.45 + 34)) };
  return { w: Math.round(Math.max(150 * s, tw + 64 * s)), h: Math.round(Math.max(66 * s, th + 40 * s)) };
}

function noteSize(text) {
  const lines = String(text).split("\n");
  const longest = Math.max(...lines.map((l) => l.length));
  return { w: Math.round(Math.max(160, longest * 10.8 + 36)), h: Math.round(lines.length * 21 + 32) };
}

const EDGE_FONT_W = 10.8; // 16px Excalifont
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


// Where a w x h thing goes on a side of an anchor rectangle: right next to
// it, sliding further out until it is clear of everything else.
function placeRel(a, place, w, h, obstacles) {
  const side = place.side || "below";
  const gap = place.gap ?? 28;
  const al = place.align;
  const ax = al === "start" ? a.x : al === "end" ? a.x + a.w - w : a.x + a.w / 2 - w / 2;
  const ay = al === "start" ? a.y : al === "end" ? a.y + a.h - h : a.y + a.h / 2 - h / 2;
  if (side === "over" || side === "inside") {
    const y = side === "inside" ? Math.max(a.y + 8, a.y + a.h - h - 10) : a.y + a.h / 2 - h / 2;
    return { x: a.x + a.w / 2 - w / 2, y };
  }
  const at = (d) =>
    side === "below" ? { x: ax, y: a.y + a.h + d } :
    side === "above" ? { x: ax, y: a.y - h - d } :
    side === "right" ? { x: a.x + a.w + d, y: ay } :
    { x: a.x - w - d, y: ay };
  for (let k = 0; k < 20; k++) {
    const r = { ...at(gap + k * 24), w, h };
    if (!obstacles.some((o) => overlaps(r, o, 16) && !overlaps(o, a, -1))) return r;
  }
  return at(gap);
}

// Point where the line from the rectangle's centre towards p leaves it.
function clipRect(r, p) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const dx = p[0] - cx, dy = p[1] - cy;
  if (!dx && !dy) return [Math.round(cx), Math.round(cy)];
  const sx = dx ? (r.w / 2 + 4) / Math.abs(dx) : Infinity;
  const sy = dy ? (r.h / 2 + 4) / Math.abs(dy) : Infinity;
  const k = Math.min(sx, sy, 1);
  return [Math.round(cx + dx * k), Math.round(cy + dy * k)];
}

const textSize = (text, f) => {
  const lines = String(text).split("\n");
  const longest = Math.max(1, ...lines.map((l) => [...l].length));
  return { w: Math.round(longest * f * 0.68 + 12), h: Math.round(lines.length * f * 1.25 + 8) };
};

const shapeKind = { rectangle: "generic", ellipse: "database", diamond: "decision" };
const sizeImportance = { small: "detail", medium: "normal", large: "core", xl: "core" };

export class Board {
  constructor() {
    this.reset();
  }

  reset() {
    this.components = new Map(); // id -> {id,label,kind,importance,near,icon,look,place}
    this.edges = new Map(); // id -> {id,from,to,label,style,look}
    this.groups = new Map(); // id -> {id,label,members:[],look}
    this.notes = new Map(); // id -> {id,target,text,place}
    this.items = new Map(); // id -> freeform things: text, lists, stickies, shapes, lines, images, raw elements
    this.marks = new Map(); // id -> {id,target,mark,color}: circles, strike-throughs, ticks on other things
    this.order = new Map(); // id -> "front" | "back"
    this.pinned = new Map(); // id -> {x,y} positions the user dragged by hand
    this.highlights = new Set();
    this.direction = "LR";
    this.root = null; // when set, the drawing is laid out as a tree hanging from this box
    this.lastLayout = null;
    this.userElements = []; // raw Excalidraw elements the user drew
    this.userSummary = []; // [{id, desc}]
    this.files = new Map(); // fileId -> {id, mimeType, dataURL} for images
    this.rev = 0;
    this.lastAdded = null;
    this.sides = new Map(); // "core|neighbor" -> "flip" | "keep": which side of a hub a leaf sits on
  }

  // ---- lookups -----------------------------------------------------------

  has(id) {
    return this.components.has(id) || this.items.has(id) || this.groups.has(id) || this.notes.has(id) || this.edges.has(id);
  }

  resolve(id) {
    if (id == null) return null;
    const raw = String(id);
    for (const cand of [raw, slug(raw)]) if (this.has(cand)) return cand;
    return null;
  }

  must(id, what = "anything") {
    const r = this.resolve(id);
    if (!r) throw new Error(`Nothing on the board has id "${id}" (looking for ${what}). Call read_board to see the ids.`);
    return r;
  }

  newId(base) {
    let id = slug(base);
    if (!this.has(id)) return id;
    let n = 2;
    while (this.has(`${id}-${n}`)) n++;
    return `${id}-${n}`;
  }

  normPlace(place) {
    if (!place || !place.relative_to) return undefined;
    const anchor = this.must(place.relative_to, "the thing to place it next to");
    const side = SIDES.includes(place.side) ? place.side : "below";
    return { anchor, side, gap: Number.isFinite(place.gap) ? place.gap : undefined, align: place.align };
  }

  // ---- mutations -------------------------------------------------------

  addComponent({ id, label, kind = "service", near, importance, icon, look, place }) {
    id = id ? slug(id) : slug(label);
    if (this.items.has(id) || this.groups.has(id)) throw new Error(`"${id}" is already used by something else on the board; pick another id.`);
    if (!KINDS[kind]) kind = "generic";
    label = wrap(cleanText(label), KINDS[kind].shape === "rectangle" ? 18 : 14);
    const existed = this.components.has(id);
    const old = existed ? this.components.get(id) : {};
    // Without a hint, a new box goes next to the one drawn just before it,
    // the way you keep drawing where your pen already is.
    const prev = this.lastAdded && this.lastAdded !== id ? this.lastAdded : undefined;
    if (!IMPORTANCE[importance]) importance = old.importance || "normal";
    this.components.set(id, {
      id, label, kind, importance,
      near: near ? slug(near) : old.near || prev,
      icon: icon !== undefined ? iconFor(icon) : old.icon || "",
      look: { ...(old.look || {}), ...(look || {}) },
      place: place ? this.normPlace(place) : old.place,
    });
    if (!existed) this.lastAdded = id;
    return { id, existed };
  }

  // Anything else you can draw on a whiteboard: text, a list, a sticky note,
  // a plain shape, an icon, a line, a freehand stroke or an image.
  drawItem({ id, type = "text", text, title, items, icon, points, width, height, src, place, look }, fileLoader) {
    if (!ITEM_TYPES.includes(type)) throw new Error(`Unknown type "${type}". Use one of: ${ITEM_TYPES.join(", ")}.`);
    const base = id || title || text || (items && items[0]) || type;
    const existed = id && this.items.has(slug(id));
    id = existed ? slug(id) : id ? slug(id) : this.newId(base);
    if (!existed && this.has(id)) throw new Error(`"${id}" is already on the board; use update/style/move to change it, or pick another id.`);
    const old = existed ? this.items.get(id) : {};
    const it = { ...old, id, type, look: { ...(old.look || {}), ...(look || {}) } };
    if (text !== undefined) it.text = cleanText(text);
    if (title !== undefined) it.title = cleanText(title);
    if (items !== undefined) it.items = items.map((x) => cleanText(x));
    if (icon !== undefined) it.icon = iconFor(icon) || "";
    if (points !== undefined) it.points = points.map((p) => [Number(p[0]) || 0, Number(p[1]) || 0]);
    if (width !== undefined) it.width = width;
    if (height !== undefined) it.height = height;
    if (place !== undefined) it.place = this.normPlace(place);
    else if (!existed) it.near = this.lastAdded || undefined;
    if (type === "list" && !it.items?.length) {
      it.items = String(it.text || "").split(/\n|,\s*/).map((x) => x.replace(/^•\s*/, "").trim()).filter(Boolean);
    }
    if (type === "icon" && !it.icon) it.icon = iconFor(text) || "❓";
    if ((type === "line" || type === "arrow" || type === "freedraw") && !(it.points && it.points.length >= 2)) {
      it.points = type === "freedraw" ? [[0, 0], [40, -10], [80, 5], [120, -5]] : [[0, 0], [it.width || 160, 0]];
    }
    if (type === "image") {
      if (src !== undefined) {
        const file = fileLoader(src);
        this.files.set(file.id, file);
        it.fileId = file.id;
        it.aspect = file.aspect || 1;
      }
      if (!it.fileId) throw new Error("An image needs src: a local file path, an http(s) URL or a data: URL.");
    }
    this.items.set(id, it);
    return { id, existed };
  }

  // Raw Excalidraw elements, for anything the other tools don't cover.
  // Coordinates are relative to the top-left of relative_to, or absolute.
  drawRaw({ id, elements, relative_to }) {
    id = id ? slug(id) : this.newId("sketch");
    const anchor = relative_to ? this.must(relative_to, "the anchor") : undefined;
    const allowed = new Set(["rectangle", "ellipse", "diamond", "text", "arrow", "line", "freedraw", "frame"]);
    const els = elements.map((e, i) => {
      if (!allowed.has(e.type)) throw new Error(`Element ${i} has type "${e.type}"; use one of ${[...allowed].join(", ")}.`);
      return { ...e };
    });
    this.items.set(id, { id, type: "raw", elements: els, anchor });
    return { id };
  }

  connect({ from, to, label, style = "solid", look }) {
    from = this.resolve(from); to = this.resolve(to);
    for (const [end, raw] of [[from, arguments[0].from], [to, arguments[0].to]]) {
      if (!end || !(this.components.has(end) || this.items.has(end) || this.notes.has(end))) {
        throw new Error(`Unknown thing "${raw}". Draw it first (add_component or draw), then connect.`);
      }
    }
    const id = `e-${from}-${to}`;
    const old = this.edges.get(id);
    this.edges.set(id, { id, from, to, label, style, look: { ...(old?.look || {}), ...(look || {}) } });
    return { id };
  }

  group({ id, label, members, look }) {
    id = slug(id || label);
    members = members.map((m) => this.must(m, "a group member"));
    for (const m of members) {
      if (!this.components.has(m) && !this.items.has(m)) throw new Error(`"${m}" can't go in a group; only boxes and drawn items can.`);
    }
    // A thing can only sit in one group for layout purposes.
    for (const g of this.groups.values()) {
      if (g.id !== id) g.members = g.members.filter((m) => !members.includes(m));
    }
    const old = this.groups.get(id);
    this.groups.set(id, { id, label, members, look: { ...(old?.look || {}), ...(look || {}) } });
    return { id };
  }

  annotate({ target, text, side }) {
    target = this.must(target, "the thing the note is about");
    text = wrap(cleanText(text), 26);
    if (side) {
      // A note on a chosen side is a sticky placed exactly there.
      const id = this.newId(`n-${target}`);
      this.items.set(id, { id, type: "sticky", text, look: {}, place: { anchor: target, side } });
      return { id };
    }
    let n = 1;
    while (this.notes.has(`n-${target}-${n}`)) n++;
    const id = `n-${target}-${n}`;
    this.notes.set(id, { id, target, text });
    return { id };
  }

  mark({ target, mark, color }) {
    target = this.must(target, "the thing to mark");
    if (mark === "clear") {
      for (const [k, m] of this.marks) if (m.target === target) this.marks.delete(k);
      return { id: null };
    }
    const id = `m-${target}-${mark}`;
    this.marks.set(id, { id, target, mark, color });
    return { id };
  }

  move({ id, relative_to, side = "below", gap, align }) {
    id = this.must(id, "the thing to move");
    const place = this.normPlace({ relative_to, side, gap, align });
    if (place.anchor === id) throw new Error("Can't place something relative to itself.");
    this.pinned.delete(id);
    if (this.components.has(id)) this.components.get(id).place = place;
    else if (this.items.has(id)) {
      const it = this.items.get(id);
      if (it.type === "raw") it.anchor = place.anchor; else it.place = place;
    } else if (this.notes.has(id)) this.notes.get(id).place = place;
    else throw new Error(`"${id}" can't be moved; move the things it connects instead.`);
  }

  restyle(id, look) {
    id = this.must(id, "the thing to style");
    const target = this.components.get(id) || this.items.get(id) || this.edges.get(id) || this.groups.get(id) || this.notes.get(id);
    target.look = { ...(target.look || {}), ...look };
    for (const k of Object.keys(target.look)) if (target.look[k] === null) delete target.look[k];
    if (look.layer) this.order.set(id, look.layer);
  }

  update({ id, label, kind, text, importance, icon, items, title }) {
    id = this.must(id);
    if (this.components.has(id)) {
      const c = this.components.get(id);
      if (importance && IMPORTANCE[importance]) c.importance = importance;
      if (kind && KINDS[kind]) c.kind = kind;
      if (label) c.label = wrap(cleanText(label), KINDS[c.kind].shape === "rectangle" ? 18 : 14);
      if (icon !== undefined) c.icon = iconFor(icon);
      return;
    }
    if (this.items.has(id)) {
      const it = this.items.get(id);
      if (text !== undefined || label !== undefined) it.text = cleanText(text ?? label);
      if (items !== undefined) it.items = items.map((x) => cleanText(x));
      if (title !== undefined) it.title = cleanText(title);
      if (icon !== undefined) it.icon = iconFor(icon);
      return;
    }
    if (this.groups.has(id)) { if (label) this.groups.get(id).label = cleanText(label); return; }
    if (this.notes.has(id)) { if (text || label) this.notes.get(id).text = wrap(cleanText(text || label), 26); return; }
    if (this.edges.has(id)) { if (label !== undefined) this.edges.get(id).label = label; return; }
  }

  remove(id) {
    const sid = this.must(id, "the thing to erase");
    const dropRefs = (x) => {
      for (const [eid, e] of this.edges) if (e.from === x || e.to === x) this.edges.delete(eid);
      for (const [nid, n] of this.notes) if (n.target === x) this.notes.delete(nid);
      for (const [mid, m] of this.marks) if (m.target === x) this.marks.delete(mid);
      for (const g of this.groups.values()) g.members = g.members.filter((m) => m !== x);
      for (const [iid, it] of [...this.items]) {
        if (it.place?.anchor === x || it.anchor === x) {
          if (it.type === "sticky" && it.place?.anchor === x) { this.items.delete(iid); dropRefs(iid); }
          else { delete it.place; delete it.anchor; }
        }
      }
      for (const c of this.components.values()) {
        if (c.near === x) c.near = undefined;
        if (c.place?.anchor === x) c.place = undefined;
      }
      this.pinned.delete(x);
      if (this.root === x) this.root = null;
      this.order.delete(x);
      this.highlights.delete(x);
    };
    if (this.components.has(sid)) {
      this.components.delete(sid);
      if (this.lastAdded === sid) this.lastAdded = null;
      for (const k of [...this.sides.keys()]) if (k.split("|").includes(sid)) this.sides.delete(k);
      dropRefs(sid);
      return;
    }
    if (this.items.has(sid)) { this.items.delete(sid); dropRefs(sid); return; }
    if (this.groups.has(sid)) {
      this.groups.delete(sid);
      for (const [mid, m] of this.marks) if (m.target === sid) this.marks.delete(mid);
      for (const [nid, n] of this.notes) if (n.target === sid) this.notes.delete(nid);
      return;
    }
    if (this.notes.has(sid)) { this.notes.delete(sid); dropRefs(sid); return; }
    if (this.edges.has(sid)) { this.edges.delete(sid); return; }
    if (this.marks.has(sid)) { this.marks.delete(sid); return; }
  }

  setLayout({ direction, root, reset_positions }) {
    if (direction) this.direction = direction;
    if (root !== undefined) this.root = root ? this.must(root, "the root of the tree") : null;
    if (reset_positions) {
      for (const c of this.components.values()) c.place = undefined;
      this.pinned.clear();
      this.sides.clear();
    }
  }

  // ---- sizes ---------------------------------------------------------------

  componentLabel(c) {
    return c.icon ? `${c.icon}\n${c.label}` : c.label;
  }

  componentSize(c) {
    return sizeFor(this.componentLabel(c), c.kind, c.importance);
  }

  itemText(it) {
    const f = FONT_SIZES[it.look?.font_size] || it.look?.font_size_px || 20;
    switch (it.type) {
      case "text": return wrap(it.text || "", f >= 28 ? 28 : 40);
      case "list": {
        const lines = (it.items || []).map((x) => wrap(`• ${x}`, 36));
        return [it.title ? wrap(it.title, 36) : null, ...lines].filter((x) => x != null).join("\n");
      }
      case "sticky": return wrap(it.text || "", 26);
      case "icon": return it.text ? `${it.icon}\n${wrap(it.text, 14)}` : it.icon;
      case "rectangle": case "ellipse": case "diamond": {
        const label = wrap(it.text || "", it.type === "rectangle" ? 18 : 14);
        return it.icon ? `${it.icon}\n${label}` : label;
      }
      default: return it.text || "";
    }
  }

  itemSize(it) {
    const f = FONT_SIZES[it.look?.font_size] || 20;
    const t = this.itemText(it);
    switch (it.type) {
      case "text": case "list": return textSize(t, f);
      case "icon": {
        const s = it.text ? textSize(t, f) : { w: 0, h: 0 };
        return { w: Math.max(56, s.w), h: Math.max(56, s.h + 30) };
      }
      case "sticky": {
        const s = textSize(t, FONT_SIZES[it.look?.font_size] || 16);
        return { w: Math.max(150, s.w + 24), h: s.h + 24 };
      }
      case "rectangle": case "ellipse": case "diamond": {
        const s = sizeFor(t || " ", shapeKind[it.type], sizeImportance[it.look?.font_size] || "normal");
        return { w: it.width || s.w, h: it.height || s.h };
      }
      case "line": case "arrow": case "freedraw": {
        const xs = it.points.map((p) => p[0]), ys = it.points.map((p) => p[1]);
        return { w: Math.max(1, Math.max(...xs) - Math.min(...xs)), h: Math.max(1, Math.max(...ys) - Math.min(...ys)) };
      }
      case "image": {
        const w = it.width || (it.height ? it.height * it.aspect : 220);
        return { w: Math.round(w), h: Math.round(it.height || w / it.aspect) };
      }
      case "raw": {
        let x2 = 1, y2 = 1;
        for (const e of it.elements) {
          x2 = Math.max(x2, (e.x || 0) + (e.width || 100));
          y2 = Math.max(y2, (e.y || 0) + (e.height || 30));
        }
        return { w: x2, h: y2 };
      }
    }
    return { w: 100, h: 40 };
  }

  // ---- layout ------------------------------------------------------------

  // The hub of the drawing: boxes marked core, or else the one box clearly
  // more connected than any other.
  coreIds() {
    const explicit = [...this.components.values()].filter((c) => c.importance === "core").map((c) => c.id);
    if (explicit.length) return explicit;
    const deg = new Map();
    for (const e of this.edges.values()) {
      if (!this.components.has(e.from) || !this.components.has(e.to)) continue;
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
  hubFlips(links, cores) {
    const flips = new Set(); // "a|b" pair keys whose edges are laid out reversed
    const nbrs = new Map();
    for (const [a, b] of links) {
      if (a === b) continue;
      if (!nbrs.has(a)) nbrs.set(a, new Set());
      if (!nbrs.has(b)) nbrs.set(b, new Set());
      nbrs.get(a).add(b);
      nbrs.get(b).add(a);
    }
    const pair = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
    for (const c of cores) {
      const around = [...(nbrs.get(c) || [])];
      const natural = (n) => {
        let out = 0, inn = 0;
        for (const [a, b] of links) {
          if (a === c && b === n) out++;
          if (a === n && b === c) inn++;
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
        if (nbrs.get(n).size !== 1) continue;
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
        for (const [a, b] of links) if (branch.has(a) && branch.has(b)) flips.add(pair(a, b));
      }
    }
    return flips;
  }

  // A tidy tree: each parent centred over its children, every level on its
  // own row, children evenly spaced, elbow connectors between levels. Works
  // in all four directions. Fills in the graph's node positions and edge
  // routes the same way dagre would.
  treeLayout(g, { root, links, reversed, blocks, sizes, routed, nodeOf: nodeOfEnd }) {
    const vertical = this.direction === "TB" || this.direction === "BT";
    const nodes = g.nodes().filter((n) => !n.startsWith("grp:"));
    const dims = (n) => {
      const b = blocks.get(n);
      const s = sizes.get(n);
      // Block size, and where the box's centre sits inside it.
      const bw = b ? b.w : s.w, bh = b ? b.h : s.h;
      const ax = b ? b.ox + s.w / 2 : bw / 2, ay = b ? b.oy + s.h / 2 : bh / 2;
      return vertical
        ? { cross: bw, flow: bh, a: ax, boxStart: b ? b.oy : 0, boxEnd: b ? b.oy + s.h : bh }
        : { cross: bh, flow: bw, a: ay, boxStart: b ? b.ox : 0, boxEnd: b ? b.ox + s.w : bw };
    };
    const kids = new Map(nodes.map((n) => [n, []]));
    const parent = new Map();
    const treeEdges = new Set();
    const seen = new Set([root]);
    const queue = [root];
    while (queue.length) {
      const x = queue.shift();
      for (const [a, b] of links) {
        const [v, w] = reversed(a, b) ? [b, a] : [a, b];
        if (v === x && !seen.has(w) && kids.has(w)) { seen.add(w); parent.set(w, x); kids.get(x).push(w); queue.push(w); treeEdges.add(`${v}>${w}`); }
      }
    }
    // Anything not reachable from the root starts its own small tree, to the
    // right. Prefer a box nothing points into as that tree's root.
    const roots = [root];
    const pointedAt = new Set(links.map(([a, b]) => (reversed(a, b) ? a : b)));
    const unseen = () => nodes.filter((n) => !seen.has(n));
    while (unseen().length) {
      const r = unseen().find((n) => !pointedAt.has(n)) || unseen()[0];
      roots.push(r);
      const q = [r]; seen.add(r);
      while (q.length) {
        const x = q.shift();
        for (const [a, b] of links) {
          const [v, w] = reversed(a, b) ? [b, a] : [a, b];
          if (v === x && !seen.has(w) && kids.has(w)) { seen.add(w); parent.set(w, x); kids.get(x).push(w); q.push(w); treeEdges.add(`${v}>${w}`); }
        }
      }
    }
    const depth = new Map();
    const setDepth = (n, d) => { depth.set(n, d); for (const k of kids.get(n)) setDepth(k, d + 1); };
    for (const r of roots) setDepth(r, 0);

    // Rows: one per level, as deep as its deepest block, with room between
    // rows for the connectors and their labels.
    const labelled = new Set();
    for (const e of this.edges.values()) if (e.label) labelled.add(`${e.from}|${e.to}`), labelled.add(`${e.to}|${e.from}`);
    const rowFlow = [];
    for (const n of nodes) {
      const d = depth.get(n) || 0;
      rowFlow[d] = Math.max(rowFlow[d] || 0, dims(n).flow);
    }
    const gapAfter = (d) => {
      const hasLabel = nodes.some((n) => depth.get(n) === d + 1 && parent.has(n) && labelled.has(`${parent.get(n)}|${n}`));
      return hasLabel ? 150 : 110;
    };
    const rowStart = [0];
    for (let d = 1; d < rowFlow.length; d++) rowStart[d] = rowStart[d - 1] + (rowFlow[d - 1] || 0) + gapAfter(d - 1);

    // Subtree extents across the flow, measured from the box's centre line.
    const sep = 90;
    // Neighbours joined by a labelled arrow get room for the label.
    const gapBetween = (a, b) => {
      let g = sep;
      for (const e of this.edges.values()) {
        const ends = [nodeOfEnd(e.from), nodeOfEnd(e.to)];
        if (e.label && ends.includes(a) && ends.includes(b)) g = Math.max(g, edgeLabelSize(e.label).w + 70);
      }
      return g;
    };
    const ext = new Map(); // n -> {L, R, offs: Map child -> offset}
    const measure = (n) => {
      const dm = dims(n);
      const ks = kids.get(n);
      const offs = new Map();
      let L = dm.a, R = dm.cross - dm.a;
      if (ks.length) {
        ks.forEach(measure);
        let pos = 0;
        const centres = [];
        ks.forEach((k, i) => {
          if (i > 0) pos += ext.get(ks[i - 1]).R + gapBetween(ks[i - 1], k) + ext.get(k).L;
          centres.push(pos);
        });
        const mid = (centres[0] + centres[centres.length - 1]) / 2;
        ks.forEach((k, i) => {
          const o = centres[i] - mid;
          offs.set(k, o);
          L = Math.max(L, -o + ext.get(k).L);
          R = Math.max(R, o + ext.get(k).R);
        });
      }
      ext.set(n, { L, R, offs });
    };
    const centre = new Map(); // n -> cross coordinate of the box centre line
    const assign = (n, c) => {
      centre.set(n, c);
      for (const [k, o] of ext.get(n).offs) assign(k, c + o);
    };
    let cursor = 0;
    for (const r of roots) {
      measure(r);
      const e = ext.get(r);
      assign(r, cursor + e.L);
      cursor += e.L + e.R + sep * 2;
    }

    // Generic (cross, flow) -> board (x, y).
    const sign = this.direction === "BT" || this.direction === "RL" ? -1 : 1;
    const toXY = (cross, flow) => (vertical ? { x: cross, y: sign * flow } : { x: sign * flow, y: cross });
    for (const n of nodes) {
      const dm = dims(n);
      const d = depth.get(n) || 0;
      const crossStart = centre.get(n) - dm.a;
      const flowStart = sign > 0 ? rowStart[d] : rowStart[d] + dm.flow;
      const c = toXY(crossStart + dm.cross / 2, sign > 0 ? flowStart + dm.flow / 2 : flowStart - dm.flow / 2);
      const node = g.node(n);
      node.x = c.x; node.y = c.y;
    }

    // Elbow connectors along the tree; other links are drawn straight.
    routed.clear();
    for (const e of g.edges()) {
      const v = e.v, w = e.w;
      if (!treeEdges.has(`${v}>${w}`) || e.name?.startsWith("near-")) continue;
      const dv = dims(v), dw = dims(w);
      const pv = rowStart[depth.get(v)] + dv.boxEnd;
      const cw = rowStart[depth.get(w)] + dw.boxStart;
      const mid = rowStart[depth.get(w)] - gapAfter(depth.get(v)) / 2;
      const a = centre.get(v), b = centre.get(w);
      const label = this.edges.get(e.name)?.label;
      const lp = toXY(b, label ? (mid + cw) / 2 + 6 : (mid + cw) / 2);
      const pts = [toXY(a, pv), toXY(a, mid), toXY(b, mid), lp, toXY(b, cw)]
        .filter((p, i, arr) => i === 0 || Math.hypot(p.x - arr[i - 1].x, p.y - arr[i - 1].y) > 1);
      const ge = g.edge(e);
      ge.points = pts;
      ge.elbow = true;
      if (label) { ge.x = lp.x; ge.y = lp.y; } else { delete ge.x; delete ge.y; }
      routed.set(e.name, [v, w]);
    }
  }

  layout() {
    const comps = [...this.components.values()];
    const items = [...this.items.values()];
    const attachSides = new Set(["below", "above", "left", "right"]);

    // Things placed on a side of a box travel with that box: the layout
    // treats the box and its attachments as one block, so the space is kept.
    const attachedTo = (it) =>
      it.type !== "raw" && it.place && attachSides.has(it.place.side) && this.components.has(it.place.anchor) && !this.pinned.has(it.id)
        ? it.place.anchor : null;
    const freeItem = (it) =>
      it.type !== "raw" && !this.pinned.has(it.id) &&
      (!it.place || (it.place.side === "inside" && this.groups.has(it.place.anchor)));
    const movedComp = (c) => !!c.place && this.resolve(c.place.anchor) && c.place.anchor !== c.id;

    const sizes = new Map();
    for (const c of comps) sizes.set(c.id, this.componentSize(c));
    for (const it of items) sizes.set(it.id, this.itemSize(it));

    // Which layout node stands for each drawable thing.
    const nodeOf = (id) => {
      if (this.components.has(id)) return movedComp(this.components.get(id)) ? null : id;
      const it = this.items.get(id);
      if (!it) return null;
      if (freeItem(it)) return id;
      const a = attachedTo(it);
      if (a && !movedComp(this.components.get(a))) return a;
      return null;
    };

    // Which way each link runs in the layout. As a tree, everything hangs
    // down from the root whichever way its arrow points. As a flow
    // (left-right), a hub's leaves are balanced on both of its sides.
    const cores = new Set(this.coreIds());
    const links = [];
    for (const e of this.edges.values()) {
      const a = nodeOf(e.from), b = nodeOf(e.to);
      if (!a || !b || a === b) continue;
      links.push([a, b]);
    }
    const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
    const depth = new Map();
    const root = this.root && nodeOf(this.root);
    if (root) {
      depth.set(root, 0);
      const queue = [root];
      while (queue.length) {
        const x = queue.shift();
        for (const [a, b] of links) {
          const y = a === x ? b : b === x ? a : null;
          if (y && !depth.has(y)) { depth.set(y, depth.get(x) + 1); queue.push(y); }
        }
      }
    }
    const flowMode = !root && (this.direction === "LR" || this.direction === "RL");
    const flips = flowMode ? this.hubFlips(links, cores) : new Set();
    const reversed = (a, b) =>
      root && depth.has(a) && depth.has(b) ? depth.get(a) > depth.get(b) : flips.has(pairKey(a, b));
    // Which flow sides of each box have arrows: an attachment never sits there.
    const busy = new Map(); // node -> Set of "in" | "out"
    for (const [a, b] of links) {
      const [v, w] = reversed(a, b) ? [b, a] : [a, b];
      if (!busy.has(v)) busy.set(v, new Set());
      if (!busy.has(w)) busy.set(w, new Set());
      busy.get(v).add("out");
      busy.get(w).add("in");
    }
    const vertical = this.direction === "TB" || this.direction === "BT";
    const flowSide = {
      LR: { in: "left", out: "right" }, RL: { in: "right", out: "left" },
      TB: { in: "above", out: "below" }, BT: { in: "below", out: "above" },
    }[this.direction];
    const crossSide = vertical ? "right" : "below";
    const sideFor = (compId, side) => {
      const b = busy.get(compId);
      if (b && ((side === flowSide.in && b.has("in")) || (side === flowSide.out && b.has("out")))) return crossSide;
      return side;
    };

    // Blocks: a box plus whatever is stacked on its sides.
    const blocks = new Map(); // comp id -> {w,h,ox,oy, parts: Map id -> {rx,ry}}
    for (const c of comps) {
      const { w, h } = sizes.get(c.id);
      const parts = new Map();
      let minX = 0, minY = 0, maxX = w, maxY = h;
      const stack = { below: h, above: 0, right: w, left: 0 };
      for (const it of items) {
        if (attachedTo(it) !== c.id) continue;
        const s = sizes.get(it.id);
        const gap = it.place.gap ?? 24;
        const al = it.place.align;
        const side = sideFor(c.id, it.place.side);
        const alongX = al === "start" ? 0 : al === "end" ? w - s.w : (w - s.w) / 2;
        const alongY = al === "start" ? 0 : al === "end" ? h - s.h : (h - s.h) / 2;
        let rx, ry;
        if (side === "below") { rx = alongX; ry = stack.below + gap; stack.below = ry + s.h; }
        else if (side === "above") { rx = alongX; ry = stack.above - gap - s.h; stack.above = ry; }
        else if (side === "right") { rx = stack.right + gap; ry = vertical ? 0 : alongY; stack.right = rx + s.w; }
        else { rx = stack.left - gap - s.w; ry = vertical ? 0 : alongY; stack.left = rx; }
        parts.set(it.id, { rx: Math.round(rx), ry: Math.round(ry) });
        minX = Math.min(minX, rx); minY = Math.min(minY, ry);
        maxX = Math.max(maxX, rx + s.w); maxY = Math.max(maxY, ry + s.h);
      }
      // Keep the box centred across the flow, so arrows meet the box itself
      // and never cut through what hangs beside it.
      if (!root && vertical) { const e = Math.max(-minX, maxX - w); minX = -e; maxX = w + e; }
      else if (!root) { const e = Math.max(-minY, maxY - h); minY = -e; maxY = h + e; }
      blocks.set(c.id, { w: maxX - minX, h: maxY - minY, ox: -minX, oy: -minY, parts });
    }

    const g = new dagre.graphlib.Graph({ compound: true, multigraph: true });
    g.setGraph({ rankdir: this.direction, nodesep: 90, edgesep: 40, ranksep: 100, marginx: 40, marginy: 40 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const c of comps) if (!movedComp(c)) g.setNode(c.id, { width: blocks.get(c.id).w, height: blocks.get(c.id).h });
    for (const it of items) if (freeItem(it)) g.setNode(it.id, { width: sizes.get(it.id).w, height: sizes.get(it.id).h });
    for (const grp of this.groups.values()) {
      const ms = grp.members.filter((m) => g.hasNode(m));
      if (!ms.length) continue;
      g.setNode(`grp:${grp.id}`, { label: grp.label, paddingTop: 56, paddingLeft: 36, paddingRight: 36, paddingBottom: 36 });
      for (const m of ms) g.setParent(m, `grp:${grp.id}`);
    }
    for (const it of items) {
      if (freeItem(it) && it.place?.side === "inside" && g.hasNode(`grp:${it.place.anchor}`)) g.setParent(it.id, `grp:${it.place.anchor}`);
    }

    const routed = new Map(); // edge id -> [v, w]
    for (const e of this.edges.values()) {
      const a = nodeOf(e.from), b = nodeOf(e.to);
      if (!a || !b || a === b) continue;
      const rev = reversed(a, b);
      const { w, h } = edgeLabelSize(e.label);
      const weight = cores.has(a) || cores.has(b) ? 3 : 2;
      const [v, wv] = rev ? [b, a] : [a, b];
      g.setEdge(v, wv, { weight, minlen: 1, width: w, height: h, labelpos: "c" }, e.id);
      routed.set(e.id, [v, wv]);
    }
    // "near" hints for things without any connection.
    const connected = new Set();
    for (const [a, b] of links) { connected.add(a); connected.add(b); }
    for (const x of [...comps, ...items]) {
      if (!g.hasNode(x.id) || connected.has(x.id) || !x.near) continue;
      const n = nodeOf(x.near);
      if (n && n !== x.id && g.hasNode(n)) g.setEdge(n, x.id, { weight: 1, minlen: 1 }, `near-${x.id}`);
    }

    if (root) this.treeLayout(g, { root, links, reversed, blocks, sizes, routed, nodeOf });
    else dagre.layout(g);

    const rects = new Map(); // drawable id -> {x,y,w,h}
    const blockRects = new Map(); // comp id -> rect of the whole block
    const placeBlock = (c, bx, by) => {
      const b = blocks.get(c.id);
      const { w, h } = sizes.get(c.id);
      const cx = bx + b.ox, cy = by + b.oy;
      rects.set(c.id, { x: Math.round(cx), y: Math.round(cy), w, h });
      blockRects.set(c.id, { x: Math.round(bx), y: Math.round(by), w: b.w, h: b.h });
      for (const [iid, p] of b.parts) {
        const s = sizes.get(iid);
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

    // Boxes the user dragged keep their spot; their attachments come along.
    for (const c of comps) {
      const pin = this.pinned.get(c.id);
      const r = rects.get(c.id);
      if (!pin || !r) continue;
      const dx = pin.x - r.x, dy = pin.y - r.y;
      const b = blockRects.get(c.id);
      placeBlock(c, b.x + dx, b.y + dy);
    }

    // Edges follow the routes the layout found, so two arrows between the
    // same boxes (one each way) run side by side and their labels don't sit
    // on top of each other. Ends are trimmed to the actual shapes.
    const edgeRoutes = new Map();
    for (const e of this.edges.values()) {
      const r = routed.get(e.id);
      if (!r || this.pinned.has(e.from) || this.pinned.has(e.to)) continue;
      const ge = g.edge({ v: r[0], w: r[1], name: e.id });
      if (!ge?.points) continue;
      let pts = ge.points.map((p) => [Math.round(p.x), Math.round(p.y)]);
      const na = g.node(nodeOf(e.from));
      const d0 = Math.hypot(pts[0][0] - na.x, pts[0][1] - na.y), d1 = Math.hypot(pts.at(-1)[0] - na.x, pts.at(-1)[1] - na.y);
      if (d1 < d0) pts.reverse();
      const label = e.label && ge.x != null ? { x: Math.round(ge.x), y: Math.round(ge.y) } : null;
      pts = centerOn(pts, label);
      edgeRoutes.set(e.id, { pts, label, elbow: !!ge.elbow });
    }

    // Everything placed relative to something that isn't a box side: moved
    // boxes, things next to notes, groups or other items, things inside or
    // over a box, and items the user dragged.
    const obstacles = (self) => [...rects].filter(([id]) => id !== self).map(([, r]) => r);
    const pending = [];
    for (const c of comps) if (movedComp(c)) pending.push({ kind: "comp", x: c });
    for (const it of items) if (!rects.has(it.id) && it.type !== "raw") pending.push({ kind: "item", x: it });
    const frameRect = (gid) => {
      const grp = this.groups.get(gid);
      const ms = grp.members.map((m) => blockRects.get(m) || rects.get(m)).filter(Boolean);
      if (!ms.length) return null;
      const x1 = Math.min(...ms.map((m) => m.x)) - 32, y1 = Math.min(...ms.map((m) => m.y)) - 52;
      const x2 = Math.max(...ms.map((m) => m.x + m.w)) + 32, y2 = Math.max(...ms.map((m) => m.y + m.h)) + 32;
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    };
    const anchorRect = (id) => rects.get(id) || (this.groups.has(id) ? frameRect(id) : null) || noteRects.get(id) || edgeLabelRect(id);
    const noteRects = new Map();
    const edgeLabelRect = (id) => {
      const r = edgeRoutes.get(id);
      if (r?.label) {
        const s = edgeLabelSize(this.edges.get(id).label);
        return { x: r.label.x - s.w / 2, y: r.label.y - s.h / 2, w: s.w, h: s.h };
      }
      const e = this.edges.get(id);
      if (!e) return null;
      const a = rects.get(e.from), b = rects.get(e.to);
      if (!a || !b) return null;
      const mx = (a.x + a.w / 2 + b.x + b.w / 2) / 2, my = (a.y + a.h / 2 + b.y + b.h / 2) / 2;
      return { x: mx - 10, y: my - 10, w: 20, h: 20 };
    };
    for (let pass = 0; pass < 6 && pending.length; pass++) {
      for (let i = 0; i < pending.length; i++) {
        const p = pending[i];
        // Already placed along with the box it hangs on.
        if (p.kind === "item" && rects.has(p.x.id)) { pending.splice(i--, 1); continue; }
        const pin = this.pinned.get(p.x.id);
        const place = p.x.place;
        let ar = place ? anchorRect(place.anchor) : null;
        if (place && !ar && !pin) continue; // anchor not placed yet
        if (p.kind === "comp") {
          const b = blocks.get(p.x.id);
          const own = new Set([p.x.id, ...b.parts.keys()]);
          const r = pin ? { x: pin.x - b.ox, y: pin.y - b.oy } : placeRel(ar, place, b.w, b.h, [...rects].filter(([id]) => !own.has(id)).map(([, v]) => v));
          placeBlock(p.x, r.x, r.y);
        } else {
          const s = sizes.get(p.x.id);
          let r;
          if (pin) r = { x: pin.x, y: pin.y };
          else if (ar) r = placeRel(ar, place, s.w, s.h, obstacles(p.x.id));
          else {
            // Nothing to go next to: start a spot to the right of the drawing.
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
      const s = sizes.get(it.id);
      const ar = it.anchor ? anchorRect(it.anchor) : null;
      const pin = this.pinned.get(it.id);
      const x = pin ? pin.x : (ar ? ar.x : 0), y = pin ? pin.y : (ar ? ar.y : 0);
      rects.set(it.id, { x, y, w: s.w, h: s.h });
    }

    const components = comps.filter((c) => rects.has(c.id)).map((c) => {
      const imp = IMPORTANCE[c.importance] || IMPORTANCE.normal;
      return {
        ...c, ...rects.get(c.id), label: this.componentLabel(c), core: cores.has(c.id),
        fontSize: imp.font, strokeWidth: imp.stroke, style: KINDS[c.kind], highlight: this.highlights.has(c.id),
      };
    });

    const edges = [...this.edges.values()].map((e) => {
      const route = edgeRoutes.get(e.id);
      const a = rects.get(e.from), b = rects.get(e.to);
      if (!route || !a || !b) return { ...e };
      const pts = route.pts.map((p) => [...p]);
      // Trim the ends to the real shapes (a block can be bigger than its box).
      if (pts.length >= 2) {
        pts[0] = clipRect(a, pts[1]);
        pts[pts.length - 1] = clipRect(b, pts[pts.length - 2]);
      }
      const label = route.label;
      return { ...e, points: pts, elbow: route.elbow, labelBox: label ? (({ w, h }) => ({ x: label.x - w / 2, y: label.y - h / 2, w, h }))(edgeLabelSize(e.label)) : null };
    });

    const liveGroups = [...this.groups.values()].filter((grp) => grp.members.some((m) => rects.has(m)));
    // A frame also takes in what was placed next to its members (a list under
    // a box, a line under that list), unless it went outside on purpose.
    const tagAlong = (gid) => {
      const inside = new Set(this.groups.get(gid).members);
      let grew = true;
      while (grew) {
        grew = false;
        for (const it of items) {
          if (inside.has(it.id) || !it.place || it.place.side === "inside" && it.place.anchor === gid) continue;
          if (inside.has(it.place.anchor) && !groupOfAny(it.id)) { inside.add(it.id); grew = true; }
        }
      }
      return inside;
    };
    const groupOfAny = (id) => [...this.groups.values()].some((g) => g.members.includes(id));
    const frames = new Map(liveGroups.map((grp) => {
      const ms = [...tagAlong(grp.id)].map((m) => blockRects.get(m) || rects.get(m)).filter(Boolean);
      for (const it of items) if (it.place?.side === "inside" && it.place.anchor === grp.id && rects.has(it.id)) ms.push(rects.get(it.id));
      const x1 = Math.min(...ms.map((m) => m.x)) - 32, y1 = Math.min(...ms.map((m) => m.y)) - 52;
      const x2 = Math.max(...ms.map((m) => m.x + m.w)) + 32, y2 = Math.max(...ms.map((m) => m.y + m.h)) + 32;
      return [grp.id, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }];
    }));
    const groupOf = (id) => liveGroups.find((grp) => grp.members.includes(id))?.id;

    const notes = this.placeNotes({ rects, components, edges, frames, groupOf, anchorRect });
    for (const n of notes) noteRects.set(n.id, n);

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

    const outItems = items.filter((it) => rects.has(it.id)).map((it) => ({
      ...it, ...rects.get(it.id), content: this.itemText(it), highlight: this.highlights.has(it.id),
    }));

    const marks = [...this.marks.values()].map((m) => {
      const r = anchorRect(m.target) || noteRects.get(m.target);
      return r ? { ...m, x: r.x, y: r.y, w: r.w, h: r.h } : null;
    }).filter(Boolean);

    return this.lastLayout = {
      rev: ++this.rev, direction: this.direction, root: this.root, components, edges, groups, notes, items: outItems, marks,
      order: Object.fromEntries(this.order), files: [...this.files.values()],
    };
  }

  // A note goes right next to what it talks about, in the first free spot
  // around it, the way you'd scribble beside a box rather than in a corner.
  placeNotes({ rects, components, edges, frames, groupOf, anchorRect }) {
    const placed = [];
    const boxes = [...rects.values()];
    const labels = edges.filter((e) => e.labelBox).map((e) => e.labelBox);
    const segs = [];
    for (const e of edges) {
      if (!e.points) continue;
      for (let i = 1; i < e.points.length; i++) segs.push([e.points[i - 1], e.points[i]]);
    }
    const gap = 30;
    const preferBelow = !(this.direction === "TB" || this.direction === "BT");
    const out = [];

    for (const n of this.notes.values()) {
      const { w, h } = noteSize(n.text);
      const t = rects.get(n.target) || frames.get(n.target) || anchorRect(n.target);
      if (!t) continue;
      if (n.place) {
        const ar = anchorRect(n.place.anchor) || t;
        const r = placeRel(ar, n.place, w, h, [...boxes, ...placed]);
        const spot = { x: Math.round(r.x), y: Math.round(r.y), w, h };
        placed.push(spot); boxes.push(spot);
        out.push({ ...n, ...spot });
        continue;
      }
      const ownGroup = this.components.has(n.target) || this.items.has(n.target) ? groupOf(n.target) : n.target;
      const own = ownGroup && frames.get(ownGroup);
      const members = new Set(ownGroup ? (this.groups.get(ownGroup)?.members || []) : []);
      // A note on a box inside a frame stretches the frame; don't let that
      // stretch swallow boxes that aren't in the group.
      const stretchHits = (r) => {
        if (!own) return false;
        const x1 = Math.min(own.x, r.x - 16), y1 = Math.min(own.y, r.y - 16);
        const f = { x: x1, y: y1, w: Math.max(own.x + own.w, r.x + r.w + 16) - x1, h: Math.max(own.y + own.h, r.y + r.h + 16) - y1 };
        return [...rects].some(([id, c]) => !members.has(id) && overlaps(f, c, 8) && !overlaps(own, c, 0)) ||
          [...frames].some(([gid, g]) => gid !== ownGroup && overlaps(f, g, 8));
      };
      const blocked = (r) =>
        boxes.some((b) => overlaps(r, b, 22)) ||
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
      out.push({ ...n, ...spot });
    }
    return out;
  }

  // ---- reading -----------------------------------------------------------

  summary() {
    const lines = [];
    if (!this.components.size && !this.items.size && !this.userSummary.length) return "The board is empty.";
    const lookStr = (l) => {
      const keys = Object.entries(l || {}).filter(([k]) => k !== "layer");
      return keys.length ? ` {${keys.map(([k, v]) => `${k}: ${v}`).join(", ")}}` : "";
    };
    const placeStr = (p) => (p ? ` ${p.side} ${p.anchor}` : "");
    const groupOf = (id) => [...this.groups.values()].find((g) => g.members.includes(id));
    if (this.components.size) {
      lines.push("Components:");
      for (const c of this.components.values()) {
        const grp = groupOf(c.id);
        lines.push(`- ${c.id}: "${c.label}" (${c.kind}${c.importance && c.importance !== "normal" ? `, ${c.importance}` : ""})${c.icon ? ` icon ${c.icon}` : ""}${grp ? ` in group ${grp.id}` : ""}${placeStr(c.place)}${lookStr(c.look)}${this.pinned.has(c.id) ? " [moved by user]" : ""}`);
      }
    }
    if (this.items.size) {
      lines.push("Drawn items:");
      for (const it of this.items.values()) {
        const what = it.type === "raw" ? `${it.elements.length} raw elements` : it.type === "image" ? "image" : `"${this.itemText(it).replace(/\n/g, " / ")}"`;
        const grp = groupOf(it.id);
        lines.push(`- ${it.id}: ${it.type} ${what}${placeStr(it.place)}${it.anchor ? ` relative to ${it.anchor}` : ""}${grp ? ` in group ${grp.id}` : ""}${lookStr(it.look)}`);
      }
    }
    if (this.edges.size) {
      lines.push("Connections:");
      for (const e of this.edges.values()) lines.push(`- ${e.id}: ${e.from} -> ${e.to}${e.label ? ` "${e.label}"` : ""}${e.style === "dashed" ? " (dashed)" : ""}${lookStr(e.look)}`);
    }
    if (this.groups.size) {
      lines.push("Groups:");
      for (const g of this.groups.values()) lines.push(`- ${g.id}: "${g.label}" = [${g.members.join(", ")}]${lookStr(g.look)}`);
    }
    if (this.notes.size) {
      lines.push("Notes:");
      for (const n of this.notes.values()) lines.push(`- ${n.id} on ${n.target}: "${n.text}"`);
    }
    if (this.marks.size) {
      lines.push("Marks:");
      for (const m of this.marks.values()) lines.push(`- ${m.mark} on ${m.target}`);
    }
    // Where things actually are, so what Claude says about the picture
    // ("BigQuery on the left") matches what the user sees.
    const L = this.layout();
    const placed = [
      ...L.components.map((c) => ({ id: c.id, x: c.x, y: c.y, w: c.w, h: c.h })),
      ...L.items.map((i) => ({ id: i.id, x: i.x, y: i.y, w: i.w, h: i.h })),
      ...L.notes.map((n) => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h })),
    ].filter((r) => [r.x, r.y, r.w, r.h].every(Number.isFinite));
    if (placed.length) {
      const x1 = Math.min(...placed.map((r) => r.x)), x2 = Math.max(...placed.map((r) => r.x + r.w));
      const y1 = Math.min(...placed.map((r) => r.y)), y2 = Math.max(...placed.map((r) => r.y + r.h));
      const third = (v, a, b, names) => (b - a < 1 ? names[1] : names[Math.min(2, Math.floor(((v - a) / (b - a)) * 3))]);
      const mode = this.root ? `a tree hanging ${{ TB: "down", BT: "up", LR: "right", RL: "left" }[this.direction]} from ${this.root}` : `flowing ${{ LR: "left to right", RL: "right to left", TB: "top to bottom", BT: "bottom to top" }[this.direction]}`;
      lines.push(`Where things are, as drawn (layout: ${mode}; x grows right, y grows down):`);
      for (const r of placed) {
        const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
        const row = third(cy, y1, y2, ["top", "middle", "bottom"]), col = third(cx, x1, x2, ["left", "centre", "right"]);
        lines.push(`- ${r.id}: ${row === "middle" && col === "centre" ? "centre" : `${row} ${col}`} (x ${Math.round(r.x - x1)}, y ${Math.round(r.y - y1)}, ${Math.round(r.w)}x${Math.round(r.h)})`);
      }
    }
    if (this.userSummary.length) {
      lines.push("Drawn by the user:");
      for (const u of this.userSummary) lines.push(`- ${u.desc}`);
    }
    return lines.join("\n");
  }
}
