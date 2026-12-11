import { ICONS, KINDS, KIND_NAMES } from "./board.js";
import { CUT_IN_MSG } from "./constants.js";
import { loadImage } from "./images.js";
import type { SessionContext } from "./session.js";
import { DIRECTIONS, DRAW_TYPES, MARK_TYPES, lookSchema, placeSchema } from "./tool-schemas.js";
import { isGenericTitle, type ToolHelpers } from "./tools.js";
import { z } from "./zod.js";
import type { Rect } from "../shared/types.js";

export function registerDrawingTools(ctx: SessionContext, h: ToolHelpers): void {
  const { S, board, hub } = ctx;
  const { reg, guard, text, drawStep } = h;
  const kindList = Object.keys(KINDS).join(", ");

  reg(
    "canvas",
    {
      description:
        "Manage side-by-side drawings and layout: 'new' creates a drawing, 'switch' activates one, 'layout' sets direction/tree/reset, 'clear' wipes assistant elements.",
      inputSchema: {
        op: z.enum(["new", "switch", "layout", "clear"]).describe("Operation to perform on the canvas"),
        title: z.string().optional().describe("For op 'new' (required) or 'switch' (optional rename)"),
        id: z.string().optional().describe("For op 'new' (optional slug) or 'switch' (drawing id or title)"),
        direction: z.enum(DIRECTIONS).optional().describe("For op 'new' or 'layout': LR, TB, RL, or BT"),
        link_from: z.string().optional().describe("For op 'new': element id to attach a clickable '#drawing:<id>' jump link onto"),
        focus: z.boolean().optional().describe("For op 'switch': pan/zoom view to this drawing (default true)"),
        root: z.string().optional().describe("For op 'layout': box id at top of tree, or '' to return to flow layout"),
        reset_positions: z.boolean().optional().describe("For op 'layout': forget manual drags/placements and re-lay out everything"),
        drawing: z.string().optional().describe("For op 'layout' or 'clear' (or fallback id for 'switch')"),
      },
    },
    guard(async ({ op, title, id, direction, link_from, focus = true, root, reset_positions, drawing }) => {
      if (op === "new") {
        if (!title || !title.trim()) throw new Error("canvas(op: 'new') requires 'title'.");
        const defaultMainTitle = isGenericTitle(S.title) ? "Overview" : S.title!;
        const res = board.newDrawing({ title, id, direction, link_from }, defaultMainTitle);
        S.viewedDrawing = res.id;
        const stepRes = await drawStep(`Created side-by-side drawing "${res.title}" (id: ${res.id})${res.linkedFrom ? ` and linked from ${res.linkedFrom}` : ""}.`);
        hub.broadcast({ type: "focus_drawing", id: res.id });
        return stepRes;
      }
      if (op === "switch") {
        const targetId = id || drawing;
        if (!targetId) throw new Error("canvas(op: 'switch') requires 'id' (or 'drawing').");
        const res = board.switchDrawing({ id: targetId, title });
        if (focus) S.viewedDrawing = res.id;
        const stepRes = await drawStep(`Switched to drawing "${res.title}" (${res.id}).`);
        if (focus) hub.broadcast({ type: "focus_drawing", id: res.id });
        return stepRes;
      }
      if (op === "layout") {
        board.setLayout({ direction, root, reset_positions, drawing });
        const mode = board.root ? `a ${board.direction} tree from ${board.root}` : board.direction;
        return drawStep(`Layout is now ${mode}.\n\n${board.summary(S.viewedDrawing)}`);
      }
      if (drawing) {
        const d = board.ensureDrawing(drawing);
        board.clearDrawing(d.id);
        return drawStep(`Cleared drawing "${d.title}" (${d.id}).`);
      }
      const keepUser = { elements: board.userElements, summary: board.userSummary };
      board.reset();
      board.userElements = keepUser.elements;
      board.userSummary = keepUser.summary;
      S.viewedDrawing = null;
      return drawStep("Board cleared.");
    }),
  );

  reg(
    "focus",
    {
      description:
        "Pan/zoom the viewport to frame elements, a drawing, or 'all' drawings, and/or highlight elements while talking (pass highlight: false to clear highlights).",
      inputSchema: {
        ids: z.array(z.string()).optional().describe("Ids of boxes, items, groups, or notes to frame and/or highlight"),
        drawing: z.string().optional().describe("Drawing id/title to frame, or 'all' to zoom out and show all drawings"),
        zoom: z.number().min(0.2).max(2).optional().describe("Optional explicit zoom level (e.g. 1.0)"),
        highlight: z.boolean().optional().describe("True to highlight ids, false to clear highlights (omit to keep current highlights)"),
        pan: z.boolean().optional().describe("Pan/zoom the camera (defaults to true unless only clearing highlights)"),
      },
    },
    guard(async ({ ids, drawing, zoom, highlight, pan }) => {
      await hub.start();
      if (highlight === true) {
        board.highlights = new Set((ids || []).map((s) => board.resolve(s) || s.toLowerCase()));
      } else if (highlight === false) {
        board.highlights = new Set();
      }
      const skipPan = pan === false || (highlight === false && pan !== true && !drawing && zoom === undefined && (!ids || ids.length === 0));
      if (skipPan) {
        return drawStep(highlight === false ? "Cleared highlights." : ids?.length ? `Highlighted ${ids.join(", ")}.` : "Cleared highlights.");
      }
      if (highlight !== undefined) {
        const stepRes = await drawStep(highlight ? `Highlighted ${(ids || []).join(", ")}.` : "Cleared highlights.");
        if (!hub.connected || S.cutIn || S.closedReason === "closed" || S.closedReason === "cancel") return stepRes;
      }

      const layout = board.lastLayout || board.layout();
      if (drawing === "all") {
        const res = await hub.request({ type: "focus_view", all: true, zoom }, 30000);
        if (res.viewport) ctx.updateViewport(res.viewport);
        const stop = ctx.consumeStop();
        if (stop) return text(ctx.stopMessage(stop));
        const zoomPct = S.viewport ? ` (${Math.round(S.viewport.zoom * 100)}% zoom)` : "";
        return text(`Zoomed out to show all drawings${zoomPct}.${ctx.noPageHint(res)}${res.interrupted || S.cutIn ? CUT_IN_MSG : ""}`);
      }
      if (ids && ids.length > 0) {
        const rectById = new Map<string, Rect>();
        for (const c of layout.components) rectById.set(c.id, { x: c.x, y: c.y, w: c.w, h: c.h });
        for (const it of layout.items) rectById.set(it.id, { x: it.x, y: it.y, w: it.w, h: it.h });
        for (const g of layout.groups) rectById.set(g.id, { x: g.x, y: g.y, w: g.w, h: g.h });
        for (const n of layout.notes) rectById.set(n.id, { x: n.x, y: n.y, w: n.w, h: n.h });
        const matched = ids.map((raw) => rectById.get(board.resolve(raw, board.activeDrawing) || raw) || rectById.get(raw)).filter((r): r is Rect => Boolean(r));
        if (!matched.length) throw new Error(`None of [${ids.join(", ")}] matched anything on the board. Call read() to see ids.`);
        const minX = Math.min(...matched.map((r) => r.x));
        const minY = Math.min(...matched.map((r) => r.y));
        const bounds: Rect = { x: minX, y: minY, w: Math.max(...matched.map((r) => r.x + r.w)) - minX, h: Math.max(...matched.map((r) => r.y + r.h)) - minY };
        const res = await hub.request({ type: "focus_view", bounds, zoom, minZoom: 0.78, maxZoom: 1.15 }, 30000);
        if (res.viewport) ctx.updateViewport(res.viewport);
        const stop = ctx.consumeStop();
        if (stop) return text(ctx.stopMessage(stop));
        const zoomPct = S.viewport ? ` (${Math.round(S.viewport.zoom * 100)}% zoom)` : "";
        return text(`Focused view on ${ids.join(", ")}${zoomPct}.${ctx.noPageHint(res)}${res.interrupted || S.cutIn ? CUT_IN_MSG : ""}`);
      }
      const targetDrawing = drawing ? board.resolveDrawing(drawing) : board.drawings.get(board.activeDrawing);
      const d = targetDrawing ? layout.drawings.find((x) => x.id === targetDrawing.id) : layout.drawings[0];
      if (!d || d.elementCount === 0) throw new Error(drawing ? `Drawing "${drawing}" not found or empty.` : "Nothing on the board to focus on yet.");
      const res = await hub.request({ type: "focus_view", bounds: { x: d.x, y: d.y, w: d.w, h: d.h }, zoom, minZoom: 0.78, maxZoom: 1.0 }, 30000);
      if (res.viewport) ctx.updateViewport(res.viewport);
      const stop = ctx.consumeStop();
      if (stop) return text(ctx.stopMessage(stop));
      const zoomPct = S.viewport ? ` (${Math.round(S.viewport.zoom * 100)}% zoom)` : "";
      return text(`Focused view on drawing "${d.title}"${zoomPct}.${ctx.noPageHint(res)}${res.interrupted || S.cutIn ? CUT_IN_MSG : ""}`);
    }),
  );

  reg(
    "draw",
    {
      description:
        `Draw on the board: box (system component; kinds: ${kindList}), text, list, sticky, rectangle/ellipse/diamond, icon, line/arrow/freedraw, image, group (labelled frame), note (attached to target), or raw (Excalidraw skeletons).`,
      inputSchema: {
        type: z.enum(DRAW_TYPES).optional().describe("What to draw (default 'box', or inferred from members/target/elements/items)"),
        id: z.string().optional().describe("Short stable id (required for box; auto-generated otherwise if omitted)"),
        label: z.string().optional().describe("For box or group: text label (use \\n for a second line)"),
        kind: z.enum(KIND_NAMES).optional().describe("For box: shape and colour (default service)"),
        near: z.string().optional().describe("For box: id of a box this one belongs next to if unconnected"),
        importance: z.enum(["core", "normal", "detail"]).optional().describe("For box: core (bigger, central), normal, or detail (smaller)"),
        connections: z
          .array(
            z.object({
              from: z.string().optional().describe("Source id (omit to connect FROM this new box)"),
              to: z.string().optional().describe("Target id (omit to connect TO this new box)"),
              label: z.string().optional(),
              style: z.enum(["solid", "dashed"]).optional(),
              look: lookSchema,
            }),
          )
          .optional()
          .describe("For box: connect in the same step so it lands directly in place"),
        text: z.string().optional().describe("For note, text, sticky, shapes, or icon caption"),
        title: z.string().optional().describe("For list: heading above bullets"),
        items: z.array(z.string()).optional().describe("For list: bullet strings"),
        icon: z.string().optional().describe(`For box, icon, or shape: name (${Object.keys(ICONS).slice(0, 20).join(", ")}, ...) or emoji`),
        points: z.array(z.array(z.number())).optional().describe("For line, arrow, freedraw: relative [x, y] points"),
        width: z.number().optional(),
        height: z.number().optional(),
        src: z.string().optional().describe("For image: local file path, http(s) URL, or data: URL"),
        members: z.array(z.string()).optional().describe("For group: ids of boxes or items inside the frame"),
        target: z.string().optional().describe("For note: id of the thing it attaches to"),
        side: z.enum(["below", "above", "left", "right"]).optional().describe("For note: which side of target"),
        elements: z.array(z.record(z.string(), z.any())).optional().describe("For raw: Excalidraw element skeletons"),
        relative_to: z.string().optional().describe("For raw: anchor element id"),
        place: placeSchema,
        look: lookSchema,
        drawing: z.string().optional().describe("Optional drawing id (defaults to active drawing or anchor's drawing)"),
      },
    },
    guard(async (args) => {
      const resolved =
        args.type ??
        (args.elements?.length ? "raw" : args.members?.length ? "group" : args.target ? "note" : args.items?.length ? "list" : "box");
      if (resolved === "box") {
        const boxLabel = args.label ?? args.text;
        if (!args.id || !boxLabel) throw new Error("draw(type: 'box') requires 'id' and 'label'.");
        const { id, existed, renamedFrom, connectedEdges } = board.addComponent({
          id: args.id,
          label: boxLabel,
          kind: args.kind,
          near: args.near,
          importance: args.importance,
          icon: args.icon,
          place: args.place,
          look: args.look,
          drawing: args.drawing,
          connections: args.connections,
        });
        const renameHint = renamedFrom ? ` (scoped from "${renamedFrom}" to avoid colliding with another drawing)` : "";
        const edgeHint = connectedEdges?.length ? ` and connected (${connectedEdges.join(", ")})` : "";
        return drawStep(`${existed ? "Updated" : "Drew"} ${id}${renameHint}${edgeHint}.`);
      }
      if (resolved === "group") {
        const groupLabel = args.label ?? args.title ?? args.text;
        if (!groupLabel || !args.members?.length) throw new Error("draw(type: 'group') requires 'label' and 'members'.");
        const { id } = board.group({ id: args.id, label: groupLabel, members: args.members, look: args.look });
        return drawStep(`Grouped as ${id}.`);
      }
      if (resolved === "note") {
        const noteText = args.text ?? args.label;
        if (!args.target || !noteText) throw new Error("draw(type: 'note') requires 'target' and 'text'.");
        const { id } = board.annotate({ target: args.target, text: noteText, side: args.side });
        return drawStep(`Added note ${id}.`);
      }
      if (resolved === "raw") {
        if (!args.elements?.length) throw new Error("draw(type: 'raw') requires 'elements'.");
        const { id } = board.drawRaw({ id: args.id, elements: args.elements, relative_to: args.relative_to, drawing: args.drawing });
        return drawStep(`Drew ${args.elements.length} raw element(s) as ${id}.`);
      }
      const file = resolved === "image" && args.src ? await loadImage(args.src, ctx.workDir()) : null;
      const { id, existed, renamedFrom } = board.drawItem(
        { ...args, type: resolved, text: args.text ?? args.label },
        () => file,
      );
      const renameHint = renamedFrom ? ` (scoped from "${renamedFrom}" to avoid colliding with another drawing)` : "";
      return drawStep(`${existed ? "Redrew" : "Drew"} ${resolved} ${id}${renameHint}.`);
    }),
  );

  reg(
    "connect",
    {
      description: "Draw an arrow from one thing to another (boxes, drawn items, or notes).",
      inputSchema: {
        from: z.string(),
        to: z.string(),
        label: z.string().optional().describe("A word or two on the arrow, such as 'HTTPS' or 'writes'"),
        style: z.enum(["solid", "dashed"]).optional().describe("dashed for async, optional, or proposed flows"),
        look: lookSchema,
      },
    },
    guard(async (args) => {
      const { id } = board.connect(args);
      return drawStep(`Connected (${id}).`);
    }),
  );

  reg(
    "edit",
    {
      description: "Edit anything on the board in one step: update content/kind/importance/icon, restyle look/layer, move relative to another element, or mark (circle/strike/check/clear).",
      inputSchema: {
        id: z.string().optional().describe("Id of the thing to edit (box, item, group, note, or arrow)"),
        ids: z.array(z.string()).min(1).optional().describe("Multiple ids for batch edits"),
        label: z.string().optional(),
        text: z.string().optional(),
        title: z.string().optional(),
        items: z.array(z.string()).optional(),
        kind: z.enum(KIND_NAMES).optional(),
        importance: z.enum(["core", "normal", "detail"]).optional(),
        icon: z.string().optional(),
        look: lookSchema,
        layer: z.enum(["front", "back"]).optional().describe("Bring to front or send to back"),
        place: placeSchema,
        mark: z.enum(MARK_TYPES).optional(),
        mark_color: z.string().optional().describe("Optional colour for mark"),
      },
    },
    guard(async ({ id, ids, label, text: newText, title, items, kind, importance, icon, look, layer, place, mark, mark_color }) => {
      const targets = ids?.length ? ids : id ? [id] : [];
      if (!targets.length) throw new Error("edit requires 'id' or 'ids'.");
      const hasContent =
        label !== undefined || newText !== undefined || title !== undefined || items !== undefined ||
        kind !== undefined || importance !== undefined || icon !== undefined;
      const hasStyle = look !== undefined || layer !== undefined;
      const hasPlace = place !== undefined;
      const hasMark = mark !== undefined;
      if (!hasContent && !hasStyle && !hasPlace && !hasMark) {
        throw new Error("edit requires at least one change (label, text, title, items, kind, importance, icon, look, layer, place, or mark).");
      }
      for (const t of targets) {
        if (hasContent) board.update({ id: t, label, text: newText, title, items, kind, importance, icon });
        if (hasStyle) board.restyle(t, { ...(look || {}), ...(layer ? { layer } : {}) });
        if (hasPlace) board.move({ id: t, ...place! });
        if (hasMark) board.mark({ target: t, mark: mark!, color: mark_color });
      }
      return drawStep(`Edited ${targets.join(", ")}.`);
    }),
  );

  reg(
    "remove",
    {
      description: "Erase one or more elements (boxes, items, arrows, groups, notes, marks, or drawings). Erasing a box also erases its arrows, notes, and marks.",
      inputSchema: {
        id: z.string().optional().describe("Id to erase"),
        ids: z.array(z.string()).min(1).optional().describe("Multiple ids to erase"),
      },
    },
    guard(async ({ id, ids }) => {
      const targets = ids?.length ? ids : id ? [id] : [];
      if (!targets.length) throw new Error("remove requires 'id' or 'ids'.");
      for (const t of targets) board.remove(t);
      return drawStep(`Erased ${targets.join(", ")}.`);
    }),
  );
}
