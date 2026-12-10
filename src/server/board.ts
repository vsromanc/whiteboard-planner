// Board model and automatic layout.
//
// Claude never places shapes by coordinates. It adds components, connections,
// groups and notes; this module keeps that semantic model and computes the
// positions with dagre. The browser page diffs each new layout against what is
// on screen and animates the difference, so moving boxes, new boxes and new
// arrows all appear gradually.

import dagre, { graphlib, type EdgeLabel } from "@dagrejs/dagre";
import type {
  Align,
  BoardLayout,
  Direction,
  EdgeStyle,
  FontSizeChoice,
  Importance,
  ItemType,
  Kind,
  KindStyle,
  LayerOrder,
  LayoutComponent,
  LayoutDrawing,
  LayoutEdge,
  LayoutFile,
  LayoutGroup,
  LayoutItem,
  LayoutMark,
  LayoutNote,
  Look,
  MarkKind,
  NormalizedPlace,
  PlaceInput,
  Point,
  Rect,
  Side,
  Size,
  UserBoardSummaryEntry,
  ViewportInfo,
} from "../shared/types.js";

export const KIND_NAMES = [
  "service",
  "database",
  "queue",
  "cache",
  "client",
  "storage",
  "external",
  "generic",
  "decision",
] as const;

export const KINDS: Record<Kind, KindStyle> = {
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
export const COLORS: Record<string, { stroke: string; bg: string }> = {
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
export const ICONS: Record<string, string> = {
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

export function iconFor(icon: string | undefined | null): string {
  if (!icon) return "";
  const k = String(icon).trim();
  return ICONS[k.toLowerCase()] || (/[^\x00-\x7f]/.test(k) && k.length <= 8 ? k : "");
}

export const FONT_SIZES: Record<FontSizeChoice, number> = { small: 16, medium: 20, large: 28, xl: 36 };
export const SIDES = ["below", "above", "left", "right", "inside", "over"] as const;
export const ITEM_TYPES = [
  "text",
  "list",
  "sticky",
  "rectangle",
  "ellipse",
  "diamond",
  "icon",
  "line",
  "arrow",
  "freedraw",
  "image",
] as const;

function resolveFontSize(v: Look["font_size"], fallback: number): number {
  if (typeof v === "number") return v;
  if (v && v in FONT_SIZES) return FONT_SIZES[v];
  return fallback;
}

function slug(s: string): string {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "item";
}

// Models often send a literal backslash-n instead of a newline. Normalize, and
// turn "- " / "* " list markers into bullets.
export function cleanText(t: string | undefined | null): string {
  return String(t ?? "")
    .replace(/\\n/g, "\n")
    .split("\n")
    .map((l) => l.trim().replace(/^[-*]\s+/, "• "))
    .filter((l, i, a) => l || (i > 0 && i < a.length - 1))
    .join("\n");
}

function formatEdgeLabel(label: string | undefined): string | undefined {
  if (!label) return undefined;
  const cleaned = cleanText(label).trim();
  return cleaned ? wrap(cleaned, 14) : undefined;
}

// Wrap on word boundaries so the board never breaks a word in half.
export function wrap(text: string, max: number): string {
  const out: string[] = [];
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
export const IMPORTANCE: Record<Importance, { scale: number; font: number; stroke: number }> = {
  core: { scale: 1.3, font: 26, stroke: 3 },
  normal: { scale: 1, font: 20, stroke: 2 },
  detail: { scale: 0.85, font: 16, stroke: 1.5 },
};

function sizeFor(label: string, kind: Kind, importance: Importance = "normal"): Size {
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
  return { w: Math.round(Math.max(140 * s, tw + 48 * s)), h: Math.round(Math.max(64 * s, th + 36 * s)) };
}

function noteSize(text: string): Size {
  const lines = String(text).split("\n");
  const longest = Math.max(...lines.map((l) => l.length));
  return { w: Math.round(Math.max(160, longest * 10.8 + 36)), h: Math.round(lines.length * 21 + 32) };
}

const EDGE_FONT_W = 10.8; // 16px Excalifont
function edgeLabelSize(label: string | undefined): Size {
  if (!label) return { w: 0, h: 0 };
  const lines = String(label).split("\n");
  return { w: Math.round(Math.max(...lines.map((l) => l.length)) * EDGE_FONT_W + 16), h: lines.length * 20 + 8 };
}

// ---- geometry helpers for placing notes ----------------------------------

const overlaps = (a: Rect, b: Rect, pad = 0): boolean =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

function segHitsRect([x1, y1]: Point, [x2, y2]: Point, r: Rect): boolean {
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
function centerOn(points: Point[], label: { x: number; y: number } | null): Point[] {
  if (!label || points.length < 2) return points;
  let best = 0;
  let bd = Infinity;
  points.forEach(([x, y], i) => {
    const d = Math.hypot(x - label.x, y - label.y);
    if (d < bd) { bd = d; best = i; }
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
      if (d < sd) { sd = d; si = i; }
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
      if (d > ld) { ld = d; li = i; }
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
function placeRel(a: Rect, place: NormalizedPlace, w: number, h: number, obstacles: Rect[]): { x: number; y: number } {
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
function clipRect(r: Rect, p: Point): Point {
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

const textSize = (text: string, f: number): Size => {
  const lines = String(text).split("\n");
  const longest = Math.max(1, ...lines.map((l) => [...l].length));
  return { w: Math.round(longest * f * 0.68 + 12), h: Math.round(lines.length * f * 1.25 + 8) };
};

const shapeKind: Record<"rectangle" | "ellipse" | "diamond", Kind> = {
  rectangle: "generic",
  ellipse: "database",
  diamond: "decision",
};
const sizeImportance: Record<FontSizeChoice, Importance> = {
  small: "detail",
  medium: "normal",
  large: "core",
  xl: "core",
};

export interface BoardDrawing {
  id: string;
  title: string;
  direction: Direction;
  root: string | null;
  explicit: boolean;
  createdAt: number;
  lastAdded?: string | null;
}

export interface BoardComponent {
  id: string;
  label: string;
  kind: Kind;
  importance: Importance;
  near?: string;
  icon: string;
  look: Look;
  place?: NormalizedPlace;
  drawing?: string;
}

export interface BoardEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  style: EdgeStyle;
  look: Look;
}

export interface BoardGroup {
  id: string;
  label: string;
  members: string[];
  look: Look;
}

export interface BoardNote {
  id: string;
  target: string;
  text: string;
  place?: NormalizedPlace;
  look?: Look;
}

export interface BoardItem {
  id: string;
  type: ItemType | "raw";
  text?: string;
  title?: string;
  items?: string[];
  icon?: string;
  points?: Point[];
  width?: number;
  height?: number;
  place?: NormalizedPlace;
  near?: string;
  look?: Look;
  drawing?: string;
  fileId?: string;
  aspect?: number;
  elements?: Array<Record<string, unknown> & { type: string; x?: number; y?: number; width?: number; height?: number }>;
  anchor?: string;
}

export interface BoardMark {
  id: string;
  target: string;
  mark: MarkKind;
  color?: string;
}

export interface InlineConnectionInput {
  from?: string;
  to?: string;
  label?: string;
  style?: EdgeStyle;
  look?: Look;
}

export interface AddComponentInput {
  id?: string;
  label: string;
  kind?: Kind;
  near?: string;
  importance?: Importance;
  icon?: string;
  look?: Look;
  place?: PlaceInput;
  drawing?: string;
  connections?: InlineConnectionInput[];
}

export interface DrawItemInput {
  id?: string;
  type?: ItemType;
  text?: string;
  title?: string;
  items?: string[];
  icon?: string;
  points?: number[][];
  width?: number;
  height?: number;
  src?: string;
  place?: PlaceInput;
  look?: Look;
  drawing?: string;
}

export interface DrawRawInput {
  id?: string;
  elements: Array<Record<string, unknown>>;
  relative_to?: string;
  drawing?: string;
}

export interface NewDrawingInput {
  id?: string;
  title: string;
  direction?: Direction;
  link_from?: string;
}

export interface SwitchDrawingInput {
  id: string;
  title?: string;
}

export interface ConnectInput {
  from: string;
  to: string;
  label?: string;
  style?: EdgeStyle;
  look?: Look;
}

export interface GroupInput {
  id?: string;
  label: string;
  members: string[];
  look?: Look;
}

export interface AnnotateInput {
  target: string;
  text: string;
  side?: "below" | "above" | "left" | "right";
}

export interface MarkInput {
  target: string;
  mark: MarkKind | "clear";
  color?: string;
}

export interface MoveInput {
  id: string;
  relative_to: string;
  side?: Side;
  gap?: number;
  align?: Align;
}

export interface UpdateInput {
  id: string;
  label?: string;
  kind?: Kind;
  text?: string;
  importance?: Importance;
  icon?: string;
  items?: string[];
  title?: string;
}

export interface SetLayoutInput {
  direction?: Direction;
  root?: string;
  reset_positions?: boolean;
  drawing?: string;
}

export interface SerializedBoardState {
  version: 1;
  title?: string;
  direction: Direction;
  root: string | null;
  activeDrawing?: string;
  drawings?: BoardDrawing[];
  components: BoardComponent[];
  edges: BoardEdge[];
  groups: BoardGroup[];
  notes: BoardNote[];
  items: BoardItem[];
  marks: BoardMark[];
  order: Array<[string, LayerOrder]>;
  pinned: Array<[string, { x: number; y: number }]>;
  files: Array<LayoutFile & { aspect?: number }>;
  userElements: unknown[];
  userSummary: UserBoardSummaryEntry[];
}

interface BlockLayout {
  w: number;
  h: number;
  ox: number;
  oy: number;
  parts: Map<string, { rx: number; ry: number }>;
}

type DagreEdgeData = EdgeLabel & {
  elbow?: boolean;
  x?: number;
  y?: number;
  points?: Array<{ x: number; y: number }>;
};

export class Board {
  drawings!: Map<string, BoardDrawing>;
  activeDrawing!: string;
  drawingOrigins!: Map<string, { x: number; y: number }>;
  components!: Map<string, BoardComponent>;
  edges!: Map<string, BoardEdge>;
  groups!: Map<string, BoardGroup>;
  notes!: Map<string, BoardNote>;
  items!: Map<string, BoardItem>;
  marks!: Map<string, BoardMark>;
  order!: Map<string, LayerOrder>;
  pinned!: Map<string, { x: number; y: number }>;
  highlights!: Set<string>;
  direction!: Direction;
  root!: string | null;
  lastLayout!: BoardLayout | null;
  userElements!: unknown[];
  userSummary!: UserBoardSummaryEntry[];
  files!: Map<string, LayoutFile & { aspect?: number }>;
  rev!: number;
  lastAdded!: string | null;
  sides!: Map<string, "flip" | "keep">;
  defaultDrawingTitle!: string;
  viewport!: ViewportInfo | null;

  constructor() {
    this.viewport = null;
    this.reset();
  }

  reset(): void {
    this.viewport ??= null;
    this.drawings = new Map();
    this.activeDrawing = "main";
    this.drawingOrigins = new Map();
    this.defaultDrawingTitle = "Overview";
    this.components = new Map();
    this.edges = new Map();
    this.groups = new Map();
    this.notes = new Map();
    this.items = new Map();
    this.marks = new Map();
    this.order = new Map();
    this.pinned = new Map();
    this.highlights = new Set();
    this.direction = "LR";
    this.root = null;
    this.lastLayout = null;
    this.userElements = [];
    this.userSummary = [];
    this.files = new Map();
    this.rev = 0;
    this.lastAdded = null;
    this.sides = new Map();
  }

  /** Migrate state left behind by an older hot-reloaded Board instance. */
  ensureMigrated(defaultTitle?: string): void {
    if (this.viewport === undefined) this.viewport = null;
    if (!(this.drawings instanceof Map)) this.drawings = new Map();
    if (!this.activeDrawing) this.activeDrawing = "main";
    if (!(this.drawingOrigins instanceof Map)) this.drawingOrigins = new Map();
    if (!this.defaultDrawingTitle) this.defaultDrawingTitle = "Overview";
    if (defaultTitle && defaultTitle !== "Overview") this.defaultDrawingTitle = defaultTitle;
    const resolvedTitle = defaultTitle || this.defaultDrawingTitle || "Overview";
    if (this.drawings.size === 0 && (this.components.size > 0 || this.items.size > 0)) {
      this.drawings.set("main", {
        id: "main",
        title: resolvedTitle,
        direction: this.direction || "LR",
        root: this.root ?? null,
        explicit: false,
        createdAt: Date.now(),
        lastAdded: this.lastAdded ?? null,
      });
      this.activeDrawing = "main";
    }
    const fallback = this.activeDrawing || "main";
    for (const c of this.components.values()) if (!c.drawing) c.drawing = fallback;
    for (const it of this.items.values()) if (!it.drawing) it.drawing = fallback;
  }

  // ---- lookups -----------------------------------------------------------

  has(id: string): boolean {
    return this.components.has(id) || this.items.has(id) || this.groups.has(id) || this.notes.has(id) || this.edges.has(id);
  }

  resolveDrawing(rawId: string | null | undefined): BoardDrawing | null {
    if (rawId == null) return null;
    const raw = String(rawId).trim();
    if (!raw) return null;
    const direct = this.drawings.get(raw) || this.drawings.get(slug(raw));
    if (direct) return direct;
    const lower = raw.toLowerCase();
    for (const d of this.drawings.values()) {
      if (d.title.toLowerCase() === lower) return d;
    }
    return null;
  }

  newDrawingId(base: string): string {
    const id = slug(base);
    if (!this.drawings.has(id) && !this.has(id)) return id;
    let n = 2;
    while (this.drawings.has(`${id}-${n}`) || this.has(`${id}-${n}`)) n++;
    return `${id}-${n}`;
  }

  ensureDrawing(rawId?: string, defaultTitle = this.defaultDrawingTitle || "Overview"): BoardDrawing {
    this.ensureMigrated(defaultTitle);
    if (rawId !== undefined && rawId !== "") {
      const found = this.resolveDrawing(rawId);
      if (!found) {
        const list = [...this.drawings.values()].map((d) => `${d.id} ("${d.title}")`).join(", ") || "none";
        throw new Error(`Unknown drawing "${rawId}". Existing drawings: ${list}. Call new_drawing to create one.`);
      }
      return found;
    }
    if (this.drawings.size === 0) {
      const d: BoardDrawing = {
        id: "main",
        title: defaultTitle,
        direction: this.direction || "LR",
        root: this.root ?? null,
        explicit: false,
        createdAt: Date.now(),
        lastAdded: this.lastAdded ?? null,
      };
      this.drawings.set("main", d);
      this.activeDrawing = "main";
      return d;
    }
    return this.drawings.get(this.activeDrawing) || [...this.drawings.values()][0]!;
  }

  drawingOf(id: string): string | null {
    if (this.components.has(id)) return this.components.get(id)!.drawing || this.activeDrawing || "main";
    if (this.items.has(id)) return this.items.get(id)!.drawing || this.activeDrawing || "main";
    if (this.groups.has(id)) {
      for (const m of this.groups.get(id)!.members) {
        const d = this.drawingOf(m);
        if (d) return d;
      }
    }
    if (this.notes.has(id)) return this.drawingOf(this.notes.get(id)!.target);
    if (this.edges.has(id)) return this.drawingOf(this.edges.get(id)!.from);
    return null;
  }

  resolve(id: string | null | undefined, preferredDrawing?: string): string | null {
    if (id == null) return null;
    const raw = String(id);
    const s = slug(raw);
    if (preferredDrawing) {
      for (const cand of [raw, s]) {
        if (this.has(cand) && this.drawingOf(cand) === preferredDrawing) return cand;
      }
      const scoped = `${preferredDrawing}-${s}`;
      if (this.has(scoped) && this.drawingOf(scoped) === preferredDrawing) return scoped;
    }
    for (const cand of [raw, s]) if (this.has(cand)) return cand;
    return null;
  }

  must(id: string, what = "anything", preferredDrawing?: string): string {
    const r = this.resolve(id, preferredDrawing);
    if (!r) throw new Error(`Nothing on the board has id "${id}" (looking for ${what}). Call read_board to see the ids.`);
    return r;
  }

  newId(base: string): string {
    const id = slug(base);
    if (!this.has(id)) return id;
    let n = 2;
    while (this.has(`${id}-${n}`)) n++;
    return `${id}-${n}`;
  }

  normPlace(place: PlaceInput | undefined, preferredDrawing?: string): NormalizedPlace | undefined {
    if (!place || !place.relative_to) return undefined;
    const anchor = this.must(place.relative_to, "the thing to place it next to", preferredDrawing);
    const side: Side = place.side && SIDES.includes(place.side) ? place.side : "below";
    return { anchor, side, gap: Number.isFinite(place.gap) ? place.gap : undefined, align: place.align };
  }

  private normalizeLook(look: Look | undefined): Look {
    const out: Look = { ...(look || {}) };
    if (typeof out.link === "string") {
      const m = /^#drawing:(.+)$/i.exec(out.link.trim());
      if (m) {
        const d = this.resolveDrawing(m[1]);
        out.link = d ? `#drawing:${d.id}` : `#drawing:${slug(m[1])}`;
      }
    }
    return out;
  }

  // ---- drawings & mutations --------------------------------------------

  newDrawing(
    { id: rawId, title, direction, link_from }: NewDrawingInput,
    defaultMainTitle = this.defaultDrawingTitle || "Overview",
  ): { id: string; title: string; linkedFrom?: string } {
    this.ensureMigrated(defaultMainTitle);
    const cleanTitle = cleanText(title).trim() || `Drawing ${this.drawings.size + 1}`;
    const id = rawId ? this.newDrawingId(rawId) : this.newDrawingId(cleanTitle);
    const onlyEmptyImplicit =
      this.components.size === 0 &&
      this.items.size === 0 &&
      (this.drawings.size === 0 || (this.drawings.size === 1 && ![...this.drawings.values()][0]!.explicit));
    if (onlyEmptyImplicit) {
      this.drawings.clear();
    } else if (this.drawings.size === 0) {
      const main = this.ensureDrawing(undefined, defaultMainTitle);
      main.explicit = true;
    } else {
      for (const existing of this.drawings.values()) existing.explicit = true;
    }
    const dir: Direction = direction || "LR";
    const d: BoardDrawing = {
      id,
      title: cleanTitle,
      direction: dir,
      root: null,
      explicit: true,
      createdAt: Date.now(),
      lastAdded: null,
    };
    this.drawings.set(id, d);
    this.activeDrawing = id;
    this.direction = d.direction;
    this.root = d.root;

    let linkedFrom: string | undefined;
    if (link_from) {
      const fromId = this.must(link_from, "the element to link from");
      this.restyle(fromId, { link: `#drawing:${id}` });
      linkedFrom = fromId;
    }
    return { id, title: cleanTitle, ...(linkedFrom ? { linkedFrom } : {}) };
  }

  switchDrawing({ id: rawId, title }: SwitchDrawingInput): { id: string; title: string } {
    this.ensureMigrated();
    const d = this.resolveDrawing(rawId);
    if (!d) {
      const list = [...this.drawings.values()].map((x) => `${x.id} ("${x.title}")`).join(", ") || "none";
      throw new Error(`Unknown drawing "${rawId}". Existing drawings: ${list}.`);
    }
    this.activeDrawing = d.id;
    this.direction = d.direction;
    this.root = d.root;
    if (title && title.trim()) {
      d.title = cleanText(title).trim();
      d.explicit = true;
    }
    return { id: d.id, title: d.title };
  }

  clearDrawing(drawingId: string): void {
    const ids = new Set<string>();
    for (const [cid, c] of this.components) if ((c.drawing || this.activeDrawing) === drawingId) ids.add(cid);
    for (const [iid, it] of this.items) if ((it.drawing || this.activeDrawing) === drawingId) ids.add(iid);
    for (const id of [...ids]) {
      if (this.has(id)) this.remove(id);
    }
    for (const [gid, g] of [...this.groups]) {
      if (g.members.length === 0) this.groups.delete(gid);
    }
    const d = this.drawings.get(drawingId);
    if (d) {
      d.lastAdded = null;
      d.root = null;
      if (this.activeDrawing === d.id) this.root = null;
    }
  }

  removeDrawing(drawingId: string): void {
    this.clearDrawing(drawingId);
    this.drawings.delete(drawingId);
    if (this.activeDrawing === drawingId) {
      const first = [...this.drawings.values()][0];
      this.activeDrawing = first ? first.id : "main";
      this.direction = first ? first.direction : "LR";
      this.root = first ? first.root : null;
    }
  }

  pin(id: string, worldX: number, worldY: number): void {
    if (!this.components.has(id) && !this.items.has(id)) return;
    const dId = this.drawingOf(id) || this.activeDrawing || "main";
    const origin = this.drawingOrigins.get(dId) || { x: 0, y: 0 };
    this.pinned.set(id, { x: Math.round(worldX - origin.x), y: Math.round(worldY - origin.y) });
  }

  addComponent({ id: rawId, label, kind = "service", near, importance, icon, look, place, drawing, connections }: AddComponentInput): { id: string; existed: boolean; drawing: string; renamedFrom?: string; connectedEdges?: string[] } {
    const placeAnchorId = place?.relative_to ? this.resolve(place.relative_to, this.activeDrawing) : null;
    const placeAnchorDrawing = placeAnchorId ? this.drawingOf(placeAnchorId) : null;
    const targetDrawing = drawing
      ? this.ensureDrawing(drawing)
      : placeAnchorDrawing
        ? this.ensureDrawing(placeAnchorDrawing)
        : this.ensureDrawing(undefined);

    let id = rawId ? slug(rawId) : slug(label);
    let renamedFrom: string | undefined;
    if (this.items.has(id) || this.groups.has(id)) {
      if (!rawId) id = this.newId(id);
      else throw new Error(`"${id}" is already used by something else on the board; pick another id.`);
    }
    if (this.components.has(id)) {
      const existing = this.components.get(id)!;
      const existingDrawing = existing.drawing || this.activeDrawing || "main";
      if (existingDrawing !== targetDrawing.id) {
        const scoped = `${targetDrawing.id}-${id}`;
        if (this.components.has(scoped) && (this.components.get(scoped)!.drawing || this.activeDrawing) === targetDrawing.id) {
          id = scoped;
        } else {
          renamedFrom = id;
          id = this.newId(scoped);
        }
      }
    }
    if (!KINDS[kind]) kind = "generic";
    const wrappedLabel = wrap(cleanText(label), KINDS[kind].shape === "rectangle" ? 16 : 14);
    const existed = this.components.has(id);
    const old: Partial<BoardComponent> = existed ? (this.components.get(id) ?? {}) : {};
    // Without a hint, a new box goes next to the one drawn just before it
    // in the same drawing, the way you keep drawing where your pen already is.
    const prev = targetDrawing.lastAdded && targetDrawing.lastAdded !== id && this.drawingOf(targetDrawing.lastAdded) === targetDrawing.id
      ? targetDrawing.lastAdded
      : undefined;
    let resolvedNear: string | undefined;
    if (near) {
      const nr = this.resolve(near, targetDrawing.id);
      if (nr && this.drawingOf(nr) === targetDrawing.id) resolvedNear = nr;
    } else {
      const oldNear = old.near && this.drawingOf(old.near) === targetDrawing.id ? old.near : undefined;
      if (oldNear) {
        resolvedNear = oldNear;
      } else if (prev) {
        const prevComp = this.components.get(prev);
        const prevConnected = [...this.edges.values()].some((e) => e.from === prev || e.to === prev);
        const coreInDrawing = [...this.components.values()].find(
          (c) => c.id !== id && (c.drawing || this.activeDrawing) === targetDrawing.id && c.importance === "core",
        );
        resolvedNear = prevComp && prevComp.importance !== "core" && prevConnected && coreInDrawing
          ? coreInDrawing.id
          : prev;
      }
    }
    const resolvedImp: Importance = importance && IMPORTANCE[importance] ? importance : (old.importance || "normal");
    this.components.set(id, {
      id,
      label: wrappedLabel,
      kind,
      importance: resolvedImp,
      near: resolvedNear,
      icon: icon !== undefined ? iconFor(icon) : old.icon || "",
      look: this.normalizeLook({ ...(old.look || {}), ...(look || {}) }),
      place: place ? this.normPlace(place, targetDrawing.id) : old.place,
      drawing: targetDrawing.id,
    });
    const connectedEdges: string[] = [];
    if (connections?.length) {
      for (const conn of connections) {
        const from = conn.from || id;
        const to = conn.to || id;
        if (from === to) {
          throw new Error("Each connection on add_component must specify either 'from' or 'to' pointing to another existing item on the board.");
        }
        const res = this.connect({ from, to, label: conn.label, style: conn.style, look: conn.look });
        connectedEdges.push(res.id);
      }
    }
    if (!existed) {
      this.lastAdded = id;
      targetDrawing.lastAdded = id;
    }
    return {
      id,
      existed,
      drawing: targetDrawing.id,
      ...(renamedFrom ? { renamedFrom } : {}),
      ...(connectedEdges.length ? { connectedEdges } : {}),
    };
  }

  // Anything else you can draw on a whiteboard: text, a list, a sticky note,
  // a plain shape, an icon, a line, a freehand stroke or an image.
  drawItem(
    { id: rawId, type = "text", text, title, items, icon, points, width, height, src, place, look, drawing }: DrawItemInput,
    fileLoader?: (src: string) => (LayoutFile & { aspect?: number }) | null,
  ): { id: string; existed: boolean; drawing: string; renamedFrom?: string } {
    if (!ITEM_TYPES.includes(type)) throw new Error(`Unknown type "${type}". Use one of: ${ITEM_TYPES.join(", ")}.`);
    const placeAnchorId = place?.relative_to ? this.resolve(place.relative_to, this.activeDrawing) : null;
    const placeAnchorDrawing = placeAnchorId ? this.drawingOf(placeAnchorId) : null;
    const targetDrawing = drawing
      ? this.ensureDrawing(drawing)
      : placeAnchorDrawing
        ? this.ensureDrawing(placeAnchorDrawing)
        : this.ensureDrawing(undefined);

    const base = rawId || title || text || (items && items[0]) || type;
    let id = rawId ? slug(rawId) : this.newId(base);
    let renamedFrom: string | undefined;
    if (rawId && this.items.has(id) && (this.items.get(id)!.drawing || this.activeDrawing || "main") !== targetDrawing.id) {
      const scoped = `${targetDrawing.id}-${id}`;
      if (this.items.has(scoped) && (this.items.get(scoped)!.drawing || this.activeDrawing) === targetDrawing.id) {
        id = scoped;
      } else {
        renamedFrom = id;
        id = this.newId(scoped);
      }
    }
    const existed = Boolean(rawId && this.items.has(id));
    if (!existed && this.has(id)) {
      if (rawId) {
        const scoped = `${targetDrawing.id}-${id}`;
        renamedFrom = id;
        id = this.newId(scoped);
      } else {
        throw new Error(`"${id}" is already on the board; use update/style/move to change it, or pick another id.`);
      }
    }
    const old: Partial<BoardItem> = existed ? (this.items.get(id) ?? {}) : {};
    const it: BoardItem = { ...old, id, type, drawing: targetDrawing.id, look: this.normalizeLook({ ...(old.look || {}), ...(look || {}) }) };
    if (text !== undefined) it.text = cleanText(text);
    if (title !== undefined) it.title = cleanText(title);
    if (items !== undefined) it.items = items.map((x) => cleanText(x));
    if (icon !== undefined) it.icon = iconFor(icon) || "";
    if (points !== undefined) it.points = points.map((p) => [Number(p[0]) || 0, Number(p[1]) || 0]);
    if (width !== undefined) it.width = width;
    if (height !== undefined) it.height = height;
    if (place !== undefined) it.place = this.normPlace(place, targetDrawing.id);
    else if (!existed) {
      it.near = targetDrawing.lastAdded && this.drawingOf(targetDrawing.lastAdded) === targetDrawing.id ? targetDrawing.lastAdded : undefined;
    }
    if (type === "list" && !it.items?.length) {
      it.items = String(it.text || "")
        .split(/\n|,\s*/)
        .map((x) => x.replace(/^•\s*/, "").trim())
        .filter(Boolean);
    }
    if (type === "icon" && !it.icon) it.icon = iconFor(text) || "❓";
    if ((type === "line" || type === "arrow" || type === "freedraw") && !(it.points && it.points.length >= 2)) {
      it.points = type === "freedraw" ? [[0, 0], [40, -10], [80, 5], [120, -5]] : [[0, 0], [it.width || 160, 0]];
    }
    if (type === "image") {
      if (src !== undefined && fileLoader) {
        const file = fileLoader(src);
        if (file) {
          this.files.set(file.id, file);
          it.fileId = file.id;
          it.aspect = file.aspect || 1;
        }
      }
      if (!it.fileId) throw new Error("An image needs src: a local file path, an http(s) URL or a data: URL.");
    }
    this.items.set(id, it);
    return { id, existed, drawing: targetDrawing.id, ...(renamedFrom ? { renamedFrom } : {}) };
  }

  // Raw Excalidraw elements, for anything the other tools don't cover.
  // Coordinates are relative to the top-left of relative_to, or absolute.
  drawRaw({ id: rawId, elements, relative_to, drawing }: DrawRawInput): { id: string; drawing: string } {
    const anchorCandidate = relative_to ? this.resolve(relative_to, this.activeDrawing) : null;
    const anchorDrawing = anchorCandidate ? this.drawingOf(anchorCandidate) : null;
    const targetDrawing = drawing
      ? this.ensureDrawing(drawing)
      : anchorDrawing
        ? this.ensureDrawing(anchorDrawing)
        : this.ensureDrawing(undefined);
    const id = rawId ? this.newId(rawId) : this.newId("sketch");
    const anchor = relative_to ? this.must(relative_to, "the anchor", targetDrawing.id) : undefined;
    const allowed = new Set(["rectangle", "ellipse", "diamond", "text", "arrow", "line", "freedraw", "frame"]);
    const els = elements.map((e, i) => {
      const t = String(e.type || "");
      if (!allowed.has(t)) throw new Error(`Element ${i} has type "${String(e.type)}"; use one of ${[...allowed].join(", ")}.`);
      return { ...e, type: t };
    });
    this.items.set(id, { id, type: "raw", elements: els, anchor, drawing: targetDrawing.id });
    return { id, drawing: targetDrawing.id };
  }

  connect({ from: rawFrom, to: rawTo, label, style = "solid", look }: ConnectInput): { id: string } {
    const from = this.resolve(rawFrom, this.activeDrawing);
    const to = this.resolve(rawTo, this.activeDrawing);
    for (const [end, raw] of [[from, rawFrom], [to, rawTo]] as const) {
      if (!end || !(this.components.has(end) || this.items.has(end) || this.notes.has(end))) {
        throw new Error(`Unknown thing "${raw}". Draw it first (add_component or draw), then connect.`);
      }
    }
    const f = from!;
    const t = to!;
    const id = `e-${f}-${t}`;
    const old = this.edges.get(id);
    this.edges.set(id, { id, from: f, to: t, label, style, look: this.normalizeLook({ ...(old?.look || {}), ...(look || {}) }) });
    return { id };
  }

  group({ id: rawId, label, members: rawMembers, look }: GroupInput): { id: string } {
    const id = slug(rawId || label);
    const members = rawMembers.map((m) => this.must(m, "a group member", this.activeDrawing));
    for (const m of members) {
      if (!this.components.has(m) && !this.items.has(m)) throw new Error(`"${m}" can't go in a group; only boxes and drawn items can.`);
    }
    // A thing can only sit in one group for layout purposes.
    for (const g of this.groups.values()) {
      if (g.id !== id) g.members = g.members.filter((m) => !members.includes(m));
    }
    const old = this.groups.get(id);
    this.groups.set(id, { id, label, members, look: this.normalizeLook({ ...(old?.look || {}), ...(look || {}) }) });
    return { id };
  }

  annotate({ target: rawTarget, text: rawText, side }: AnnotateInput): { id: string } {
    const target = this.must(rawTarget, "the thing the note is about", this.activeDrawing);
    const text = wrap(cleanText(rawText), 26);
    if (side) {
      // A note on a chosen side is a sticky placed exactly there.
      const id = this.newId(`n-${target}`);
      this.items.set(id, {
        id,
        type: "sticky",
        text,
        look: {},
        place: { anchor: target, side },
        drawing: this.drawingOf(target) || this.activeDrawing,
      });
      return { id };
    }
    let n = 1;
    while (this.notes.has(`n-${target}-${n}`)) n++;
    const id = `n-${target}-${n}`;
    this.notes.set(id, { id, target, text });
    return { id };
  }

  mark({ target: rawTarget, mark, color }: MarkInput): { id: string | null } {
    const target = this.must(rawTarget, "the thing to mark", this.activeDrawing);
    if (mark === "clear") {
      for (const [k, m] of this.marks) if (m.target === target) this.marks.delete(k);
      return { id: null };
    }
    const id = `m-${target}-${mark}`;
    this.marks.set(id, { id, target, mark, color });
    return { id };
  }

  move({ id: rawId, relative_to, side = "below", gap, align }: MoveInput): void {
    const id = this.must(rawId, "the thing to move", this.activeDrawing);
    const place = this.normPlace({ relative_to, side, gap, align }, this.drawingOf(id) || this.activeDrawing);
    if (!place) throw new Error("Missing relative_to target.");
    if (place.anchor === id) throw new Error("Can't place something relative to itself.");
    this.pinned.delete(id);
    if (this.components.has(id)) this.components.get(id)!.place = place;
    else if (this.items.has(id)) {
      const it = this.items.get(id)!;
      if (it.type === "raw") it.anchor = place.anchor;
      else it.place = place;
    } else if (this.notes.has(id)) this.notes.get(id)!.place = place;
    else throw new Error(`"${id}" can't be moved; move the things it connects instead.`);
  }

  restyle(rawId: string, look: Look): void {
    const id = this.must(rawId, "the thing to style", this.activeDrawing);
    const target = this.components.get(id) || this.items.get(id) || this.edges.get(id) || this.groups.get(id) || this.notes.get(id);
    if (!target) return;
    target.look = this.normalizeLook({ ...(target.look || {}), ...look });
    for (const k of Object.keys(target.look) as Array<keyof Look>) {
      if (target.look[k] === null) delete target.look[k];
    }
    if (look.layer) this.order.set(id, look.layer);
  }

  update({ id: rawId, label, kind, text, importance, icon, items, title }: UpdateInput): void {
    const id = this.resolve(rawId, this.activeDrawing);
    if (!id) {
      const d = this.resolveDrawing(rawId);
      if (d) {
        if (title || label) {
          d.title = cleanText(title || label);
          d.explicit = true;
        }
        return;
      }
      throw new Error(`Nothing on the board has id "${rawId}" (looking for anything). Call read_board to see the ids.`);
    }
    if (this.components.has(id)) {
      const c = this.components.get(id)!;
      if (importance && IMPORTANCE[importance]) c.importance = importance;
      if (kind && KINDS[kind]) c.kind = kind;
      if (label) c.label = wrap(cleanText(label), KINDS[c.kind].shape === "rectangle" ? 16 : 14);
      if (icon !== undefined) c.icon = iconFor(icon);
      return;
    }
    if (this.items.has(id)) {
      const it = this.items.get(id)!;
      if (text !== undefined || label !== undefined) it.text = cleanText(text ?? label);
      if (items !== undefined) it.items = items.map((x) => cleanText(x));
      if (title !== undefined) it.title = cleanText(title);
      if (icon !== undefined) it.icon = iconFor(icon);
      return;
    }
    if (this.groups.has(id)) { if (label) this.groups.get(id)!.label = cleanText(label); return; }
    if (this.notes.has(id)) { if (text || label) this.notes.get(id)!.text = wrap(cleanText(text || label), 26); return; }
    if (this.edges.has(id)) { if (label !== undefined) this.edges.get(id)!.label = label; return; }
  }

  remove(id: string): void {
    const sid = this.resolve(id, this.activeDrawing);
    if (!sid) {
      const d = this.resolveDrawing(id);
      if (d) {
        this.removeDrawing(d.id);
        return;
      }
      throw new Error(`Nothing on the board has id "${id}" (looking for the thing to erase). Call read_board to see the ids.`);
    }
    const dropRefs = (x: string): void => {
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
      for (const d of this.drawings.values()) {
        if (d.root === x) d.root = null;
        if (d.lastAdded === x) d.lastAdded = null;
      }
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

  setLayout({ direction, root, reset_positions, drawing }: SetLayoutInput): void {
    const d = this.ensureDrawing(drawing);
    if (direction) d.direction = direction;
    if (root !== undefined) d.root = root ? this.must(root, "the root of the tree", d.id) : null;
    if (reset_positions) {
      for (const c of this.components.values()) {
        if ((c.drawing || this.activeDrawing) === d.id) {
          c.place = undefined;
          this.pinned.delete(c.id);
          for (const k of [...this.sides.keys()]) if (k.split("|").includes(c.id)) this.sides.delete(k);
        }
      }
      for (const it of this.items.values()) {
        if ((it.drawing || this.activeDrawing) === d.id) this.pinned.delete(it.id);
      }
    }
    if (d.id === this.activeDrawing) {
      this.direction = d.direction;
      this.root = d.root;
    }
  }

  // ---- sizes ---------------------------------------------------------------

  componentLabel(c: BoardComponent): string {
    return c.icon ? `${c.icon}\n${c.label}` : c.label;
  }

  componentSize(c: BoardComponent): Size {
    return sizeFor(this.componentLabel(c), c.kind, c.importance);
  }

  itemText(it: BoardItem): string {
    const f = resolveFontSize(it.look?.font_size, it.look?.font_size_px || 20);
    switch (it.type) {
      case "text": return wrap(it.text || "", f >= 28 ? 28 : 40);
      case "list": {
        const lines = (it.items || []).map((x) => wrap(`• ${x}`, 36));
        return [it.title ? wrap(it.title, 36) : null, ...lines].filter((x): x is string => x != null).join("\n");
      }
      case "sticky": return wrap(it.text || "", 26);
      case "icon": return it.text ? `${it.icon || ""}\n${wrap(it.text, 14)}` : (it.icon || "");
      case "rectangle": case "ellipse": case "diamond": {
        const label = wrap(it.text || "", it.type === "rectangle" ? 18 : 14);
        return it.icon ? `${it.icon}\n${label}` : label;
      }
      default: return it.text || "";
    }
  }

  itemSize(it: BoardItem): Size {
    const f = resolveFontSize(it.look?.font_size, 20);
    const t = this.itemText(it);
    switch (it.type) {
      case "text": case "list": return textSize(t, f);
      case "icon": {
        const s = it.text ? textSize(t, f) : { w: 0, h: 0 };
        return { w: Math.max(56, s.w), h: Math.max(56, s.h + 30) };
      }
      case "sticky": {
        const s = textSize(t, resolveFontSize(it.look?.font_size, 16));
        return { w: Math.max(150, s.w + 24), h: s.h + 24 };
      }
      case "rectangle": case "ellipse": case "diamond": {
        const fsKey = typeof it.look?.font_size === "string" ? it.look.font_size : undefined;
        const imp: Importance = fsKey && fsKey in sizeImportance ? sizeImportance[fsKey] : "normal";
        const s = sizeFor(t || " ", shapeKind[it.type], imp);
        return { w: it.width || s.w, h: it.height || s.h };
      }
      case "line": case "arrow": case "freedraw": {
        const pts = it.points || [[0, 0]];
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        return { w: Math.max(1, Math.max(...xs) - Math.min(...xs)), h: Math.max(1, Math.max(...ys) - Math.min(...ys)) };
      }
      case "image": {
        const aspect = it.aspect || 1;
        const w = it.width || (it.height ? it.height * aspect : 220);
        return { w: Math.round(w), h: Math.round(it.height || w / aspect) };
      }
      case "raw": {
        let x2 = 1;
        let y2 = 1;
        for (const e of it.elements || []) {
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
  coreIds(comps: BoardComponent[] = [...this.components.values()], edges: BoardEdge[] = [...this.edges.values()]): string[] {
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
  hubFlips(links: Array<[string, string]>, cores: Set<string>): Set<string> {
    const flips = new Set<string>(); // "a|b" pair keys whose edges are laid out reversed
    const nbrs = new Map<string, Set<string>>();
    for (const [a, b] of links) {
      if (a === b) continue;
      if (!nbrs.has(a)) nbrs.set(a, new Set());
      if (!nbrs.has(b)) nbrs.set(b, new Set());
      nbrs.get(a)!.add(b);
      nbrs.get(b)!.add(a);
    }
    const pair = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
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
        return this.sides.get(`${c}|${n}`) === "flip" ? (s === "out" ? "in" : "out") : s;
      };
      for (const n of around) {
        const key = `${c}|${n}`;
        if (this.sides.has(key)) continue;
        if ((nbrs.get(n)?.size ?? 0) !== 1) continue;
        let out = 0;
        let inn = 0;
        for (const m of around) {
          if (m === n) continue;
          const counted = this.sides.has(`${c}|${m}`) || (nbrs.get(m)?.size ?? 0) > 1;
          if (counted) sideOf(m) === "out" ? out++ : inn++;
        }
        const s = natural(n);
        const same = s === "out" ? out : inn;
        const other = s === "out" ? inn : out;
        this.sides.set(key, same - other >= 3 ? "flip" : "keep");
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
          const x = queue.shift()!;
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
  treeLayout(
    g: graphlib.Graph,
    {
      direction,
      root,
      links,
      reversed,
      blocks,
      sizes,
      routed,
      nodeOf: nodeOfEnd,
      edges,
    }: {
      direction: Direction;
      root: string;
      links: Array<[string, string]>;
      reversed: (a: string, b: string) => boolean;
      blocks: Map<string, BlockLayout>;
      sizes: Map<string, Size>;
      routed: Map<string, [string, string]>;
      nodeOf: (id: string) => string | null;
      edges: BoardEdge[];
    },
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
    const seen = new Set<string>([root]);
    const queue = [root];
    while (queue.length) {
      const x = queue.shift()!;
      for (const [a, b] of links) {
        const [v, w] = reversed(a, b) ? [b, a] : [a, b];
        if (v === x && !seen.has(w) && kids.has(w)) {
          seen.add(w);
          parent.set(w, x);
          kids.get(x)!.push(w);
          queue.push(w);
          treeEdges.add(`${v}>${w}`);
        }
      }
    }
    // Anything not reachable from the root starts its own small tree, to the
    // right. Prefer a box nothing points into as that tree's root.
    const roots = [root];
    const pointedAt = new Set(links.map(([a, b]) => (reversed(a, b) ? a : b)));
    const unseen = (): string[] => nodes.filter((n) => !seen.has(n));
    while (unseen().length) {
      const r = unseen().find((n) => !pointedAt.has(n)) || unseen()[0];
      roots.push(r);
      const q = [r];
      seen.add(r);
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
      const label = formatEdgeLabel(this.edges.get(e.name)?.label);
      const lp = toXY(b, label ? (mid + cw) / 2 + 6 : (mid + cw) / 2);
      const pts = [toXY(a, pv), toXY(a, mid), toXY(b, mid), lp, toXY(b, cw)]
        .filter((p, i, arr) => i === 0 || Math.hypot(p.x - arr[i - 1].x, p.y - arr[i - 1].y) > 1);
      const ge = g.edge(e) as DagreEdgeData;
      ge.points = pts;
      ge.elbow = true;
      if (label) { ge.x = lp.x; ge.y = lp.y; } else { delete ge.x; delete ge.y; }
      routed.set(e.name, [v, w]);
    }
  }

  effectiveViewport(): { width: number; height: number; zoom: number | null; known: boolean } {
    if (
      this.viewport &&
      Number.isFinite(this.viewport.width) &&
      Number.isFinite(this.viewport.height) &&
      this.viewport.width >= 300 &&
      this.viewport.height >= 200
    ) {
      return {
        width: Math.round(this.viewport.width),
        height: Math.round(this.viewport.height),
        zoom: Number.isFinite(this.viewport.zoom) ? this.viewport.zoom : null,
        known: true,
      };
    }
    return { width: 1100, height: 720, zoom: null, known: false };
  }

  viewportReport(drawingId?: string): {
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
    const L = this.lastLayout || this.layout();
    const targetId = drawingId || this.activeDrawing;
    const d = L.drawings.find((x) => x.id === targetId) || L.drawings[0];
    if (!d || d.elementCount === 0) return null;
    const vp = this.effectiveViewport();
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

  // Fold overly wide horizontal chains (LR/RL) into serpentine snake rows so
  // they stay readable inside the user's browser viewport without shrinking
  // into tiny pixels.
  private foldHorizontalLayout(
    g: graphlib.Graph,
    {
      dir,
      drawingEdges,
      drawingGroups,
      routed,
    }: {
      dir: Direction;
      drawingEdges: BoardEdge[];
      drawingGroups: BoardGroup[];
      routed: Map<string, [string, string]>;
    },
  ): void {
    const nodes = g.nodes().filter((n) => !n.startsWith("grp:"));
    if (nodes.length < 4) return;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const id of nodes) {
      const n = g.node(id);
      minX = Math.min(minX, n.x - n.width / 2);
      maxX = Math.max(maxX, n.x + n.width / 2);
      minY = Math.min(minY, n.y - n.height / 2);
      maxY = Math.max(maxY, n.y + n.height / 2);
    }
    const layoutW = maxX - minX;
    const layoutH = maxY - minY;
    const vp = this.effectiveViewport();
    const usableW = Math.max(420, vp.width - 120);
    const usableH = Math.max(280, vp.height - 140);
    const maxRowW = Math.round(usableW / 0.82);
    const unfoldedFit = Math.min(1, usableW / Math.max(1, layoutW), usableH / Math.max(1, layoutH));

    if (layoutW <= maxRowW * 1.04 || layoutW / Math.max(1, layoutH) < 1.65) return;

    const sorted = [...nodes].sort((a, b) =>
      dir === "RL" ? g.node(b).x - g.node(a).x : g.node(a).x - g.node(b).x,
    );

    interface Col {
      nodes: string[];
      minX: number;
      maxX: number;
      minY: number;
      maxY: number;
      cx: number;
    }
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
    if (cols.length < 4) return;

    const colOf = new Map<string, number>();
    cols.forEach((col, ci) => {
      for (const id of col.nodes) colOf.set(id, ci);
    });

    const nodeSet = new Set(nodes);
    const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
    const validCut = (k: number): boolean => {
      for (const grp of drawingGroups) {
        const ms = grp.members.filter((m) => colOf.has(m));
        if (ms.length < 2) continue;
        const hasLeft = ms.some((m) => colOf.get(m)! < k);
        const hasRight = ms.some((m) => colOf.get(m)! >= k);
        if (hasLeft && hasRight) return false;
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
          let kFound: number | null = null;
          for (let k = end + 1; k >= start + 1; k--) {
            if (validCut(k)) { kFound = k; break; }
          }
          if (kFound === null) {
            for (let k = end + 2; k < cols.length; k++) {
              if (validCut(k)) { kFound = k; break; }
            }
          }
          splitAt = kFound;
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
      const mapX = (x: number): number => rawX(x) + shiftX;
      const mapY = (y: number): number => y - origMinY + cursorY;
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

    let fMinX = Infinity;
    let fMinY = Infinity;
    let fMaxX = -Infinity;
    let fMaxY = -Infinity;
    for (const rect of tentative.values()) {
      fMinX = Math.min(fMinX, rect.x - rect.w / 2);
      fMaxX = Math.max(fMaxX, rect.x + rect.w / 2);
      fMinY = Math.min(fMinY, rect.y - rect.h / 2);
      fMaxY = Math.max(fMaxY, rect.y + rect.h / 2);
    }
    const fW = fMaxX - fMinX;
    const fH = fMaxY - fMinY;
    const foldedFit = Math.min(1, usableW / Math.max(1, fW), usableH / Math.max(1, fH));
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
        if (ge.points) {
          ge.points = ge.points.map((p) => ({ x: mapX(p.x), y: mapY(p.y) }));
        }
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

  private layoutDrawing({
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
  }): {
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

    // Things placed on a side of a box travel with that box: the layout
    // treats the box and its attachments as one block, so the space is kept.
    const attachedTo = (it: BoardItem): string | null =>
      it.type !== "raw" && it.place && attachSides.has(it.place.side) && compIds.has(it.place.anchor) && !this.pinned.has(it.id)
        ? it.place.anchor
        : null;
    const freeItem = (it: BoardItem): boolean =>
      it.type !== "raw" &&
      !this.pinned.has(it.id) &&
      (!it.place || (it.place.side === "inside" && groupIds.has(it.place.anchor)));
    const movedComp = (c: BoardComponent): boolean => Boolean(c.place && inDrawing(c.place.anchor) && c.place.anchor !== c.id);

    const sizes = new Map<string, Size>();
    for (const c of comps) sizes.set(c.id, this.componentSize(c));
    for (const it of items) sizes.set(it.id, this.itemSize(it));

    // Which layout node stands for each drawable thing.
    const nodeOf = (id: string): string | null => {
      if (compIds.has(id)) return movedComp(this.components.get(id)!) ? null : id;
      const it = this.items.get(id);
      if (!it || !itemIds.has(id)) return null;
      if (freeItem(it)) return id;
      const a = attachedTo(it);
      if (a && !movedComp(this.components.get(a)!)) return a;
      return null;
    };

    // Which way each link runs in the layout. As a tree, everything hangs
    // down from the root whichever way its arrow points. As a flow
    // (left-right), a hub's leaves are balanced on both of its sides.
    const cores = new Set(this.coreIds(comps, drawingEdges));
    const links: Array<[string, string]> = [];
    for (const e of drawingEdges) {
      const a = nodeOf(e.from);
      const b = nodeOf(e.to);
      if (!a || !b || a === b) continue;
      links.push([a, b]);
    }
    const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
    const depth = new Map<string, number>();
    const root = drawing.root ? nodeOf(drawing.root) : null;
    if (root) {
      depth.set(root, 0);
      const queue = [root];
      while (queue.length) {
        const x = queue.shift()!;
        for (const [a, b] of links) {
          const y = a === x ? b : b === x ? a : null;
          if (y && !depth.has(y)) { depth.set(y, depth.get(x)! + 1); queue.push(y); }
        }
      }
    }
    const flowMode = !root && (dir === "LR" || dir === "RL");
    const flips = flowMode ? this.hubFlips(links, cores) : new Set<string>();
    const reversed = (a: string, b: string): boolean =>
      root && depth.has(a) && depth.has(b) ? depth.get(a)! > depth.get(b)! : flips.has(pairKey(a, b));
    // Which flow sides of each box have arrows: an attachment never sits there.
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
      // Keep the box centred across the flow, so arrows meet the box itself
      // and never cut through what hangs beside it.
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

    if (root) this.treeLayout(g, { direction: dir, root, links, reversed, blocks, sizes, routed, nodeOf, edges: drawingEdges });
    else if (g.nodeCount() > 0) {
      dagre.layout(g);
      const hasCustomPlaced =
        comps.some((c) => movedComp(c) || this.pinned.has(c.id)) ||
        items.some((it) => freeItem(it) && this.pinned.has(it.id));
      if (!hasCustomPlaced && (dir === "LR" || dir === "RL")) {
        this.foldHorizontalLayout(g, { dir, drawingEdges, drawingGroups, routed });
      }
    }

    const rects = new Map<string, Rect>(); // drawable id -> {x,y,w,h}
    const blockRects = new Map<string, Rect>(); // comp id -> rect of the whole block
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

    // Boxes the user dragged keep their spot; their attachments come along.
    for (const c of comps) {
      const pin = this.pinned.get(c.id);
      const r = rects.get(c.id);
      if (!pin || !r) continue;
      const dx = pin.x - r.x;
      const dy = pin.y - r.y;
      const b = blockRects.get(c.id)!;
      placeBlock(c, b.x + dx, b.y + dy);
    }

    // Edges follow the routes the layout found, so two arrows between the
    // same boxes (one each way) run side by side and their labels don't sit
    // on top of each other. Ends are trimmed to the actual shapes.
    const edgeRoutes = new Map<string, { pts: Point[]; label: { x: number; y: number } | null; elbow: boolean }>();
    for (const e of drawingEdges) {
      const r = routed.get(e.id);
      if (!r || this.pinned.has(e.from) || this.pinned.has(e.to)) continue;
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

    // Everything placed relative to something that isn't a box side: moved
    // boxes, things next to notes, groups or other items, things inside or
    // over a box, and items the user dragged.
    const obstacles = (self?: string): Rect[] => [...rects].filter(([id]) => id !== self).map(([, r]) => r);
    const pending: Array<{ kind: "comp"; x: BoardComponent } | { kind: "item"; x: BoardItem }> = [];
    for (const c of comps) if (movedComp(c)) pending.push({ kind: "comp", x: c });
    for (const it of items) if (!rects.has(it.id) && it.type !== "raw") pending.push({ kind: "item", x: it });
    const frameRect = (gid: string): Rect | null => {
      const grp = this.groups.get(gid);
      if (!grp || !groupIds.has(gid)) return null;
      const ms = grp.members.map((m) => blockRects.get(m) || rects.get(m)).filter((m): m is Rect => Boolean(m));
      if (!ms.length) return null;
      const x1 = Math.min(...ms.map((m) => m.x)) - 32;
      const y1 = Math.min(...ms.map((m) => m.y)) - 52;
      const x2 = Math.max(...ms.map((m) => m.x + m.w)) + 32;
      const y2 = Math.max(...ms.map((m) => m.y + m.h)) + 32;
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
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
      const mx = (a.x + a.w / 2 + b.x + b.w / 2) / 2;
      const my = (a.y + a.h / 2 + b.y + b.h / 2) / 2;
      return { x: mx - 10, y: my - 10, w: 20, h: 20 };
    };
    const anchorRect = (id: string): Rect | null =>
      rects.get(id) || (groupIds.has(id) ? frameRect(id) : null) || noteRects.get(id) || edgeLabelRect(id);

    for (let pass = 0; pass < 6 && pending.length; pass++) {
      for (let i = 0; i < pending.length; i++) {
        const p = pending[i];
        // Already placed along with the box it hangs on.
        if (p.kind === "item" && rects.has(p.x.id)) { pending.splice(i--, 1); continue; }
        const pin = this.pinned.get(p.x.id);
        const place = p.x.place;
        const ar = place ? anchorRect(place.anchor) : null;
        if (place && !ar && !pin) continue; // anchor not placed yet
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
      const s = sizes.get(it.id)!;
      const ar = it.anchor ? anchorRect(it.anchor) : null;
      const pin = this.pinned.get(it.id);
      const x = pin ? pin.x : (ar ? ar.x : 0);
      const y = pin ? pin.y : (ar ? ar.y : 0);
      rects.set(it.id, { x, y, w: s.w, h: s.h });
    }

    const components: LayoutComponent[] = comps
      .filter((c) => rects.has(c.id))
      .map((c) => {
        const imp = IMPORTANCE[c.importance] || IMPORTANCE.normal;
        return {
          ...c,
          ...rects.get(c.id)!,
          drawing: drawing.id,
          label: this.componentLabel(c),
          core: cores.has(c.id),
          fontSize: imp.font,
          strokeWidth: imp.stroke,
          style: KINDS[c.kind],
          highlight: this.highlights.has(c.id),
        };
      });

    const edges: LayoutEdge[] = drawingEdges.map((e) => {
      const route = edgeRoutes.get(e.id);
      const a = rects.get(e.from);
      const b = rects.get(e.to);
      if (!route || !a || !b) return { ...e };
      const pts: Point[] = route.pts.map((p) => [p[0], p[1]]);
      // Trim the ends to the real shapes (a block can be bigger than its box).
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
    // A frame also takes in what was placed next to its members (a list under
    // a box, a line under that list), unless it went outside on purpose.
    const tagAlong = (gid: string): Set<string> => {
      const inside = new Set(this.groups.get(gid)!.members);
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
        const x1 = Math.min(...ms.map((m) => m.x)) - 32;
        const y1 = Math.min(...ms.map((m) => m.y)) - 52;
        const x2 = Math.max(...ms.map((m) => m.x + m.w)) + 32;
        const y2 = Math.max(...ms.map((m) => m.y + m.h)) + 32;
        return [grp.id, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }];
      }),
    );
    const groupOf = (id: string): string | undefined => liveGroups.find((grp) => grp.members.includes(id))?.id;

    const notes = this.placeNotes({ direction: dir, drawingNotes, rects, edges, frames, groupOf, anchorRect });
    for (const n of notes) noteRects.set(n.id, n);

    // Grow a group's frame to take in the notes on its members.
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
    const groups: LayoutGroup[] = liveGroups.map((grp) => ({ ...grp, ...frames.get(grp.id)!, drawing: drawing.id, highlight: this.highlights.has(grp.id) }));

    const outItems: LayoutItem[] = items
      .filter((it) => rects.has(it.id))
      .map((it) => ({
        ...it,
        ...rects.get(it.id)!,
        drawing: drawing.id,
        content: this.itemText(it),
        highlight: this.highlights.has(it.id),
      }));

    return { components, edges, groups, notes, items: outItems, rects, frames, noteRects };
  }

  layout(): BoardLayout {
    this.ensureMigrated();
    const prevWorldCompPos = new Map<string, { x: number; y: number }>();
    for (const c of this.lastLayout?.components || []) {
      prevWorldCompPos.set(c.id, { x: c.x, y: c.y });
    }
    this.drawingOrigins.clear();

    if (this.drawings.size === 0 && this.components.size === 0 && this.items.size === 0) {
      this.lastLayout = {
        rev: ++this.rev,
        direction: this.direction,
        root: this.root,
        activeDrawing: this.activeDrawing,
        drawings: [],
        components: [],
        edges: [],
        groups: [],
        notes: [],
        items: [],
        marks: [],
        order: Object.fromEntries(this.order),
        files: [...this.files.values()],
      };
      return this.lastLayout;
    }

    const drawingsList = [...this.drawings.values()];
    if (!drawingsList.some((d) => d.id === this.activeDrawing) && drawingsList.length > 0) {
      this.activeDrawing = drawingsList[0]!.id;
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

    for (const e of this.edges.values()) {
      const df = this.drawingOf(e.from);
      const dt = this.drawingOf(e.to);
      if (df && dt && df !== dt) crossEdges.push(e);
    }

    let cursorX = 0;
    for (const d of drawingsList) {
      const comps = [...this.components.values()].filter((c) => (c.drawing || this.activeDrawing) === d.id);
      const items = [...this.items.values()].filter((it) => (it.drawing || this.activeDrawing) === d.id);
      const itemAndCompIds = new Set([...comps.map((c) => c.id), ...items.map((i) => i.id)]);
      const drawingNotes = [...this.notes.values()].filter((n) => {
        const td = this.drawingOf(n.target);
        return td === d.id;
      });
      const noteIds = new Set(drawingNotes.map((n) => n.id));
      const drawingGroups = [...this.groups.values()].filter((g) => g.members.some((m) => itemAndCompIds.has(m)));
      const drawingEdges = [...this.edges.values()].filter((e) => {
        const df = this.drawingOf(e.from);
        const dt = this.drawingOf(e.to);
        return (df === d.id && dt === d.id) || ((itemAndCompIds.has(e.from) || noteIds.has(e.from)) && (itemAndCompIds.has(e.to) || noteIds.has(e.to)));
      });

      const local = this.layoutDrawing({ drawing: d, comps, items, edges: drawingEdges, groups: drawingGroups, notes: drawingNotes });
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
      const validBounds = boundsList.filter((r) => [r.x, r.y, r.w, r.h].every(Number.isFinite));

      let dx = 0;
      let dy = 0;
      let frame: Rect;
      if (!showFrames) {
        if (validBounds.length) {
          const minX = Math.min(...validBounds.map((r) => r.x));
          const minY = Math.min(...validBounds.map((r) => r.y));
          const maxX = Math.max(...validBounds.map((r) => r.x + r.w));
          const maxY = Math.max(...validBounds.map((r) => r.y + r.h));
          const hasPinned =
            comps.some((c) => this.pinned.has(c.id)) ||
            items.some((it) => this.pinned.has(it.id));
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
          frame = { x: minX - PAD_X + dx, y: minY - PAD_TOP + dy, w: maxX - minX + PAD_X * 2, h: maxY - minY + PAD_TOP + PAD_BOTTOM };
        } else {
          frame = { x: 0, y: 0, w: 460, h: 300 };
        }
      } else if (validBounds.length) {
        const minX = Math.min(...validBounds.map((r) => r.x));
        const minY = Math.min(...validBounds.map((r) => r.y));
        const maxX = Math.max(...validBounds.map((r) => r.x + r.w));
        const maxY = Math.max(...validBounds.map((r) => r.y + r.h));
        const frameW = Math.max(360, Math.round(maxX - minX + PAD_X * 2));
        const frameH = Math.max(240, Math.round(maxY - minY + PAD_TOP + PAD_BOTTOM));
        dx = Math.round(cursorX + PAD_X - minX);
        dy = Math.round(PAD_TOP - minY);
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

      this.drawingOrigins.set(d.id, { x: dx, y: dy });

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
          const target = this.resolveDrawing(m[1]);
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
        active: d.id === this.activeDrawing,
        explicit: d.explicit,
        ...(linkedTo.size ? { linkedTo: [...linkedTo] } : {}),
      });
    }

    for (const e of crossEdges) {
      allEdges.push({ ...e });
    }

    const worldAnchorRect = (id: string): Rect | null =>
      worldRects.get(id) || worldFrames.get(id) || worldNoteRects.get(id) || null;

    const marks: LayoutMark[] = [...this.marks.values()]
      .map((m) => {
        const r = worldAnchorRect(m.target);
        return r ? { ...m, x: r.x, y: r.y, w: r.w, h: r.h } : null;
      })
      .filter((m): m is LayoutMark => Boolean(m));

    const activeD = this.drawings.get(this.activeDrawing);
    if (activeD) {
      this.direction = activeD.direction;
      this.root = activeD.root;
    }

    this.lastLayout = {
      rev: ++this.rev,
      direction: this.direction,
      root: this.root,
      activeDrawing: this.activeDrawing,
      drawings: layoutDrawings,
      components: allComponents,
      edges: allEdges,
      groups: allGroups,
      notes: allNotes,
      items: allItems,
      marks,
      order: Object.fromEntries(this.order),
      files: [...this.files.values()],
    };
    return this.lastLayout;
  }

  // A note goes right next to what it talks about, in the first free spot
  // around it, the way you'd scribble beside a box rather than in a corner.
  placeNotes({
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
  }): LayoutNote[] {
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
      const ownGroup = this.components.has(n.target) || this.items.has(n.target) ? groupOf(n.target) : n.target;
      const own = ownGroup ? frames.get(ownGroup) : undefined;
      const members = new Set(ownGroup ? (this.groups.get(ownGroup)?.members || []) : []);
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

  summary(viewedDrawing?: string | null): string {
    this.ensureMigrated();
    const lines: string[] = [];
    if (this.viewport && Number.isFinite(this.viewport.width) && Number.isFinite(this.viewport.height)) {
      lines.push(`Viewport: ${Math.round(this.viewport.width)}×${Math.round(this.viewport.height)} px (zoom ${Math.round((this.viewport.zoom || 1) * 100)}%).`);
    }
    const multi = this.drawings.size > 1 || [...this.drawings.values()].some((d) => d.explicit);
    if (!this.components.size && !this.items.size && !this.userSummary.length && !multi) {
      lines.push("The board is empty.");
      return lines.join("\n");
    }
    const L = this.layout();
    const rep = this.viewportReport();
    if (rep) {
      const fitPct = Math.round(rep.fitZoom * 100);
      const status = rep.crowded ? " (crowded — text shrinks below comfortable reading size if zoomed to fit)" : "";
      lines.push(`Active drawing size: ${rep.drawingW}×${rep.drawingH} px (fits viewport at ${fitPct}%)${status}.`);
    }
    if (L.drawings.length > 1 || L.drawings.some((d) => d.explicit)) {
      lines.push("Drawings (side-by-side, left to right):");
      for (const d of L.drawings) {
        const linksStr = d.linkedTo?.length ? ` [links to: ${d.linkedTo.join(", ")}]` : "";
        lines.push(`- ${d.id}: "${d.title}"${d.active ? " (active)" : ""} (${d.direction}${d.root ? ` tree from ${d.root}` : ""}, ${d.elementCount} items)${linksStr}`);
      }
      if (viewedDrawing && viewedDrawing !== this.activeDrawing && this.drawings.has(viewedDrawing)) {
        const vd = this.drawings.get(viewedDrawing)!;
        lines.push(`User is currently viewing drawing: ${vd.id} ("${vd.title}").`);
      }
    }
    const lookStr = (l: Look | undefined): string => {
      const keys = Object.entries(l || {}).filter(([k]) => k !== "layer");
      return keys.length ? ` {${keys.map(([k, v]) => `${k}: ${String(v)}`).join(", ")}}` : "";
    };
    const placeStr = (p: NormalizedPlace | undefined): string => (p ? ` ${p.side} ${p.anchor}` : "");
    const drawingTag = (dId?: string): string => (this.drawings.size > 1 && dId ? ` [drawing ${dId}]` : "");
    const groupOf = (id: string): BoardGroup | undefined => [...this.groups.values()].find((g) => g.members.includes(id));
    if (this.components.size) {
      lines.push("Components:");
      for (const c of this.components.values()) {
        const grp = groupOf(c.id);
        lines.push(`- ${c.id}: "${c.label}" (${c.kind}${c.importance && c.importance !== "normal" ? `, ${c.importance}` : ""})${c.icon ? ` icon ${c.icon}` : ""}${grp ? ` in group ${grp.id}` : ""}${placeStr(c.place)}${lookStr(c.look)}${drawingTag(c.drawing)}${this.pinned.has(c.id) ? " [moved by user]" : ""}`);
      }
    }
    if (this.items.size) {
      lines.push("Drawn items:");
      for (const it of this.items.values()) {
        const what = it.type === "raw" ? `${(it.elements || []).length} raw elements` : it.type === "image" ? "image" : `"${this.itemText(it).replace(/\n/g, " / ")}"`;
        const grp = groupOf(it.id);
        lines.push(`- ${it.id}: ${it.type} ${what}${placeStr(it.place)}${it.anchor ? ` relative to ${it.anchor}` : ""}${grp ? ` in group ${grp.id}` : ""}${lookStr(it.look)}${drawingTag(it.drawing)}`);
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
    const placed = [
      ...L.components.map((c) => ({ id: c.id, x: c.x, y: c.y, w: c.w, h: c.h })),
      ...L.items.map((i) => ({ id: i.id, x: i.x, y: i.y, w: i.w, h: i.h })),
      ...L.notes.map((n) => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h })),
    ].filter((r) => [r.x, r.y, r.w, r.h].every(Number.isFinite));
    if (placed.length) {
      const x1 = Math.min(...placed.map((r) => r.x));
      const x2 = Math.max(...placed.map((r) => r.x + r.w));
      const y1 = Math.min(...placed.map((r) => r.y));
      const y2 = Math.max(...placed.map((r) => r.y + r.h));
      const third = (v: number, a: number, b: number, names: [string, string, string]): string =>
        b - a < 1 ? names[1] : names[Math.min(2, Math.floor(((v - a) / (b - a)) * 3))];
      const mode = this.root
        ? `a tree hanging ${{ TB: "down", BT: "up", LR: "right", RL: "left" }[this.direction]} from ${this.root}`
        : `flowing ${{ LR: "left to right", RL: "right to left", TB: "top to bottom", BT: "bottom to top" }[this.direction]}`;
      lines.push(`Where things are, as drawn (layout: ${mode}; x grows right, y grows down):`);
      for (const r of placed) {
        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2;
        const row = third(cy, y1, y2, ["top", "middle", "bottom"]);
        const col = third(cx, x1, x2, ["left", "centre", "right"]);
        lines.push(`- ${r.id}: ${row === "middle" && col === "centre" ? "centre" : `${row} ${col}`} (x ${Math.round(r.x - x1)}, y ${Math.round(r.y - y1)}, ${Math.round(r.w)}x${Math.round(r.h)})`);
      }
    }
    if (this.userSummary.length) {
      lines.push("Drawn by the user:");
      for (const u of this.userSummary) lines.push(`- ${u.desc}`);
    }
    return lines.join("\n");
  }

  /** Export semantic board state as plain JSON-serializable data. */
  exportState(): SerializedBoardState {
    this.ensureMigrated();
    return {
      version: 1,
      direction: this.direction,
      root: this.root,
      activeDrawing: this.activeDrawing,
      drawings: [...this.drawings.values()],
      components: [...this.components.values()],
      edges: [...this.edges.values()],
      groups: [...this.groups.values()],
      notes: [...this.notes.values()],
      items: [...this.items.values()],
      marks: [...this.marks.values()],
      order: [...this.order.entries()],
      pinned: [...this.pinned.entries()],
      files: [...this.files.values()],
      userElements: this.userElements,
      userSummary: this.userSummary,
    };
  }

  /** Replace the current board with a previously exported semantic state. */
  importState(state: SerializedBoardState): void {
    this.reset();
    const validDirs = new Set<Direction>(["LR", "TB", "RL", "BT"]);
    this.direction = validDirs.has(state.direction) ? state.direction : "LR";
    this.root = typeof state.root === "string" ? state.root : null;
    if (Array.isArray(state.drawings) && state.drawings.length > 0) {
      for (const d of state.drawings) {
        if (!d?.id) continue;
        this.drawings.set(d.id, {
          id: d.id,
          title: d.title || d.id,
          direction: validDirs.has(d.direction) ? d.direction : "LR",
          root: typeof d.root === "string" ? d.root : null,
          explicit: Boolean(d.explicit),
          createdAt: typeof d.createdAt === "number" ? d.createdAt : Date.now(),
          lastAdded: typeof d.lastAdded === "string" ? d.lastAdded : null,
        });
      }
      this.activeDrawing =
        typeof state.activeDrawing === "string" && this.drawings.has(state.activeDrawing)
          ? state.activeDrawing
          : [...this.drawings.keys()][0] || "main";
      const activeD = this.drawings.get(this.activeDrawing);
      if (activeD) {
        this.direction = activeD.direction;
        this.root = activeD.root;
      }
    }
    for (const c of state.components || []) if (c?.id) this.components.set(c.id, c);
    for (const e of state.edges || []) if (e?.id) this.edges.set(e.id, e);
    for (const g of state.groups || []) if (g?.id) this.groups.set(g.id, g);
    for (const n of state.notes || []) if (n?.id) this.notes.set(n.id, n);
    for (const it of state.items || []) if (it?.id) this.items.set(it.id, it);
    for (const m of state.marks || []) if (m?.id) this.marks.set(m.id, m);
    for (const pair of state.order || []) {
      if (Array.isArray(pair) && pair[0] && (pair[1] === "front" || pair[1] === "back")) {
        this.order.set(pair[0], pair[1]);
      }
    }
    for (const pair of state.pinned || []) {
      if (Array.isArray(pair) && pair[0] && pair[1] && Number.isFinite(pair[1].x) && Number.isFinite(pair[1].y)) {
        this.pinned.set(pair[0], { x: pair[1].x, y: pair[1].y });
      }
    }
    for (const f of state.files || []) if (f?.id) this.files.set(f.id, f);
    this.userElements = Array.isArray(state.userElements) ? state.userElements : [];
    this.userSummary = Array.isArray(state.userSummary) ? state.userSummary : [];
    this.ensureMigrated(typeof state.title === "string" && state.title && state.title !== "Whiteboard" ? state.title : "Overview");
    this.highlights.clear();
    this.lastLayout = null;
    this.rev = 1;
  }
}
