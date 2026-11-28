// Turns the server's layout (components, edges, groups, notes with positions)
// into Excalidraw elements with stable ids, so that the animator can diff one
// step against the next.

import { convertToExcalidrawElements } from "@excalidraw/excalidraw";

export const PREFIX = "wb:";
export const isClaude = (el) => typeof el.id === "string" && el.id.startsWith(PREFIX);

const HIGHLIGHT = "#e8590c";

const PALETTE = {
  black: ["#1e1e1e", "#e9ecef"], gray: ["#495057", "#e9ecef"], red: ["#e03131", "#ffc9c9"], pink: ["#c2255c", "#fcc2d7"],
  purple: ["#6741d9", "#d0bfff"], blue: ["#1971c2", "#a5d8ff"], cyan: ["#0c8599", "#99e9f2"], teal: ["#099268", "#96f2d7"],
  green: ["#2f9e44", "#b2f2bb"], yellow: ["#f08c00", "#ffec99"], orange: ["#e8590c", "#ffd8a8"], white: ["#ffffff", "#ffffff"],
};
const strokeOf = (c) => (c == null ? undefined : PALETTE[c] ? PALETTE[c][0] : c);
const bgOf = (c) => (c == null ? undefined : c === "none" ? "transparent" : PALETTE[c] ? PALETTE[c][1] : c);
const FONTS = { hand: 5, normal: 6, heading: 7, code: 8 };
const FONT_SIZES = { small: 16, medium: 20, large: 28, xl: 36 };
const WIDTHS = { thin: 1, bold: 2, extra: 4 };
const SLOPPY = { architect: 0, artist: 1, cartoonist: 2 };
const HEADS = new Set(["arrow", "bar", "dot", "circle", "circle_outline", "triangle", "triangle_outline", "diamond", "diamond_outline", "crowfoot_one", "crowfoot_many", "crowfoot_one_or_many"]);
const head = (h) => (h === "none" ? null : HEADS.has(h) ? h : undefined);

// Apply the editor's style options (the "look") to one skeleton element.
function applyLook(el, look) {
  if (!look) return el;
  const set = (k, v) => { if (v !== undefined) el[k] = v; };
  if (look.color) {
    set("strokeColor", strokeOf(look.color));
    if (el.type !== "text" && el.type !== "arrow" && el.type !== "line" && el.backgroundColor !== "transparent") set("backgroundColor", bgOf(look.color));
  }
  set("strokeColor", strokeOf(look.stroke_color));
  set("backgroundColor", bgOf(look.background_color));
  set("fillStyle", look.fill);
  set("strokeWidth", typeof look.stroke_width === "number" ? look.stroke_width : WIDTHS[look.stroke_width]);
  set("strokeStyle", look.stroke_style);
  set("roughness", SLOPPY[look.sloppiness]);
  if (look.edges === "sharp") el.roundness = null;
  if (look.edges === "round") el.roundness = el.type === "arrow" || el.type === "line" ? { type: 2 } : { type: 3 };
  set("opacity", look.opacity);
  set("locked", look.locked);
  set("startArrowhead", head(look.start_arrowhead));
  set("endArrowhead", head(look.end_arrowhead));
  const fontSize = typeof look.font_size === "number" ? look.font_size : FONT_SIZES[look.font_size];
  const fontFamily = FONTS[look.font];
  const target = el.type === "text" ? el : el.label;
  if (target) {
    if (fontSize) target.fontSize = fontSize;
    if (fontFamily) target.fontFamily = fontFamily;
    if (look.text_align) target.textAlign = look.text_align;
    if (look.text_color) target.strokeColor = strokeOf(look.text_color);
  }
  if (look.link) el.link = look.link;
  return el;
}

const center = (r) => [r.x + r.w / 2, r.y + r.h / 2];

// Point where the line from the box's center towards p leaves the box (plus a small gap).
function clipToBox(r, p) {
  const [cx, cy] = center(r);
  const dx = p[0] - cx, dy = p[1] - cy;
  if (!dx && !dy) return [cx, cy];
  const sx = dx ? (r.w / 2 + 6) / Math.abs(dx) : Infinity;
  const sy = dy ? (r.h / 2 + 6) / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return [cx + dx * s, cy + dy * s];
}

