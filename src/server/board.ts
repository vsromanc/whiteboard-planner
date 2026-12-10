// Board model and automatic layout.
//
// Claude never places shapes by coordinates. It adds components, connections,
// groups and notes; this module owns the semantic model and delegates layout
// and summary formatting to ./board/*.

import type {
  BoardLayout,
  Direction,
  Importance,
  LayerOrder,
  LayoutFile,
  Look,
  NormalizedPlace,
  PlaceInput,
  Side,
  Size,
  UserBoardSummaryEntry,
  ViewportInfo,
} from "../shared/types.js";
import {
  COLORS,
  FONT_SIZES,
  ICONS,
  IMPORTANCE,
  ITEM_TYPES,
  KINDS,
  KIND_NAMES,
  SIDES,
  cleanText,
  componentLabel,
  componentSize,
  iconFor,
  itemSize,
  itemText,
  slug,
  wrap,
} from "./board/catalog.js";
import { computeBoardLayout, computeHubFlips, computeViewportReport, coreIds, effectiveViewport } from "./board/layout.js";
import { formatBoardSummary } from "./board/summary.js";
import type {
  AddComponentInput,
  AnnotateInput,
  BoardComponent,
  BoardDrawing,
  BoardEdge,
  BoardGroup,
  BoardItem,
  BoardMark,
  BoardNote,
  ConnectInput,
  DrawItemInput,
  DrawRawInput,
  GroupInput,
  MarkInput,
  MoveInput,
  NewDrawingInput,
  SerializedBoardState,
  SetLayoutInput,
  SwitchDrawingInput,
  UpdateInput,
} from "./board/types.js";

export {
  COLORS,
  FONT_SIZES,
  ICONS,
  IMPORTANCE,
  ITEM_TYPES,
  KINDS,
  KIND_NAMES,
  SIDES,
  cleanText,
  iconFor,
  wrap,
};

