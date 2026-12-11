// Skiss MCP launcher.
//
// Claude Code / Antigravity starts this file over stdio and keeps the connection
// for the whole session. All the real work lives in core.mjs (built from index.ts).
// When core.mjs is rebuilt, the launcher loads the new code and swaps the
// tools in place, keeping the board, the chat and the browser connection, and
// tells the host the tool list changed. When the board page is rebuilt, the
// open tab reloads itself. So a rebuild takes effect without restarting.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { McpServer, type RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type { ServerState } from "./index.js";

globalThis.__wbZod = z;

const here = path.dirname(fileURLToPath(import.meta.url));
const corePath = path.join(here, "core.mjs");
const pageIndex = path.join(process.env.SKISS_WEB_ROOT || process.env.WHITEBOARD_WEB_ROOT || path.join(here, "web"), "index.html");
const log = (...a: unknown[]): void => console.error("[skiss]", ...a);

interface CoreModule {
  install(server: McpServer, S: ServerState): RegisteredTool[];
}

const server = new McpServer(
  { name: "skiss", version: "0.8.0" },
  {
    capabilities: { tools: { listChanged: true } },
    instructions:
      "Tools for Skiss, a live shared whiteboard in the user's browser. When the user types /skiss or asks for the whiteboard, call open at once, without asking anything in chat first, and ask your questions on the board with say(). " +
      "Talk with say(), wait for the user with listen(), and draw one small step at a time with draw, connect, edit, canvas, focus, and remove. Read or save with read, save, and finish. " +
      "You can draw anything a person could draw in the editor (boxes, lists, notes, groups, text, shapes, icons, lines, freehand, images, raw elements, any style), placed relative to anything, so never tell the user you can't draw something. " +
      "Each drawing call animates on the board before it returns, so draw a little, then check in.",
  },
);

const S: ServerState = {}; // state that survives reloads (see install() in index.ts)
let tools: RegisteredTool[] = [];
let current: CoreModule | null = null; // the core module in use
let loadedStamp = 0;

const stamp = (f: string): number => {
  try { return fs.statSync(f).mtimeMs; } catch { return 0; }
};

async function load(): Promise<void> {
  const t = stamp(corePath);
  if (!t || t === loadedStamp) return;
  let mod: CoreModule;
  try {
    mod = (await import(`${pathToFileURL(corePath).href}?v=${t}`)) as CoreModule;
  } catch (err) {
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    log(`new code failed to load, keeping the old one: ${msg}`);
    return;
  }
  const old = tools;
  for (const tool of old) tool.remove();
  try {
    tools = mod.install(server, S);
    current = mod;
    loadedStamp = t;
    if (old.length) log("reloaded the board code");
  } catch (err) {
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    log(`new code failed to start, going back to the old one: ${msg}`);
    for (const tool of tools) try { tool.remove(); } catch { /* ignore */ }
    tools = current ? current.install(server, S) : [];
  }
}

await load();
await server.connect(new StdioServerTransport());
log("MCP server ready");

if (!process.env.SKISS_NO_WATCH && !process.env.WHITEBOARD_NO_WATCH) {
  // Poll rather than fs.watch: builds replace whole folders, which drops
  // directory watchers.
  let timer: ReturnType<typeof setTimeout> | undefined;
  fs.watchFile(corePath, { interval: 700 }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => { void load(); }, 300);
  });
  let pageStamp = stamp(pageIndex);
  let pageTimer: ReturnType<typeof setTimeout> | undefined;
  fs.watchFile(pageIndex, { interval: 700 }, () => {
    clearTimeout(pageTimer);
    pageTimer = setTimeout(() => {
      const t = stamp(pageIndex);
      if (!t || t === pageStamp) return;
      pageStamp = t;
      log("board page rebuilt, reloading the tab");
      S.hub?.broadcast({ type: "reload" });
    }, 600);
  });
}