export function buildSkeleton(layout, pins) {
  const sk = [];
  const comps = new Map();
  const notesById = new Map((layout.notes || []).map((n) => [n.id, { x: n.x, y: n.y, w: n.w, h: n.h }]));

  for (const g of layout.groups) {
    sk.push({
      type: "rectangle",
      id: `${PREFIX}g:${g.id}`,
      x: g.x, y: g.y, width: g.w, height: g.h,
      strokeColor: g.highlight ? HIGHLIGHT : "#868e96",
      strokeWidth: g.highlight ? 3 : 1,
      strokeStyle: "dashed",
      backgroundColor: "transparent",
      roundness: { type: 3 },
      roughness: 1,
      customData: { wb: "group", key: g.id },
    });
    applyLook(sk[sk.length - 1], g.look);
    sk.push({
      type: "text",
      id: `${PREFIX}g:${g.id}:title`,
      x: g.x + 12, y: g.y + 8,
      text: g.label,
      fontSize: 18,
      strokeColor: "#868e96",
      customData: { wb: "groupTitle", key: g.id },
    });
  }

  const refs = new Map(); // drawable id -> element id an arrow can bind to (or null)
  for (const c of layout.components) {
    const pin = pins.get(c.id);
    const x = pin ? pin.x : c.x;
    const y = pin ? pin.y : c.y;
    comps.set(c.id, { x, y, w: c.w, h: c.h });
    refs.set(c.id, `${PREFIX}c:${c.id}`);
    sk.push({
      type: c.style.shape,
      id: `${PREFIX}c:${c.id}`,
      x, y, width: c.w, height: c.h,
      strokeColor: c.highlight ? HIGHLIGHT : c.style.stroke,
      backgroundColor: c.style.bg,
      fillStyle: "hachure",
      strokeWidth: c.highlight ? (c.strokeWidth || 2) + 2 : c.strokeWidth || 2,
      strokeStyle: c.style.dashed ? "dashed" : "solid",
      roughness: 1,
      roundness: c.style.shape === "rectangle" ? { type: 3 } : null,
      label: { text: c.label, fontSize: c.fontSize || 20, strokeColor: "#1e1e1e" },
      customData: { wb: "component", key: c.id },
    });
    applyLook(sk[sk.length - 1], c.look);
    if (c.highlight) sk[sk.length - 1].strokeColor = HIGHLIGHT;
  }

  for (const it of layout.items || []) {
    const pin = pins.get(it.id);
    const x = pin ? pin.x : it.x, y = pin ? pin.y : it.y;
    comps.set(it.id, { x, y, w: it.w, h: it.h });
    const id = `${PREFIX}x:${it.id}`;
    const cd = { wb: "item", key: it.id };
    const hl = (el) => { if (it.highlight) { el.strokeColor = HIGHLIGHT; el.strokeWidth = Math.max(3, el.strokeWidth || 1); } return el; };
    let el = null;
    switch (it.type) {
      case "text":
      case "list":
      case "icon":
        el = {
          type: "text", id, x, y, text: it.content,
          fontSize: it.type === "icon" ? (it.text ? 24 : 40) : FONT_SIZES[it.look?.font_size] || 20,
          textAlign: it.type === "icon" ? "center" : "left",
          strokeColor: "#1e1e1e", customData: cd,
        };
        refs.set(it.id, null);
        break;
      case "sticky":
        el = {
          type: "rectangle", id, x, y, width: it.w, height: it.h,
          strokeColor: "#f08c00", backgroundColor: "#fff3bf", fillStyle: "solid", strokeWidth: 1, roughness: 1,
          label: { text: it.content, fontSize: FONT_SIZES[it.look?.font_size] || 16, strokeColor: "#5c3c00", textAlign: "left" },
          customData: cd,
        };
        refs.set(it.id, id);
        break;
      case "rectangle":
      case "ellipse":
      case "diamond":
        el = {
          type: it.type, id, x, y, width: it.w, height: it.h,
          strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "hachure", strokeWidth: 2, roughness: 1,
          roundness: it.type === "rectangle" ? { type: 3 } : null,
          label: it.content ? { text: it.content, fontSize: 20, strokeColor: "#1e1e1e" } : undefined,
          customData: cd,
        };
        refs.set(it.id, id);
        break;
      case "line":
      case "arrow":
      case "freedraw": {
        const minX = Math.min(...it.points.map((p) => p[0])), minY = Math.min(...it.points.map((p) => p[1]));
        const x0 = x - minX, y0 = y - minY;
        const [px, py] = it.points[0];
        el = {
          type: it.type, id, x: x0 + px, y: y0 + py,
          points: it.points.map(([a, b]) => [a - px, b - py]),
          width: it.w, height: it.h,
          strokeColor: "#1e1e1e", strokeWidth: 2, roughness: 1, backgroundColor: "transparent",
          ...(it.type === "arrow" ? { endArrowhead: "arrow" } : {}),
          ...(it.type === "freedraw" ? { pressures: [], simulatePressure: true } : {}),
          customData: cd,
        };
        refs.set(it.id, null);
        break;
      }
      case "image":
        el = { type: "image", id, x, y, width: it.w, height: it.h, fileId: it.fileId, status: "saved", customData: cd };
        refs.set(it.id, null);
        break;
      case "raw":
        it.elements.forEach((e, i) => {
          const r = { ...e, id: `${PREFIX}r:${it.id}:${i}`, x: x + (e.x || 0), y: y + (e.y || 0), customData: cd };
          delete r.start; delete r.end;
          if (r.type === "frame") { r.children = (e.children || []).map((k) => `${PREFIX}r:${it.id}:${k}`); }
          sk.push(r);
        });
        refs.set(it.id, null);
        continue;
    }
    if (el) sk.push(hl(applyLook(el, it.look)));
  }

  for (const n of layout.notes) {
    sk.push({
      type: "rectangle",
      id: `${PREFIX}n:${n.id}`,
      x: n.x, y: n.y, width: n.w, height: n.h,
      strokeColor: "#f08c00",
      backgroundColor: "#fff3bf",
      fillStyle: "solid",
      strokeWidth: 1,
      roughness: 1,
      label: { text: n.text, fontSize: 16, strokeColor: "#5c3c00", textAlign: "left" },
      customData: { wb: "note", key: n.id },
    });
    refs.set(n.id, `${PREFIX}n:${n.id}`);
    const target = comps.get(n.target);
    if (target) {
      // A dotted leader line from the note to what it talks about.
      const note = { x: n.x, y: n.y, w: n.w, h: n.h };
      const a = clipToBox(note, center(target));
      const b = clipToBox(target, center(note));
      sk.push({
        type: "arrow",
        id: `${PREFIX}nl:${n.id}`,
        x: a[0], y: a[1],
        width: b[0] - a[0], height: b[1] - a[1],
        start: { id: `${PREFIX}n:${n.id}` },
        ...(refs.get(n.target) ? { end: { id: refs.get(n.target) } } : {}),
        startArrowhead: null,
        endArrowhead: null,
        strokeColor: "#f08c00",
        strokeStyle: "dotted",
        strokeWidth: 1,
        customData: { wb: "noteLink", key: n.id },
      });
    }
  }

  for (const e of layout.edges) {
    const a = comps.get(e.from) || notesById.get(e.from), b = comps.get(e.to) || notesById.get(e.to);
    if (!a || !b) continue;
    let geom;
    const moved = pins.has(e.from) || pins.has(e.to);
    if (e.points && e.points.length >= 2 && !moved) {
      // The route the layout found, so parallel arrows and their labels
      // don't sit on top of each other.
      const [x0, y0] = e.points[0];
      geom = {
        x: x0, y: y0,
        points: e.points.map(([x, y]) => [x - x0, y - y0]),
        roundness: e.points.length > 2 && !e.elbow ? { type: 2 } : null,
      };
    } else {
      const p = clipToBox(a, center(b)), q = clipToBox(b, center(a));
      geom = { x: p[0], y: p[1], width: q[0] - p[0], height: q[1] - p[1] };
    }
    sk.push({
      type: "arrow",
      id: `${PREFIX}e:${e.id}`,
      ...geom,
      ...(refs.get(e.from) ? { start: { id: refs.get(e.from) } } : {}),
      ...(refs.get(e.to) ? { end: { id: refs.get(e.to) } } : {}),
      strokeColor: "#1e1e1e",
      strokeWidth: 2,
      strokeStyle: e.style === "dashed" ? "dashed" : "solid",
      roughness: 1,
      label: e.label ? { text: e.label, fontSize: 16 } : undefined,
      customData: { wb: "edge", key: e.id },
    });
    applyLook(sk[sk.length - 1], e.look);
  }

  // Marks: circling, crossing out or ticking something already drawn.
  for (const m of layout.marks || []) {
    const id = `${PREFIX}m:${m.id}`;
    const cd = { wb: "mark", key: m.id };
    const col = strokeOf(m.color) || (m.mark === "check" ? "#2f9e44" : m.mark === "question" ? "#f08c00" : "#e03131");
    const line = (sfx, x1, y1, x2, y2) => ({
      type: "line", id: `${id}${sfx}`, x: x1, y: y1, points: [[0, 0], [x2 - x1, y2 - y1]],
      strokeColor: col, strokeWidth: 3, roughness: 1, customData: cd,
    });
    if (m.mark === "circle") {
      const p = 18;
      sk.push({ type: "ellipse", id, x: m.x - p, y: m.y - p, width: m.w + 2 * p, height: m.h + 2 * p, strokeColor: col, backgroundColor: "transparent", strokeWidth: 3, roughness: 2, customData: cd });
    } else if (m.mark === "strike") {
      sk.push(line("", m.x - 10, m.y + m.h / 2, m.x + m.w + 10, m.y + m.h / 2 + 4));
    } else if (m.mark === "underline") {
      sk.push(line("", m.x, m.y + m.h + 8, m.x + m.w, m.y + m.h + 6));
    } else if (m.mark === "cross") {
      sk.push(line("", m.x - 6, m.y - 6, m.x + m.w + 6, m.y + m.h + 6));
      sk.push(line(":2", m.x + m.w + 6, m.y - 6, m.x - 6, m.y + m.h + 6));
    } else if (m.mark === "check" || m.mark === "question" || m.mark === "star") {
      const t = { check: "✓", question: "?", star: "★" }[m.mark];
      sk.push({ type: "text", id, x: m.x + m.w - 6, y: m.y - 34, text: t, fontSize: 36, strokeColor: col, customData: cd });
    }
  }

  // Layer order: things sent to the back are drawn first.
  const layer = (el) => {
    const o = layout.order?.[el.customData?.key];
    return o === "back" ? -1 : o === "front" ? 1 : 0;
  };
  sk.sort((p, q) => layer(p) - layer(q));
  return sk;
}

