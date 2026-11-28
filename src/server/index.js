// Whiteboard MCP server.
//
// Claude Code starts this over stdio. The first tool call starts a small local
// web server with the board page. Claude drives the session with the tools
// below; the page animates every change at a human pace and only then lets the
// tool call return.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { Board, KINDS } from "./board.js";
import { Hub } from "./hub.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(process.env.WHITEBOARD_WEB_ROOT || path.join(here, "web"));
const log = (...a) => console.error("[whiteboard]", ...a);

const board = new Board();
const inbox = []; // user messages not yet returned by listen()
let inboxWaiter = null;
const transcript = []; // {who, text, at}
let lastSeenUser = new Map(); // user element id -> desc, as of the last listen()
let listening = false;
let title = "Whiteboard";

function pushInbox(item) {
  inbox.push(item);
  if (inboxWaiter) { const w = inboxWaiter; inboxWaiter = null; w(); }
}

const hub = new Hub({
  webRoot,
  log,
  getSnapshot: () => ({
    layout: board.layout(),
    userElements: board.userElements,
    transcript,
    listening,
    title,
  }),
  onMessage(msg) {
    if (msg.type === "user_message" && typeof msg.text === "string" && msg.text.trim()) {
      const text = msg.text.trim();
      transcript.push({ who: "user", text, at: Date.now() });
      hub.broadcast({ type: "transcript", entry: transcript.at(-1) });
      pushInbox({ text, source: msg.source === "voice" ? "spoke" : "typed" });
    } else if (msg.type === "finish") {
      transcript.push({ who: "user", text: "(pressed Finish & send plan)", at: Date.now() });
      hub.broadcast({ type: "transcript", entry: transcript.at(-1) });
      pushInbox({ text: "(pressed Finish & send plan)", source: "button", finish: true });
    } else if (msg.type === "user_board") {
      board.userElements = Array.isArray(msg.elements) ? msg.elements : [];
      board.userSummary = Array.isArray(msg.summary) ? msg.summary : [];
      for (const m of msg.moved || []) {
        if (board.components.has(m.id)) board.pinned.set(m.id, { x: Math.round(m.x), y: Math.round(m.y) });
      }
    }
  },
});

