import type { McpServer, RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z as zodTypes } from "zod";
import { CUT_IN_MSG, DRAW_TOOLS } from "./constants.js";
import type { SessionContext } from "./session.js";
import { SINGLE_TOOL_DESCRIPTION, toolDetail, type ZodRawShape } from "./tool-schemas.js";
import { registerDrawingTools } from "./tools-drawing.js";
import { registerSessionTools } from "./tools-session.js";
import { z } from "./zod.js";
import type { MetricBreakdown } from "../shared/types.js";

interface StoredToolDef {
  config: {
    description: string;
    inputSchema: ZodRawShape;
  };
  handler: (args: Record<string, unknown>) => Promise<CallToolResult>;
}

export interface ToolHelpers {
  reg: <TShape extends ZodRawShape>(
    name: string,
    config: { description: string; inputSchema: TShape },
    handler: (args: zodTypes.infer<zodTypes.ZodObject<TShape>>) => Promise<CallToolResult>,
  ) => void;
  guard: <TArgs>(fn: (args: TArgs) => Promise<CallToolResult>) => (args: TArgs) => Promise<CallToolResult>;
  text: (t: string) => CallToolResult;
  fail: (t: string) => CallToolResult;
  setBreakdown: (b: MetricBreakdown | null) => void;
  drawStep: (note: string, computeMs?: number) => Promise<CallToolResult>;
}

export const isGenericTitle = (t: string | null | undefined): boolean => !t || t === "Skiss" || t === "Whiteboard";

export function registerSkissTools(server: McpServer, ctx: SessionContext): RegisteredTool[] {
  const { S, env, board, hub, metrics, inbox } = ctx;
  const defs = new Map<string, StoredToolDef>();
  let currentBreakdown: MetricBreakdown | null = null;

  const text = (t: string): CallToolResult => ({ content: [{ type: "text" as const, text: t }] });
  const fail = (t: string): CallToolResult => ({ content: [{ type: "text" as const, text: t }], isError: true });

  function guard<TArgs>(fn: (args: TArgs) => Promise<CallToolResult>): (args: TArgs) => Promise<CallToolResult> {
    return async (args: TArgs) => {
      try {
        return await fn(args);
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    };
  }

  function reg<TShape extends ZodRawShape>(
    name: string,
    config: { description: string; inputSchema: TShape },
    handler: (args: zodTypes.infer<zodTypes.ZodObject<TShape>>) => Promise<CallToolResult>,
  ): void {
    const timedHandler = async (args: Record<string, unknown>): Promise<CallToolResult> => {
      if (DRAW_TOOLS.has(name)) {
        const stop = ctx.consumeStop();
        if (stop) return text(ctx.stopMessage(stop));
        if (!hub.connected && (S.closedReason === "closed" || S.closedReason === "cancel")) {
          return text(ctx.stopMessage(S.closedReason));
        }
        if (S.cutIn || inbox.length > 0) {
          return text("Stopped: the user cut in and is talking over you. Stop drawing and call listen() now to hear their correction.");
        }
      }
      const handle = metrics.onToolStart(name, toolDetail(name, args));
      currentBreakdown = null;
      try {
        return await handler(args as zodTypes.infer<zodTypes.ZodObject<TShape>>);
      } finally {
        metrics.onToolEnd(handle, currentBreakdown);
        currentBreakdown = null;
        ctx.pushMetrics();
      }
    };
    defs.set(name, { config, handler: timedHandler });
  }

  async function drawStep(note: string, computeMs = 0): Promise<CallToolResult> {
    await hub.start();
    const layoutT0 = Date.now();
    const layout = board.layout();
    const layoutMs = Date.now() - layoutT0;
    const ackT0 = Date.now();
    const res = await hub.request({ type: "step", layout }, 120000);
    const pageAckMs = Date.now() - ackT0;
    if (res.viewport) ctx.updateViewport(res.viewport);
    currentBreakdown = { computeMs: computeMs + layoutMs, layoutMs, pageAckMs, ...(res.timing || {}) };
    const stop = ctx.consumeStop();
    if (stop) return text(ctx.stopMessage(stop));
    const rep = board.viewportReport();
    let spaceHint = "";
    if (rep && rep.crowded && rep.elementCount >= 3) {
      const fitPct = Math.round(rep.fitZoom * 100);
      const advice = rep.tooWide
        ? 'Try canvas(op: "layout", direction: "TB"), branching around a core box instead of a long chain, splitting details into canvas(op: "new"), or zooming in with focus().'
        : rep.tooTall
          ? 'Try splitting deeper details into a side-by-side canvas(op: "new"), or zooming in on a section with focus().'
          : 'Try shorter labels, splitting details into a side-by-side canvas(op: "new"), or zooming in on a section with focus().';
      spaceHint = `\n[Space note: Active drawing is ${rep.drawingW}×${rep.drawingH} px vs ${rep.viewportW}×${rep.viewportH} px viewport (fit zoom ${fitPct}%). ${advice}]`;
    }
    return text(`${note}${ctx.noPageHint(res)}${res.interrupted || S.cutIn ? CUT_IN_MSG : ""}${spaceHint}`);
  }

  const helpers: ToolHelpers = {
    reg,
    guard,
    text,
    fail,
    setBreakdown: (b) => { currentBreakdown = b; },
    drawStep,
  };
  registerSessionTools(ctx, helpers);
  registerDrawingTools(ctx, helpers);

  const tools: RegisteredTool[] = [];
  if (!env.singleTool) {
    for (const [name, def] of defs) tools.push(server.registerTool(name, def.config, def.handler));
    return tools;
  }

  const actionNames = [...defs.keys()] as [string, ...string[]];
  tools.push(
    server.registerTool(
      "skiss",
      {
        description: SINGLE_TOOL_DESCRIPTION,
        inputSchema: {
          action: z.enum(actionNames).describe("Skiss action to perform"),
          params: z.record(z.string(), z.any()).optional().describe("Parameters for the action (omit or {} if none)"),
        },
      },
      guard(async ({ action, params }) => {
        const def = defs.get(action);
        if (!def) return fail(`Unknown action: ${action}`);
        const parsed = z.object(def.config.inputSchema).safeParse(params || {});
        if (!parsed.success) return fail(`Invalid params for ${action}: ${parsed.error.message}`);
        return await def.handler(parsed.data);
      }),
    ),
  );
  return tools;
}
