import type { Importance, LayoutFile, Look, NormalizedPlace, PlaceInput } from "../../shared/types.js";
import { IMPORTANCE, ITEM_TYPES, KINDS, cleanText, iconFor, slug, wrap } from "./catalog.js";
import type {
  AddComponentInput,
  BoardComponent,
  BoardDrawing,
  BoardItem,
  BoardStateView,
  ConnectInput,
  DrawItemInput,
  DrawRawInput,
  UpdateInput,
} from "./types.js";

export interface BoardMutationTarget extends BoardStateView {
  lastAdded: string | null;
  has: (id: string) => boolean;
  resolve: (id: string | null | undefined, preferredDrawing?: string) => string | null;
  must: (id: string, what?: string, preferredDrawing?: string) => string;
  newId: (base: string) => string;
  ensureDrawing: (rawId?: string, defaultTitle?: string) => BoardDrawing;
  normPlace: (place: PlaceInput | undefined, preferredDrawing?: string) => NormalizedPlace | undefined;
  normalizeLook: (look: Look | undefined) => Look;
  connect: (input: ConnectInput) => { id: string };
  removeDrawing: (drawingId: string) => void;
}

function resolveTargetDrawing(board: BoardMutationTarget, drawing?: string, anchorRef?: string | null): BoardDrawing {
  if (drawing) return board.ensureDrawing(drawing);
  const anchorId = anchorRef ? board.resolve(anchorRef, board.activeDrawing) : null;
  const anchorDrawing = anchorId ? board.drawingOf(anchorId) : null;
  return anchorDrawing ? board.ensureDrawing(anchorDrawing) : board.ensureDrawing(undefined);
}

function scopeIdForDrawing(
  board: BoardMutationTarget,
  id: string,
  collection: Map<string, { drawing?: string }>,
  targetDrawingId: string,
): { id: string; renamedFrom?: string } {
  const existing = collection.get(id);
  if (!existing) return { id };
  const existingDrawing = existing.drawing || board.activeDrawing || "main";
  if (existingDrawing === targetDrawingId) return { id };
  const scoped = `${targetDrawingId}-${id}`;
  const scopedEntry = collection.get(scoped);
  if (scopedEntry && (scopedEntry.drawing || board.activeDrawing) === targetDrawingId) {
    return { id: scoped };
  }
  return { id: board.newId(scoped), renamedFrom: id };
}

function resolveComponentNear(
  board: BoardMutationTarget,
  id: string,
  near: string | undefined,
  oldNear: string | undefined,
  targetDrawing: BoardDrawing,
): string | undefined {
  if (near) {
    const nr = board.resolve(near, targetDrawing.id);
    return nr && board.drawingOf(nr) === targetDrawing.id ? nr : undefined;
  }
  if (oldNear && board.drawingOf(oldNear) === targetDrawing.id) return oldNear;
  const prev = targetDrawing.lastAdded && targetDrawing.lastAdded !== id && board.drawingOf(targetDrawing.lastAdded) === targetDrawing.id
    ? targetDrawing.lastAdded
    : undefined;
  if (!prev) return undefined;
  const prevComp = board.components.get(prev);
  const prevConnected = [...board.edges.values()].some((e) => e.from === prev || e.to === prev);
  const coreInDrawing = [...board.components.values()].find(
    (c) => c.id !== id && (c.drawing || board.activeDrawing) === targetDrawing.id && c.importance === "core",
  );
  return prevComp && prevComp.importance !== "core" && prevConnected && coreInDrawing ? coreInDrawing.id : prev;
}

