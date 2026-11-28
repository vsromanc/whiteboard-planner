// Turns the server's layout (components, edges, groups, notes with positions)
// into Excalidraw elements with stable ids, so that the animator can diff one
// step against the next.

import { convertToExcalidrawElements } from "@excalidraw/excalidraw";

export const PREFIX = "wb:";
export const isClaude = (el) => typeof el.id === "string" && el.id.startsWith(PREFIX);

const HIGHLIGHT = "#e8590c";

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

  for (const c of layout.components) {
    const pin = pins.get(c.id);
    const x = pin ? pin.x : c.x;
    const y = pin ? pin.y : c.y;
    comps.set(c.id, { x, y, w: c.w, h: c.h });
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
        end: { id: `${PREFIX}c:${n.target}` },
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
    const a = comps.get(e.from), b = comps.get(e.to);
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
        roundness: e.points.length > 2 ? { type: 2 } : null,
      };
    } else {
      const p = clipToBox(a, center(b)), q = clipToBox(b, center(a));
      geom = { x: p[0], y: p[1], width: q[0] - p[0], height: q[1] - p[1] };
    }
    sk.push({
      type: "arrow",
      id: `${PREFIX}e:${e.id}`,
      ...geom,
      start: { id: `${PREFIX}c:${e.from}` },
      end: { id: `${PREFIX}c:${e.to}` },
      strokeColor: "#1e1e1e",
      strokeWidth: 2,
      strokeStyle: e.style === "dashed" ? "dashed" : "solid",
      roughness: 1,
      label: e.label ? { text: e.label, fontSize: 16 } : undefined,
      customData: { wb: "edge", key: e.id },
    });
  }
  return sk;
}

// Convert to Excalidraw elements. Bound label text gets the id
// "<container id>:label" so it stays stable across steps, and seeds are copied
// from the previous step so shapes keep their exact hand-drawn wobble.
export function toElements(skeleton, prevById) {
  const els = convertToExcalidrawElements(skeleton, { regenerateIds: false });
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
