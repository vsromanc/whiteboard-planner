// Whiteboard MCP launcher.
//
// Claude Code starts this file over stdio and keeps the connection for the
// whole session. All the real work lives in core.mjs (built from index.js).
// When core.mjs is rebuilt, the launcher loads the new code and swaps the
// tools in place, keeping the board, the chat and the browser connection, and
// tells Claude the tool list changed. When the board page is rebuilt, the
// open tab reloads itself. So a rebuild takes effect without restarting
// Claude.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

globalThis.__wbZod = z;

const here = path.dirname(fileURLToPath(import.meta.url));
const corePath = path.join(here, "core.mjs");
const pageIndex = path.join(process.env.WHITEBOARD_WEB_ROOT || path.join(here, "web"), "index.html");
const log = (...a) => console.error("[whiteboard]", ...a);

const server = new McpServer(
  { name: "whiteboard", version: "0.7.0" },
  {
    capabilities: { tools: { listChanged: true } },
    instructions:
      "Tools for a shared whiteboard in the user's browser. When the user types /whiteboard or asks for the whiteboard, call open_board at once, without asking anything in chat first, and ask your questions on the board with say(). " +
      "Talk with say(), wait for the user with listen(), and draw one small step at a time with add_component, draw, connect, group and annotate. " +
      "You can draw anything a person could draw in the editor (text, lists, shapes, icons, lines, freehand, images, frames, any style), placed relative to anything, so never tell the user you can't draw something. " +
      "Each drawing call animates on the board before it returns, so draw a little, then check in.",
  },
);

const S = {}; // state that survives reloads (see install() in index.js)
let tools = [];
let current = null; // the core module in use
let loadedStamp = 0;

const stamp = (f) => {
  try { return fs.statSync(f).mtimeMs; } catch { return 0; }
};

async function load() {
  const t = stamp(corePath);
  if (!t || t === loadedStamp) return;
  let mod;
  try {
    mod = await import(`${pathToFileURL(corePath).href}?v=${t}`);
  } catch (err) {
    log(`new code failed to load, keeping the old one: ${err.stack || err}`);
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
    log(`new code failed to start, going back to the old one: ${err.stack || err}`);
    for (const tool of tools) try { tool.remove(); } catch { /* ignore */ }
    tools = current ? current.install(server, S) : [];
  }
}

await load();
await server.connect(new StdioServerTransport());
log("MCP server ready");

if (!process.env.WHITEBOARD_NO_WATCH) {
  // Poll rather than fs.watch: builds replace whole folders, which drops
  // directory watchers.
  let timer = null;
  fs.watchFile(corePath, { interval: 700 }, () => {
    clearTimeout(timer);
    timer = setTimeout(load, 300);
  });
  let pageStamp = stamp(pageIndex);
  let pageTimer = null;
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