export type {
  AddComponentInput,
  AnnotateInput,
  BoardComponent,
  BoardDrawing,
  BoardEdge,
  BoardGroup,
  BoardItem,
  BoardMark,
  BoardNote,
  ConnectInput,
  DrawItemInput,
  DrawRawInput,
  GroupInput,
  InlineConnectionInput,
  MarkInput,
  MoveInput,
  NewDrawingInput,
  SerializedBoardState,
  SetLayoutInput,
  SwitchDrawingInput,
  UpdateInput,
} from "./board/types.js";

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

  private syncActiveDrawingMeta(): void {
    const activeD = this.drawings.get(this.activeDrawing);
    if (activeD) {
      this.direction = activeD.direction;
      this.root = activeD.root;
    } else {
      this.direction = "LR";
      this.root = null;
    }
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

  private resolveTargetDrawing(drawing?: string, anchorRef?: string | null): BoardDrawing {
    if (drawing) return this.ensureDrawing(drawing);
    const anchorId = anchorRef ? this.resolve(anchorRef, this.activeDrawing) : null;
    const anchorDrawing = anchorId ? this.drawingOf(anchorId) : null;
    return anchorDrawing ? this.ensureDrawing(anchorDrawing) : this.ensureDrawing(undefined);
  }

  private scopeIdForDrawing(
    id: string,
    collection: Map<string, { drawing?: string }>,
    targetDrawingId: string,
  ): { id: string; renamedFrom?: string } {
    const existing = collection.get(id);
    if (!existing) return { id };
    const existingDrawing = existing.drawing || this.activeDrawing || "main";
    if (existingDrawing === targetDrawingId) return { id };
    const scoped = `${targetDrawingId}-${id}`;
    const scopedEntry = collection.get(scoped);
    if (scopedEntry && (scopedEntry.drawing || this.activeDrawing) === targetDrawingId) {
      return { id: scoped };
    }
    return { id: this.newId(scoped), renamedFrom: id };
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
    this.syncActiveDrawingMeta();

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
    this.syncActiveDrawingMeta();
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
    for (const id of ids) if (this.has(id)) this.remove(id);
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
      this.syncActiveDrawingMeta();
    }
  }

  pin(id: string, worldX: number, worldY: number): void {
    if (!this.components.has(id) && !this.items.has(id)) return;
    const dId = this.drawingOf(id) || this.activeDrawing || "main";
    const origin = this.drawingOrigins.get(dId) || { x: 0, y: 0 };
    this.pinned.set(id, { x: Math.round(worldX - origin.x), y: Math.round(worldY - origin.y) });
  }

  addComponent({ id: rawId, label, kind = "service", near, importance, icon, look, place, drawing, connections }: AddComponentInput): { id: string; existed: boolean; drawing: string; renamedFrom?: string; connectedEdges?: string[] } {
    const targetDrawing = this.resolveTargetDrawing(drawing, place?.relative_to);
    let id = rawId ? slug(rawId) : slug(label);
    if (this.items.has(id) || this.groups.has(id)) {
      if (!rawId) id = this.newId(id);
      else throw new Error(`"${id}" is already used by something else on the board; pick another id.`);
    }
    const scoped = this.scopeIdForDrawing(id, this.components, targetDrawing.id);
    id = scoped.id;
    const renamedFrom = scoped.renamedFrom;

    if (!KINDS[kind]) kind = "generic";
    const wrappedLabel = wrap(cleanText(label), KINDS[kind].shape === "rectangle" ? 16 : 14);
    const existed = this.components.has(id);
    const old: Partial<BoardComponent> = existed ? (this.components.get(id) ?? {}) : {};

    const resolvedNear = this.resolveComponentNear(id, near, old.near, targetDrawing);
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
    for (const conn of connections || []) {
      const from = conn.from || id;
      const to = conn.to || id;
      if (from === to) {
        throw new Error("Each connection on add_component must specify either 'from' or 'to' pointing to another existing item on the board.");
      }
      connectedEdges.push(this.connect({ from, to, label: conn.label, style: conn.style, look: conn.look }).id);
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

  private resolveComponentNear(
    id: string,
    near: string | undefined,
    oldNear: string | undefined,
    targetDrawing: BoardDrawing,
  ): string | undefined {
    if (near) {
      const nr = this.resolve(near, targetDrawing.id);
      return nr && this.drawingOf(nr) === targetDrawing.id ? nr : undefined;
    }
    if (oldNear && this.drawingOf(oldNear) === targetDrawing.id) return oldNear;
    const prev = targetDrawing.lastAdded && targetDrawing.lastAdded !== id && this.drawingOf(targetDrawing.lastAdded) === targetDrawing.id
      ? targetDrawing.lastAdded
      : undefined;
    if (!prev) return undefined;
    const prevComp = this.components.get(prev);
    const prevConnected = [...this.edges.values()].some((e) => e.from === prev || e.to === prev);
    const coreInDrawing = [...this.components.values()].find(
      (c) => c.id !== id && (c.drawing || this.activeDrawing) === targetDrawing.id && c.importance === "core",
    );
    return prevComp && prevComp.importance !== "core" && prevConnected && coreInDrawing ? coreInDrawing.id : prev;
  }

  // Anything else you can draw on a whiteboard: text, a list, a sticky note,
  // a plain shape, an icon, a line, a freehand stroke or an image.
  drawItem(
    { id: rawId, type = "text", text, title, items, icon, points, width, height, src, place, look, drawing }: DrawItemInput,
    fileLoader?: (src: string) => (LayoutFile & { aspect?: number }) | null,
  ): { id: string; existed: boolean; drawing: string; renamedFrom?: string } {
    if (!ITEM_TYPES.includes(type)) throw new Error(`Unknown type "${type}". Use one of: ${ITEM_TYPES.join(", ")}.`);
    const targetDrawing = this.resolveTargetDrawing(drawing, place?.relative_to);

    const base = rawId || title || text || (items && items[0]) || type;
    let id = rawId ? slug(rawId) : this.newId(base);
    let renamedFrom: string | undefined;
    if (rawId) {
      const scoped = this.scopeIdForDrawing(id, this.items, targetDrawing.id);
      id = scoped.id;
      renamedFrom = scoped.renamedFrom;
    }
    const existed = Boolean(rawId && this.items.has(id));
    if (!existed && this.has(id)) {
      if (!rawId) throw new Error(`"${id}" is already on the board; use update/style/move to change it, or pick another id.`);
      renamedFrom = id;
      id = this.newId(`${targetDrawing.id}-${id}`);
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
    const targetDrawing = this.resolveTargetDrawing(drawing, relative_to);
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
      if (!d) throw new Error(`Nothing on the board has id "${rawId}" (looking for anything). Call read_board to see the ids.`);
      if (title || label) {
        d.title = cleanText(title || label);
        d.explicit = true;
      }
      return;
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

  private dropReferences(x: string): void {
    for (const [eid, e] of this.edges) if (e.from === x || e.to === x) this.edges.delete(eid);
    for (const [nid, n] of this.notes) if (n.target === x) this.notes.delete(nid);
    for (const [mid, m] of this.marks) if (m.target === x) this.marks.delete(mid);
    for (const g of this.groups.values()) g.members = g.members.filter((m) => m !== x);
    for (const [iid, it] of [...this.items]) {
      if (it.place?.anchor !== x && it.anchor !== x) continue;
      if (it.type === "sticky" && it.place?.anchor === x) {
        this.items.delete(iid);
        this.dropReferences(iid);
      } else {
        delete it.place;
        delete it.anchor;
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
  }

  remove(id: string): void {
    const sid = this.resolve(id, this.activeDrawing);
    if (!sid) {
      const d = this.resolveDrawing(id);
      if (d) { this.removeDrawing(d.id); return; }
      throw new Error(`Nothing on the board has id "${id}" (looking for the thing to erase). Call read_board to see the ids.`);
    }
    if (this.components.has(sid)) {
      this.components.delete(sid);
      if (this.lastAdded === sid) this.lastAdded = null;
      for (const k of [...this.sides.keys()]) if (k.split("|").includes(sid)) this.sides.delete(k);
      this.dropReferences(sid);
      return;
    }
    if (this.items.has(sid)) { this.items.delete(sid); this.dropReferences(sid); return; }
    if (this.groups.has(sid)) {
      this.groups.delete(sid);
      for (const [mid, m] of this.marks) if (m.target === sid) this.marks.delete(mid);
      for (const [nid, n] of this.notes) if (n.target === sid) this.notes.delete(nid);
      return;
    }
    if (this.notes.has(sid)) { this.notes.delete(sid); this.dropReferences(sid); return; }
    if (this.edges.has(sid)) { this.edges.delete(sid); return; }
    if (this.marks.has(sid)) { this.marks.delete(sid); }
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
    if (d.id === this.activeDrawing) this.syncActiveDrawingMeta();
  }

  // ---- delegators to pure layout / summary modules ------------------------

  componentLabel(c: BoardComponent): string { return componentLabel(c); }
  componentSize(c: BoardComponent): Size { return componentSize(c); }
  itemText(it: BoardItem): string { return itemText(it); }
  itemSize(it: BoardItem): Size { return itemSize(it); }
  coreIds(comps: BoardComponent[] = [...this.components.values()], edges: BoardEdge[] = [...this.edges.values()]): string[] {
    return coreIds(comps, edges);
  }
  hubFlips(links: Array<[string, string]>, cores: Set<string>): Set<string> {
    return computeHubFlips(links, cores, this.sides);
  }
  effectiveViewport(): { width: number; height: number; zoom: number | null; known: boolean } {
    return effectiveViewport(this.viewport);
  }
  viewportReport(drawingId?: string) {
    return computeViewportReport(this, drawingId);
  }
  layout(): BoardLayout {
    return computeBoardLayout(this);
  }
  summary(viewedDrawing?: string | null): string {
    return formatBoardSummary(this, viewedDrawing);
  }

  // ---- serialization ----------------------------------------------------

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
      this.syncActiveDrawingMeta();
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