// Convert to Excalidraw elements. Bound label text gets the id
// "<container id>:label" so it stays stable across steps, and seeds are copied
// from the previous step so shapes keep their exact hand-drawn wobble.
// The converter passes freehand strokes through untouched, so they need
// every field of a real element.
function fullFreedraw(el) {
  return {
    angle: 0, opacity: 100, strokeStyle: "solid", fillStyle: "solid", strokeWidth: 2, roughness: 1,
    backgroundColor: "transparent", strokeColor: "#1e1e1e", seed: Math.floor(Math.random() * 2 ** 31),
    version: 1, versionNonce: Math.floor(Math.random() * 2 ** 31), isDeleted: false, groupIds: [], frameId: null,
    boundElements: null, updated: Date.now(), link: null, locked: false, roundness: null, lastCommittedPoint: null,
    pressures: [], simulatePressure: true, index: null,
    ...el,
  };
}

export function toElements(skeleton, prevById) {
  const els = convertToExcalidrawElements(skeleton.map((e) => (e.type === "freedraw" ? fullFreedraw(e) : e)), { regenerateIds: false });
  const rename = new Map();
  for (const el of els) {
    if (el.type === "text" && el.containerId) rename.set(el.id, `${el.containerId}:label`);
  }
  const out = els.map((el) => {
    let next = { ...el };
    if (rename.has(el.id)) next.id = rename.get(el.id);
    if (next.boundElements) {
      next.boundElements = next.boundElements.map((b) => (rename.has(b.id) ? { ...b, id: rename.get(b.id) } : b));
    }
    const prev = prevById?.get(next.id);
    if (prev) next.seed = prev.seed;
    return next;
  });
  return out;
}
