// Board model and automatic layout.
//
// Claude never places shapes by coordinates. It adds components, connections,
// groups and notes; this module owns the semantic model and delegates mutations,
// serialization, layout, and summary formatting to ./board/*.

import type {
  BoardLayout,
  Direction,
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
import {
  addComponentOnBoard,
  drawItemOnBoard,
  drawRawOnBoard,
  removeEntityOnBoard,
  updateEntityOnBoard,
} from "./board/mutations.js";
import { exportBoardState, importBoardState } from "./board/serialization.js";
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

  syncActiveDrawingMeta(): void {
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

  normalizeLook(look: Look | undefined): Look {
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
      this.ensureDrawing(undefined, defaultMainTitle).explicit = true;
    } else {
      for (const existing of this.drawings.values()) existing.explicit = true;
    }
    const d: BoardDrawing = {
      id,
      title: cleanTitle,
      direction: direction || "LR",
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
    for (const [gid, g] of [...this.groups]) if (g.members.length === 0) this.groups.delete(gid);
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

  addComponent(input: AddComponentInput) { return addComponentOnBoard(this, input); }
  drawItem(input: DrawItemInput, fileLoader?: (src: string) => (LayoutFile & { aspect?: number }) | null) {
    return drawItemOnBoard(this, input, fileLoader);
  }
  drawRaw(input: DrawRawInput) { return drawRawOnBoard(this, input); }

  connect({ from: rawFrom, to: rawTo, label, style = "solid", look }: ConnectInput): { id: string } {
    const from = this.resolve(rawFrom, this.activeDrawing);
    const to = this.resolve(rawTo, this.activeDrawing);
    for (const [end, raw] of [[from, rawFrom], [to, rawTo]] as const) {
      if (!end || !(this.components.has(end) || this.items.has(end) || this.notes.has(end))) {
        throw new Error(`Unknown thing "${raw}". Draw it first with draw(), then connect.`);
      }
    }
    const id = `e-${from!}-${to!}`;
    const old = this.edges.get(id);
    this.edges.set(id, { id, from: from!, to: to!, label, style, look: this.normalizeLook({ ...(old?.look || {}), ...(look || {}) }) });
    return { id };
  }

  group({ id: rawId, label, members: rawMembers, look }: GroupInput): { id: string } {
    const id = slug(rawId || label);
    const members = rawMembers.map((m) => this.must(m, "a group member", this.activeDrawing));
    for (const m of members) {
      if (!this.components.has(m) && !this.items.has(m)) throw new Error(`"${m}" can't go in a group; only boxes and drawn items can.`);
    }
    for (const g of this.groups.values()) if (g.id !== id) g.members = g.members.filter((m) => !members.includes(m));
    const old = this.groups.get(id);
    this.groups.set(id, { id, label, members, look: this.normalizeLook({ ...(old?.look || {}), ...(look || {}) }) });
    return { id };
  }

  annotate({ target: rawTarget, text: rawText, side }: AnnotateInput): { id: string } {
    const target = this.must(rawTarget, "the thing the note is about", this.activeDrawing);
    const text = wrap(cleanText(rawText), 26);
    if (side) {
      const id = this.newId(`n-${target}`);
      this.items.set(id, { id, type: "sticky", text, look: {}, place: { anchor: target, side }, drawing: this.drawingOf(target) || this.activeDrawing });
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
    for (const k of Object.keys(target.look) as Array<keyof Look>) if (target.look[k] === null) delete target.look[k];
    if (look.layer) this.order.set(id, look.layer);
  }

  update(input: UpdateInput): void { updateEntityOnBoard(this, input); }
  remove(id: string): void { removeEntityOnBoard(this, id); }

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
      for (const it of this.items.values()) if ((it.drawing || this.activeDrawing) === d.id) this.pinned.delete(it.id);
    }
    if (d.id === this.activeDrawing) this.syncActiveDrawingMeta();
  }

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
  viewportReport(drawingId?: string) { return computeViewportReport(this, drawingId); }
  layout(): BoardLayout { return computeBoardLayout(this); }
  summary(viewedDrawing?: string | null): string { return formatBoardSummary(this, viewedDrawing); }
  exportState(): SerializedBoardState { return exportBoardState(this); }
  importState(state: SerializedBoardState): void { importBoardState(this, state); }
}
