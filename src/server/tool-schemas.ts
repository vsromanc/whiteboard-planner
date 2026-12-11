import type { z as zodTypes } from "zod";
import { ARROWHEAD_TYPES, COLORS } from "../shared/constants.js";
import { ITEM_TYPES, KIND_NAMES, SIDES } from "./board.js";
import { z } from "./zod.js";

export type ZodRawShape = Record<string, zodTypes.ZodTypeAny>;

export const DRAW_TYPES = ["box", ...ITEM_TYPES, "group", "note", "raw"] as const;
export const MARK_TYPES = ["circle", "strike", "cross", "underline", "check", "star", "question", "clear"] as const;
export const DIRECTIONS = ["LR", "TB", "RL", "BT"] as const;

const colorNames = Object.keys(COLORS).join(", ");
const colorSchema = z.string().describe(`A colour name (${colorNames}) or a hex like #1971c2`);

export const lookSchema = z
  .object({
    color: colorSchema.optional().describe("Shorthand: sets the stroke and a matching light fill"),
    stroke_color: colorSchema.optional(),
    background_color: z.string().optional().describe("Fill colour: a colour name, hex, or 'none'"),
    fill: z.enum(["hachure", "cross-hatch", "solid", "zigzag"]).optional(),
    stroke_width: z.union([z.enum(["thin", "bold", "extra"]), z.number()]).optional(),
    stroke_style: z.enum(["solid", "dashed", "dotted"]).optional(),
    sloppiness: z.enum(["architect", "artist", "cartoonist"]).optional().describe("architect = neat lines, cartoonist = very rough"),
    edges: z.enum(["sharp", "round"]).optional(),
    opacity: z.number().min(0).max(100).optional(),
    font: z.enum(["hand", "normal", "heading", "code"]).optional(),
    font_size: z.union([z.enum(["small", "medium", "large", "xl"]), z.number()]).optional(),
    text_align: z.enum(["left", "center", "right"]).optional(),
    text_color: colorSchema.optional(),
    start_arrowhead: z.enum(ARROWHEAD_TYPES).optional(),
    end_arrowhead: z.enum(ARROWHEAD_TYPES).optional(),
    link: z.string().optional().describe("A URL or internal drawing link like '#drawing:<drawing_id>' to navigate to another drawing when clicked"),
    locked: z.boolean().optional(),
  })
  .optional()
  .describe("Style, like the editor's properties panel. Only set what you want to change.");

export const placeSchema = z
  .object({
    relative_to: z.string().describe("Id of anything on the board: a box, item, group, note or arrow"),
    side: z.enum(SIDES).optional().describe("below (default), above, left, right, inside (a group or box), or over (on top of it)"),
    align: z.enum(["start", "center", "end"]).optional().describe("Line up with the anchor's left/top edge (start), centre, or right/bottom edge (end)"),
    gap: z.number().optional().describe("Space between them in pixels (default about 16-20)"),
  })
  .optional()
  .describe("Where to put it, relative to something already on the board. Things placed on a box's side move with that box.");

export function toolDetail(name: string, a: Record<string, unknown> = {}): string {
  if (name === "say") return String(a.text || "").slice(0, 50);
  if (name === "connect") return `${String(a.from || "")}->${String(a.to || "")}`;
  if (name === "open") return String(a.title || (a.fresh ? "fresh" : ""));
  if (name === "read") return a.metrics ? "metrics" : "board";
  if (name === "canvas") {
    const target = a.title || a.id || a.drawing || a.direction || "";
    return target ? `${String(a.op || "")}:${String(target)}` : String(a.op || "");
  }
  if (name === "focus") {
    if (Array.isArray(a.ids) && a.ids.length) return a.ids.join(",");
    return a.highlight === false ? "clear" : String(a.drawing || "active");
  }
  if (name === "draw") {
    const kind = String(a.type || (a.elements ? "raw" : a.members ? "group" : a.target ? "note" : a.items ? "list" : "box"));
    return a.id ? `${kind}:${String(a.id)}` : kind;
  }
  if (name === "edit" || name === "remove") {
    return Array.isArray(a.ids) ? a.ids.join(",") : String(a.id || "");
  }
  return String(a.id || a.target || "");
}

export const SINGLE_TOOL_DESCRIPTION =
  "Skiss shared Excalidraw whiteboard tool. Pass action and optional params object.\n" +
  "Actions and params:\n" +
  "- open: { title?, fresh?, project_dir?, mode?, url? } (mode: local|cloud)\n" +
  "- say: { text } (one short spoken sentence; animates while drawing)\n" +
  "- listen: { timeout_seconds? } (wait for user speech, text, annotations, or sketches)\n" +
  "- read: { metrics? } (board summary with coordinates, or timing metrics when metrics: true)\n" +
  "- save: { path?, project_dir? }\n" +
  "- finish: { plan, project_dir? } (save board + Markdown plan and hand back to chat)\n" +
  "- canvas: { op: 'new'|'switch'|'layout'|'clear', title?, id?, direction?, link_from?, focus?, root?, reset_positions?, drawing? }\n" +
  "- focus: { ids?, drawing?, zoom?, highlight?, pan? } (pan/zoom viewport and/or highlight ids; highlight: false clears)\n" +
  `- draw: { type?: (${DRAW_TYPES.join("|")}), id?, label?, kind?: (${KIND_NAMES.join("|")}), near?, importance?: (core|normal|detail), icon?, connections?: [{ from?, to?, label?, style?, look? }], text?, title?, items?, points?, width?, height?, src?, members?, target?, side?, elements?, relative_to?, place?, look?, drawing? }\n` +
  "- connect: { from, to, label?, style?, look? } (style: solid|dashed)\n" +
  "- edit: { id?, ids?, label?, text?, title?, items?, kind?, importance?, icon?, look?, layer?: (front|back), place?, mark?: (circle|strike|cross|underline|check|star|question|clear), mark_color? }\n" +
  "- remove: { id?, ids? }";
