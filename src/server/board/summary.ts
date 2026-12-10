import type { Look, NormalizedPlace } from "../../shared/types.js";
import { itemText } from "./catalog.js";
import { boundsOf } from "./geometry.js";
import { computeViewportReport } from "./layout.js";
import type { BoardGroup, BoardStateView } from "./types.js";

export function formatBoardSummary(board: BoardStateView, viewedDrawing?: string | null): string {
  board.ensureMigrated();
  const lines: string[] = [];
  if (board.viewport && Number.isFinite(board.viewport.width) && Number.isFinite(board.viewport.height)) {
    lines.push(`Viewport: ${Math.round(board.viewport.width)}×${Math.round(board.viewport.height)} px (zoom ${Math.round((board.viewport.zoom || 1) * 100)}%).`);
  }
  const multi = board.drawings.size > 1 || [...board.drawings.values()].some((d) => d.explicit);
  if (!board.components.size && !board.items.size && !board.userSummary.length && !multi) {
    lines.push("The board is empty.");
    return lines.join("\n");
  }
  const L = board.layout();
  const rep = computeViewportReport(board);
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
    if (viewedDrawing && viewedDrawing !== board.activeDrawing && board.drawings.has(viewedDrawing)) {
      const vd = board.drawings.get(viewedDrawing)!;
      lines.push(`User is currently viewing drawing: ${vd.id} ("${vd.title}").`);
    }
  }
  const lookStr = (l: Look | undefined): string => {
    const keys = Object.entries(l || {}).filter(([k]) => k !== "layer");
    return keys.length ? ` {${keys.map(([k, v]) => `${k}: ${String(v)}`).join(", ")}}` : "";
  };
  const placeStr = (p: NormalizedPlace | undefined): string => (p ? ` ${p.side} ${p.anchor}` : "");
  const drawingTag = (dId?: string): string => (board.drawings.size > 1 && dId ? ` [drawing ${dId}]` : "");
  const groupOf = (id: string): BoardGroup | undefined => [...board.groups.values()].find((g) => g.members.includes(id));

  if (board.components.size) {
    lines.push("Components:");
    for (const c of board.components.values()) {
      const grp = groupOf(c.id);
      lines.push(`- ${c.id}: "${c.label}" (${c.kind}${c.importance && c.importance !== "normal" ? `, ${c.importance}` : ""})${c.icon ? ` icon ${c.icon}` : ""}${grp ? ` in group ${grp.id}` : ""}${placeStr(c.place)}${lookStr(c.look)}${drawingTag(c.drawing)}${board.pinned.has(c.id) ? " [moved by user]" : ""}`);
    }
  }
  if (board.items.size) {
    lines.push("Drawn items:");
    for (const it of board.items.values()) {
      const what = it.type === "raw" ? `${(it.elements || []).length} raw elements` : it.type === "image" ? "image" : `"${itemText(it).replace(/\n/g, " / ")}"`;
      const grp = groupOf(it.id);
      lines.push(`- ${it.id}: ${it.type} ${what}${placeStr(it.place)}${it.anchor ? ` relative to ${it.anchor}` : ""}${grp ? ` in group ${grp.id}` : ""}${lookStr(it.look)}${drawingTag(it.drawing)}`);
    }
  }
  if (board.edges.size) {
    lines.push("Connections:");
    for (const e of board.edges.values()) lines.push(`- ${e.id}: ${e.from} -> ${e.to}${e.label ? ` "${e.label}"` : ""}${e.style === "dashed" ? " (dashed)" : ""}${lookStr(e.look)}`);
  }
  if (board.groups.size) {
    lines.push("Groups:");
    for (const g of board.groups.values()) lines.push(`- ${g.id}: "${g.label}" = [${g.members.join(", ")}]${lookStr(g.look)}`);
  }
  if (board.notes.size) {
    lines.push("Notes:");
    for (const n of board.notes.values()) lines.push(`- ${n.id} on ${n.target}: "${n.text}"`);
  }
  if (board.marks.size) {
    lines.push("Marks:");
    for (const m of board.marks.values()) lines.push(`- ${m.mark} on ${m.target}`);
  }

  // Where things actually are, so what Claude says about the picture
  // ("BigQuery on the left") matches what the user sees.
  const placed = [
    ...L.components.map((c) => ({ id: c.id, x: c.x, y: c.y, w: c.w, h: c.h })),
    ...L.items.map((i) => ({ id: i.id, x: i.x, y: i.y, w: i.w, h: i.h })),
    ...L.notes.map((n) => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h })),
  ].filter((r) => [r.x, r.y, r.w, r.h].every(Number.isFinite));
  const placedBounds = boundsOf(placed);
  if (placedBounds) {
    const x1 = placedBounds.x;
    const x2 = x1 + placedBounds.w;
    const y1 = placedBounds.y;
    const y2 = y1 + placedBounds.h;
    const third = (v: number, a: number, b: number, names: [string, string, string]): string =>
      b - a < 1 ? names[1] : names[Math.min(2, Math.floor(((v - a) / (b - a)) * 3))];
    const mode = board.root
      ? `a tree hanging ${{ TB: "down", BT: "up", LR: "right", RL: "left" }[board.direction]} from ${board.root}`
      : `flowing ${{ LR: "left to right", RL: "right to left", TB: "top to bottom", BT: "bottom to top" }[board.direction]}`;
    lines.push(`Where things are, as drawn (layout: ${mode}; x grows right, y grows down):`);
    for (const r of placed) {
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const row = third(cy, y1, y2, ["top", "middle", "bottom"]);
      const col = third(cx, x1, x2, ["left", "centre", "right"]);
      lines.push(`- ${r.id}: ${row === "middle" && col === "centre" ? "centre" : `${row} ${col}`} (x ${Math.round(r.x - x1)}, y ${Math.round(r.y - y1)}, ${Math.round(r.w)}x${Math.round(r.h)})`);
    }
  }
  if (board.userSummary.length) {
    lines.push("Drawn by the user:");
    for (const u of board.userSummary) lines.push(`- ${u.desc}`);
  }
  return lines.join("\n");
}
