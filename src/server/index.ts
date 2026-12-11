// Skiss MCP server: the tools and their state handling.
//
// Claude Code / Antigravity starts shim.ts over stdio. The first tool call
// starts the web server with the board page. The launcher owns the MCP
// connection and calls install() again each time this module is rebuilt,
// keeping the board, chat, inbox, and browser connection alive across reloads.

import path from "node:path";
import { fileURLToPath } from "node:url";
import type { McpServer, RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { detectHostEnv } from "./host.js";
import { Hub, type HubOptions } from "./hub.js";
import { createSessionContext, type ServerState } from "./session.js";
import { registerSkissTools } from "./tools.js";

export { Board } from "./board.js";
export { Hub, type HubOptions } from "./hub.js";
export type { HubHandlers, InboxItem, ServerState } from "./session.js";

export interface InstallOptions {
  webRoot?: string;
  createHub?: (opts: HubOptions) => Hub;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultWebRoot = path.resolve(process.env.SKISS_WEB_ROOT || process.env.WHITEBOARD_WEB_ROOT || path.join(here, "web"));
const log = (...a: unknown[]): void => console.error("[skiss]", ...a);

export function install(server: McpServer, S: ServerState, opts: InstallOptions = {}): RegisteredTool[] {
  const env = detectHostEnv();
  const ctx = createSessionContext(S, env, opts.webRoot || defaultWebRoot, log, opts.createHub);
  return registerSkissTools(server, ctx);
}
