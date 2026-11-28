// Plain-language summary of what the user drew, so Claude can talk about
// "your cache box" without seeing pixels.

import { isClaude } from "./scene.js";

const SHAPE_NAMES = { rectangle: "box", ellipse: "ellipse", diamond: "diamond" };

export function describeUserBoard(elements) {
  const live = elements.filter((e) => !e.isDeleted);
  const byId = new Map(live.map((e) => [e.id, e]));
  const labelOf = (el) => {
    if (!el) return null;
    if (isClaude(el)) return el.customData?.key || null;
    if (el.type === "text") return el.text;
    const t = (el.boundElements || []).find((b) => b.type === "text");
    const txt = t && byId.get(t.id);
    return txt ? txt.text : `an unlabeled ${SHAPE_NAMES[el.type] || el.type}`;
  };
  const claudeBoxes = live.filter((e) => isClaude(e) && e.customData?.wb === "component");
  const nearest = (el) => {
    const cx = el.x + el.width / 2, cy = el.y + el.height / 2;
    let best = null, bestD = 320;
    for (const c of claudeBoxes) {
      const d = Math.hypot(c.x + c.width / 2 - cx, c.y + c.height / 2 - cy);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best ? ` near ${best.customData.key}` : "";
  };

  const out = [];
  for (const el of live) {
    if (isClaude(el)) continue;
    let desc = null;
    if (SHAPE_NAMES[el.type]) {
      const t = (el.boundElements || []).find((b) => b.type === "text");
      const txt = t && byId.get(t.id);
      desc = txt ? `${SHAPE_NAMES[el.type]} "${txt.text}"${nearest(el)}` : `an empty ${SHAPE_NAMES[el.type]}${nearest(el)}`;
    } else if (el.type === "text" && !el.containerId) {
      desc = `text "${el.text}"${nearest(el)}`;
    } else if (el.type === "text" && el.containerId && isClaude(byId.get(el.containerId) || {})) {
      continue;
    } else if (el.type === "arrow" || el.type === "line") {
      const from = labelOf(byId.get(el.startBinding?.elementId));
      const to = labelOf(byId.get(el.endBinding?.elementId));
      const kind = el.type === "arrow" ? "arrow" : "line";
      const label = (el.boundElements || []).map((b) => byId.get(b.id)).find((t) => t?.type === "text");
      desc = from || to
        ? `${kind} from ${from ? `"${from}"` : "nowhere"} to ${to ? `"${to}"` : "nowhere"}${label ? ` labeled "${label.text}"` : ""}`
        : `a loose ${kind}${nearest(el)}`;
    } else if (el.type === "freedraw") {
      desc = `a freehand sketch${nearest(el)}`;
    } else if (el.type !== "text") {
      desc = `a ${el.type}${nearest(el)}`;
    }
    if (desc) out.push({ id: el.id, desc });
  }
  return out;
}
