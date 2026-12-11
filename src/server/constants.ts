export const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

export const IMAGE_EXT_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

export const DRAW_TOOLS = new Set(["canvas", "focus", "draw", "connect", "edit", "remove"]);

export const HOST_APP_MAP: Record<string, string> = {
  Apple_Terminal: "Terminal",
  "iTerm.app": "iTerm",
  vscode: "Visual Studio Code",
  WezTerm: "WezTerm",
  ghostty: "Ghostty",
};

export const DEFAULT_VIEWPORT = { width: 1100, height: 720, zoom: null, known: false } as const;
export const GROUP_PAD = { top: 52, right: 32, bottom: 32, left: 32 } as const;
export const DRAWING_GAP = 140;
export const DRAWING_PAD = { x: 32, top: 36, bottom: 32 } as const;
export const EMPTY_FRAME_SIZE = { w: 460, h: 300 } as const;
export const MIN_FRAME_SIZE = { w: 360, h: 240 } as const;
export const DAGRE_GRAPH_DEFAULTS = { nodesep: 68, edgesep: 32, ranksep: 72, marginx: 24, marginy: 24 } as const;

export const CUT_IN_MSG = " The user has started talking over you, so stop here and call listen() now to hear them.";
export const CANCELLED_MSG =
  "The user cancelled the Skiss session and returned to the chat without saving a plan. " +
  "Do not call say(), finish(), or listen(). Stop using Skiss tools and respond briefly in the chat to continue normally.";
export const CLOSED_MSG =
  "The user closed the Skiss tab, so the session has ended without saving a plan. " +
  "Do not call say(), finish(), listen(), or open() again unless the user asks. " +
  "Stop using Skiss tools and reply briefly in the chat to continue normally.";