// Bring the app Claude Code runs in (terminal, editor or the Claude app)
// back to the front, so the user lands next to the plan.
function focusClaude() {
  if (process.env.WHITEBOARD_NO_OPEN || process.platform !== "darwin") return;
  const bundle = process.env.__CFBundleIdentifier;
  const app = { Apple_Terminal: "Terminal", "iTerm.app": "iTerm", vscode: "Visual Studio Code", WezTerm: "WezTerm", ghostty: "Ghostty" }[process.env.TERM_PROGRAM];
  const args = bundle ? ["-b", bundle] : app ? ["-a", app] : null;
  if (!args) return;
  try {
    const child = spawn("open", args, { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
  } catch { /* ignore */ }
}

function openBrowser(url) {
  if (process.env.WHITEBOARD_NO_OPEN) return false;
  const [cmd, args] =
    process.platform === "darwin" ? ["open", [url]]
    : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : ["xdg-open", [url]];
  try {
    const child = spawn(cmd, args, { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

const text = (t) => ({ content: [{ type: "text", text: t }] });
const fail = (t) => ({ content: [{ type: "text", text: t }], isError: true });

function noPageHint(res) {
  return res.noPage ? ` (No board tab is open, so nothing was shown. Ask the user to open ${hub.url} or call open_board.)` : "";
}

// Push the current layout to the page and wait until it has been drawn.
async function drawStep(note) {
  await hub.start();
  const res = await hub.request({ type: "step", layout: board.layout() }, 120000);
  return text(`${note}${noPageHint(res)}`);
}

function guard(fn) {
  return async (args) => {
    try { return await fn(args); }
    catch (err) { return fail(err.message || String(err)); }
  };
}

const server = new McpServer(
  { name: "whiteboard", version: "0.4.0" },
  {
    instructions:
      "Tools for a shared whiteboard in the user's browser. When the user types /whiteboard or asks for the whiteboard, call open_board at once, without asking anything in chat first, and ask your questions on the board with say(). " +
      "Talk with say(), wait for the user with listen(), and draw one small step at a time with add_component, connect, group and annotate. " +
      "Each drawing call animates on the board before it returns, so draw a little, then check in.",
  },
);

const kindList = Object.keys(KINDS).join(", ");

server.registerTool(
  "open_board",
  {
    description: "Start the whiteboard and open it in the user's browser. Call this once at the start of a whiteboard session.",
    inputSchema: {
      title: z.string().optional().describe("Short title for the session, shown at the top of the page"),
      fresh: z.boolean().optional().describe("Clear the board and the chat first (default false)"),
    },
  },
  guard(async ({ title: newTitle, fresh }) => {
    const url = await hub.start();
    if (fresh) {
      board.reset();
      transcript.length = 0;
      inbox.length = 0;
      lastSeenUser = new Map();
      hub.broadcast({ type: "snapshot", layout: board.layout(), userElements: [], transcript, listening });
    }
    if (newTitle) { title = newTitle; hub.broadcast({ type: "title", title }); }
    const opened = hub.connected ? "already open" : openBrowser(url) ? "opening in the browser" : "could not open a browser";
    // Give a freshly opened tab a moment to connect.
    for (let i = 0; i < 40 && !hub.connected; i++) await new Promise((r) => setTimeout(r, 250));
    return text(
      `Whiteboard at ${url} (${opened}; ${hub.connected ? "page connected" : "page not connected yet"}).\n` +
        "Tell the user the URL in case the tab did not open. Then greet them with say() and call listen().",
    );
  }),
);

server.registerTool(
  "say",
  {
    description:
      "Say one or two short spoken sentences to the user. They appear in the board's chat (and are read aloud if the user turned voice on). " +
      "Returns after the user has had time to read or hear it. Plain conversational text only: no markdown, no lists.",
    inputSchema: { text: z.string().describe("What to say, as you would say it out loud") },
  },
  guard(async ({ text: t }) => {
    await hub.start();
    transcript.push({ who: "claude", text: t, at: Date.now() });
    const res = await hub.request({ type: "say", entry: transcript.at(-1) }, 60000);
    if (res.interrupted) return text("The user started typing, so they may want to cut in. Consider calling listen() now.");
    if (inbox.length) return text(`Said.${noPageHint(res)} The user has sent a message meanwhile; call listen() to read it.`);
    return text(`Said.${noPageHint(res)}`);
  }),
);

server.registerTool(
  "listen",
  {
    description:
      "Wait for the user's next message (spoken with push-to-talk or typed in the board's chat box), and get any changes they drew on the board since the last listen(). Spoken messages come from speech-to-text, so read past small transcription errors. " +
      "Blocks until they send something. Call it whenever it is the user's turn.",
    inputSchema: {
      timeout_seconds: z.number().int().min(5).max(1800).optional().describe("Give up waiting after this long (default 600)"),
    },
  },
  guard(async ({ timeout_seconds = 600 }) => {
    await hub.start();
    if (!inbox.length) {
      listening = true;
      hub.broadcast({ type: "listening", on: true });
      await new Promise((resolve) => {
        const timer = setTimeout(() => { inboxWaiter = null; resolve(); }, timeout_seconds * 1000);
        inboxWaiter = () => { clearTimeout(timer); resolve(); };
      });
      listening = false;
      hub.broadcast({ type: "listening", on: false });
    }
    // Give a quick follow-up message a moment to arrive, like a person finishing a thought.
    await new Promise((r) => setTimeout(r, 400));

    const parts = [];
    const msgs = inbox.splice(0);
    for (const m of msgs) if (!m.finish) parts.push(`User (${m.source || "typed"}): ${m.text}`);
    if (msgs.some((m) => m.finish)) {
      parts.push(
        "The user pressed the Finish & send plan button. Wrap up now: say() a one-sentence recap, then call finish_plan() with the full written plan. Don't ask more questions first.",
      );
    }

    const now = new Map(board.userSummary.map((u) => [u.id, u.desc]));
    const added = [...now].filter(([id]) => !lastSeenUser.has(id)).map(([, d]) => `added ${d}`);
    const changed = [...now].filter(([id, d]) => lastSeenUser.has(id) && lastSeenUser.get(id) !== d).map(([, d]) => `changed to ${d}`);
    const removed = [...lastSeenUser].filter(([id]) => !now.has(id)).map(([, d]) => `removed ${d}`);
    lastSeenUser = now;
    const boardChanges = [...added, ...changed, ...removed];
    if (boardChanges.length) parts.push(`User's board changes:\n- ${boardChanges.join("\n- ")}`);

    if (!parts.length) return text("No reply yet. The user may be thinking or away; call listen() again to keep waiting.");
    return text(parts.join("\n\n"));
  }),
);

server.registerTool(
  "add_component",
  {
    description:
      `Draw one box on the board, such as a service, database or client. Layout is automatic: it puts core boxes in the middle, ` +
      `routes arrows around each other and places notes beside their box. Kinds: ${kindList}. Re-using an id updates that box.`,
    inputSchema: {
      id: z.string().describe("Short stable id, such as 'api' or 'orders-db'"),
      label: z.string().describe("Text in the box. Keep it to a few words; use \\n for a second line"),
      kind: z.enum(Object.keys(KINDS)).optional().describe("Shape and color (default service)"),
      near: z.string().optional().describe("Id of a component this one belongs next to, if it is not connected to anything yet"),
      importance: z.enum(["core", "normal", "detail"]).optional().describe(
        "core: the one or two boxes the whole design hangs on; drawn bigger and kept in the middle. detail: a minor helper, drawn smaller. Default normal (an existing box keeps its importance).",
      ),
    },
  },
  guard(async (args) => {
    const { id, existed } = board.addComponent(args);
    return drawStep(`${existed ? "Updated" : "Drew"} ${id}.`);
  }),
);

server.registerTool(
  "connect",
  {
    description: "Draw an arrow from one component to another.",
    inputSchema: {
      from: z.string(),
      to: z.string(),
      label: z.string().optional().describe("A word or two on the arrow, such as 'HTTPS' or 'writes'"),
      style: z.enum(["solid", "dashed"]).optional().describe("dashed for async, optional or proposed flows"),
    },
  },
  guard(async (args) => {
    const { id } = board.connect(args);
    return drawStep(`Connected (${id}).`);
  }),
);

server.registerTool(
  "group",
  {
    description: "Draw a labelled frame around related components, such as 'Region A' or 'Write path'.",
    inputSchema: {
      id: z.string().optional(),
      label: z.string(),
      members: z.array(z.string()).min(1).describe("Component ids inside the frame"),
    },
  },
  guard(async (args) => {
    const { id } = board.group(args);
    return drawStep(`Grouped as ${id}.`);
  }),
);

server.registerTool(
  "annotate",
  {
    description: "Stick a short note next to a component or group: a tradeoff, an open question, or a number. One line, or a few bullet lines each starting with \"- \". Prefer connected boxes over notes for anything structural.",
    inputSchema: {
      target: z.string().describe("Component or group id"),
      text: z.string().describe("One short sentence"),
    },
  },
  guard(async (args) => {
    const { id } = board.annotate(args);
    return drawStep(`Added note ${id}.`);
  }),
);

server.registerTool(
  "update",
  {
    description: "Change the label, kind or importance of something on the board (component, group, note or arrow id).",
    inputSchema: {
      id: z.string(),
      label: z.string().optional(),
      kind: z.enum(Object.keys(KINDS)).optional(),
      importance: z.enum(["core", "normal", "detail"]).optional().describe("For a component: core boxes are bigger and central, detail boxes smaller"),
    },
  },
  guard(async (args) => {
    board.update(args);
    return drawStep(`Updated ${args.id}.`);
  }),
);

server.registerTool(
  "remove",
  {
    description: "Erase something from the board. Removing a component also removes its arrows and notes.",
    inputSchema: { id: z.string() },
  },
  guard(async ({ id }) => {
    board.remove(id);
    return drawStep(`Erased ${id}.`);
  }),
);

server.registerTool(
  "highlight",
  {
    description: "Point at part of the board while you talk about it. Pass an empty list to clear.",
    inputSchema: { ids: z.array(z.string()) },
  },
  guard(async ({ ids }) => {
    board.highlights = new Set(ids.map((s) => s.toLowerCase()));
    return drawStep(ids.length ? `Highlighted ${ids.join(", ")}.` : "Cleared highlights.");
  }),
);

server.registerTool(
  "set_direction",
  {
    description: "Change the flow direction of the diagram: LR (left to right, default) or TB (top to bottom).",
    inputSchema: { direction: z.enum(["LR", "TB"]) },
  },
  guard(async ({ direction }) => {
    board.direction = direction;
    return drawStep(`Layout is now ${direction}.`);
  }),
);

server.registerTool(
  "read_board",
  {
    description: "Get a text summary of everything on the board, including what the user drew themselves.",
    inputSchema: {},
  },
  guard(async () => text(board.summary())),
);

server.registerTool(
  "clear_board",
  {
    description: "Wipe Claude's drawing from the board (the user's own drawing stays). Only do this if the user asks.",
    inputSchema: {},
  },
  guard(async () => {
    const keepUser = { elements: board.userElements, summary: board.userSummary };
    board.reset();
    board.userElements = keepUser.elements;
    board.userSummary = keepUser.summary;
    return drawStep("Board cleared.");
  }),
);

async function saveBoard(p, plan) {
  await hub.start();
  const res = await hub.request({ type: "export" }, 30000);
  if (res.noPage || res.timeout || !res.scene) throw new Error("The board tab is not open, so there is nothing to export. Ask the user to open " + hub.url);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const base = path.resolve(process.cwd(), p || path.join("whiteboard", `board-${stamp}`));
  fs.mkdirSync(path.dirname(base), { recursive: true });
  const files = { excalidraw: `${base}.excalidraw` };
  fs.writeFileSync(files.excalidraw, JSON.stringify(res.scene, null, 2));
  if (res.png) {
    files.png = `${base}.png`;
    fs.writeFileSync(files.png, Buffer.from(res.png, "base64"));
  }
  const md = transcript.map((t) => `**${t.who === "user" ? "You" : "Claude"}:** ${t.text}`).join("\n\n");
  files.transcript = `${base}-transcript.md`;
  fs.writeFileSync(files.transcript, `# Whiteboard session\n\n${md}\n`);
  if (plan) {
    files.plan = `${base}-plan.md`;
    const rel = (f) => path.relative(path.dirname(files.plan), f);
    const links = [
      files.png ? `![Board](${rel(files.png)})` : null,
      `Board: [${path.basename(files.excalidraw)}](${rel(files.excalidraw)}) (open at excalidraw.com) · Transcript: [${path.basename(files.transcript)}](${rel(files.transcript)})`,
    ].filter(Boolean).join("\n\n");
    fs.writeFileSync(files.plan, `${plan.trim()}\n\n---\n\n${links}\n`);
  }
  return files;
}

server.registerTool(
  "save_board",
  {
    description:
      "Save the board as an .excalidraw file and a PNG, plus the chat transcript as Markdown, without ending the session.",
    inputSchema: {
      path: z.string().optional().describe("File path without extension (default: whiteboard/board-<timestamp> in the current project)"),
    },
  },
  guard(async ({ path: p }) => {
    const files = await saveBoard(p);
    return text(`Saved:\n${Object.values(files).join("\n")}\n\nBoard summary:\n${board.summary()}`);
  }),
);

server.registerTool(
  "finish_plan",
  {
    description:
      "End the whiteboard session and hand the plan back to this conversation. Saves the board (.excalidraw, .png), the transcript, and your plan as Markdown, " +
      "closes the board (or shows a done screen) and brings the user back to this conversation. Call it when the user says they are done or presses Finish & send plan.",
    inputSchema: {
      plan: z
        .string()
        .describe(
          "The full plan in Markdown: # title, ## Goal, ## Components (and how they connect), ## Decisions (each with the options considered and why one won), ## Open questions, ## Next steps (concrete build steps in order).",
        ),
    },
  },
  guard(async ({ plan }) => {
    const files = await saveBoard(undefined, plan);
    hub.broadcast({ type: "plan", plan, files });
    setTimeout(focusClaude, 1500);
    return text(
      `Plan handed back. Files:\n${Object.values(files).join("\n")}\n\n` +
        "The board page now shows a short done screen and the user has been brought back here. In this conversation (not with say), show the user the plan in full, link the plan file, and ask whether to start building it. " +
        "From here on, work normally in this conversation.\n\n" +
        `Board summary:\n${board.summary()}`,
    );
  }),
);

await server.connect(new StdioServerTransport());
log("MCP server ready");