export function addComponentOnBoard(
  board: BoardMutationTarget,
  { id: rawId, label, kind = "service", near, importance, icon, look, place, drawing, connections }: AddComponentInput,
): { id: string; existed: boolean; drawing: string; renamedFrom?: string; connectedEdges?: string[] } {
  const targetDrawing = resolveTargetDrawing(board, drawing, place?.relative_to);
  let id = rawId ? slug(rawId) : slug(label);
  if (board.items.has(id) || board.groups.has(id)) {
    if (!rawId) id = board.newId(id);
    else throw new Error(`"${id}" is already used by something else on the board; pick another id.`);
  }
  const scoped = scopeIdForDrawing(board, id, board.components, targetDrawing.id);
  id = scoped.id;
  const renamedFrom = scoped.renamedFrom;

  if (!KINDS[kind]) kind = "generic";
  const wrappedLabel = wrap(cleanText(label), KINDS[kind].shape === "rectangle" ? 16 : 14);
  const existed = board.components.has(id);
  const old: Partial<BoardComponent> = existed ? (board.components.get(id) ?? {}) : {};

  const resolvedNear = resolveComponentNear(board, id, near, old.near, targetDrawing);
  const resolvedImp: Importance = importance && IMPORTANCE[importance] ? importance : (old.importance || "normal");
  board.components.set(id, {
    id,
    label: wrappedLabel,
    kind,
    importance: resolvedImp,
    near: resolvedNear,
    icon: icon !== undefined ? iconFor(icon) : old.icon || "",
    look: board.normalizeLook({ ...(old.look || {}), ...(look || {}) }),
    place: place ? board.normPlace(place, targetDrawing.id) : old.place,
    drawing: targetDrawing.id,
  });
  const connectedEdges: string[] = [];
  for (const conn of connections || []) {
    const from = conn.from || id;
    const to = conn.to || id;
    if (from === to) {
      throw new Error("Each connection on draw(type: 'box') must specify either 'from' or 'to' pointing to another existing item on the board.");
    }
    connectedEdges.push(board.connect({ from, to, label: conn.label, style: conn.style, look: conn.look }).id);
  }
  if (!existed) {
    board.lastAdded = id;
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

export function drawItemOnBoard(
  board: BoardMutationTarget,
  { id: rawId, type = "text", text, title, items, icon, points, width, height, src, place, look, drawing }: DrawItemInput,
  fileLoader?: (src: string) => (LayoutFile & { aspect?: number }) | null,
): { id: string; existed: boolean; drawing: string; renamedFrom?: string } {
  if (!ITEM_TYPES.includes(type)) throw new Error(`Unknown type "${type}". Use one of: ${ITEM_TYPES.join(", ")}.`);
  const targetDrawing = resolveTargetDrawing(board, drawing, place?.relative_to);

  const base = rawId || title || text || (items && items[0]) || type;
  let id = rawId ? slug(rawId) : board.newId(base);
  let renamedFrom: string | undefined;
  if (rawId) {
    const scoped = scopeIdForDrawing(board, id, board.items, targetDrawing.id);
    id = scoped.id;
    renamedFrom = scoped.renamedFrom;
  }
  const existed = Boolean(rawId && board.items.has(id));
  if (!existed && board.has(id)) {
    if (!rawId) throw new Error(`"${id}" is already on the board; use update/style/move to change it, or pick another id.`);
    renamedFrom = id;
    id = board.newId(`${targetDrawing.id}-${id}`);
  }
  const old: Partial<BoardItem> = existed ? (board.items.get(id) ?? {}) : {};
  const it: BoardItem = { ...old, id, type, drawing: targetDrawing.id, look: board.normalizeLook({ ...(old.look || {}), ...(look || {}) }) };
  if (text !== undefined) it.text = cleanText(text);
  if (title !== undefined) it.title = cleanText(title);
  if (items !== undefined) it.items = items.map((x) => cleanText(x));
  if (icon !== undefined) it.icon = iconFor(icon) || "";
  if (points !== undefined) it.points = points.map((p) => [Number(p[0]) || 0, Number(p[1]) || 0]);
  if (width !== undefined) it.width = width;
  if (height !== undefined) it.height = height;
  if (place !== undefined) it.place = board.normPlace(place, targetDrawing.id);
  else if (!existed) {
    it.near = targetDrawing.lastAdded && board.drawingOf(targetDrawing.lastAdded) === targetDrawing.id ? targetDrawing.lastAdded : undefined;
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
        board.files.set(file.id, file);
        it.fileId = file.id;
        it.aspect = file.aspect || 1;
      }
    }
    if (!it.fileId) throw new Error("An image needs src: a local file path, an http(s) URL or a data: URL.");
  }
  board.items.set(id, it);
  return { id, existed, drawing: targetDrawing.id, ...(renamedFrom ? { renamedFrom } : {}) };
}

export function drawRawOnBoard(
  board: BoardMutationTarget,
  { id: rawId, elements, relative_to, drawing }: DrawRawInput,
): { id: string; drawing: string } {
  const targetDrawing = resolveTargetDrawing(board, drawing, relative_to);
  const id = rawId ? board.newId(rawId) : board.newId("sketch");
  const anchor = relative_to ? board.must(relative_to, "the anchor", targetDrawing.id) : undefined;
  const allowed = new Set(["rectangle", "ellipse", "diamond", "text", "arrow", "line", "freedraw", "frame"]);
  const els = elements.map((e, i) => {
    const t = String(e.type || "");
    if (!allowed.has(t)) throw new Error(`Element ${i} has type "${String(e.type)}"; use one of ${[...allowed].join(", ")}.`);
    return { ...e, type: t };
  });
  board.items.set(id, { id, type: "raw", elements: els, anchor, drawing: targetDrawing.id });
  return { id, drawing: targetDrawing.id };
}

export function updateEntityOnBoard(
  board: BoardMutationTarget,
  { id: rawId, label, kind, text, importance, icon, items, title }: UpdateInput,
): void {
  const id = board.resolve(rawId, board.activeDrawing);
  if (!id) {
    const d = board.resolveDrawing(rawId);
    if (!d) throw new Error(`Nothing on the board has id "${rawId}" (looking for anything). Call read() to see the ids.`);
    if (title || label) {
      d.title = cleanText(title || label);
      d.explicit = true;
    }
    return;
  }
  if (board.components.has(id)) {
    const c = board.components.get(id)!;
    if (importance && IMPORTANCE[importance]) c.importance = importance;
    if (kind && KINDS[kind]) c.kind = kind;
    if (label) c.label = wrap(cleanText(label), KINDS[c.kind].shape === "rectangle" ? 16 : 14);
    if (icon !== undefined) c.icon = iconFor(icon);
    return;
  }
  if (board.items.has(id)) {
    const it = board.items.get(id)!;
    if (text !== undefined || label !== undefined) it.text = cleanText(text ?? label);
    if (items !== undefined) it.items = items.map((x) => cleanText(x));
    if (title !== undefined) it.title = cleanText(title);
    if (icon !== undefined) it.icon = iconFor(icon);
    return;
  }
  if (board.groups.has(id)) { if (label) board.groups.get(id)!.label = cleanText(label); return; }
  if (board.notes.has(id)) { if (text || label) board.notes.get(id)!.text = wrap(cleanText(text || label), 26); return; }
  if (board.edges.has(id)) { if (label !== undefined) board.edges.get(id)!.label = label; }
}

function dropEntityReferences(board: BoardMutationTarget, x: string): void {
  for (const [eid, e] of board.edges) if (e.from === x || e.to === x) board.edges.delete(eid);
  for (const [nid, n] of board.notes) if (n.target === x) board.notes.delete(nid);
  for (const [mid, m] of board.marks) if (m.target === x) board.marks.delete(mid);
  for (const g of board.groups.values()) g.members = g.members.filter((m) => m !== x);
  for (const [iid, it] of [...board.items]) {
    if (it.place?.anchor !== x && it.anchor !== x) continue;
    if (it.type === "sticky" && it.place?.anchor === x) {
      board.items.delete(iid);
      dropEntityReferences(board, iid);
    } else {
      delete it.place;
      delete it.anchor;
    }
  }
  for (const c of board.components.values()) {
    if (c.near === x) c.near = undefined;
    if (c.place?.anchor === x) c.place = undefined;
  }
  board.pinned.delete(x);
  if (board.root === x) board.root = null;
  for (const d of board.drawings.values()) {
    if (d.root === x) d.root = null;
    if (d.lastAdded === x) d.lastAdded = null;
  }
  board.order.delete(x);
  board.highlights.delete(x);
}

export function removeEntityOnBoard(board: BoardMutationTarget, id: string): void {
  const sid = board.resolve(id, board.activeDrawing);
  if (!sid) {
    const d = board.resolveDrawing(id);
    if (d) { board.removeDrawing(d.id); return; }
    throw new Error(`Nothing on the board has id "${id}" (looking for the thing to erase). Call read() to see the ids.`);
  }
  if (board.components.has(sid)) {
    board.components.delete(sid);
    if (board.lastAdded === sid) board.lastAdded = null;
    for (const k of [...board.sides.keys()]) if (k.split("|").includes(sid)) board.sides.delete(k);
    dropEntityReferences(board, sid);
    return;
  }
  if (board.items.has(sid)) { board.items.delete(sid); dropEntityReferences(board, sid); return; }
  if (board.groups.has(sid)) {
    board.groups.delete(sid);
    for (const [mid, m] of board.marks) if (m.target === sid) board.marks.delete(mid);
    for (const [nid, n] of board.notes) if (n.target === sid) board.notes.delete(nid);
    return;
  }
  if (board.notes.has(sid)) { board.notes.delete(sid); dropEntityReferences(board, sid); return; }
  if (board.edges.has(sid)) { board.edges.delete(sid); return; }
  if (board.marks.has(sid)) { board.marks.delete(sid); }
}
