import path from "node:path";
import { spawn } from "node:child_process";

export interface HostEnv {
  isAntigravity: boolean;
  hostName: string;
  hostProduct: string;
  defaultListenTimeout: number;
  closeGraceMs: number;
  singleTool: boolean;
}

export function detectHostEnv(): HostEnv {
  const isAntigravity =
    /^antigravity$/i.test(process.env.WHITEBOARD_HOST || "") ||
    process.env.__CFBundleIdentifier === "com.google.antigravity" ||
    Boolean(process.env.ANTIGRAVITY_AGENT || process.env.ANTIGRAVITY_LS_ADDRESS);
  const hostName = process.env.WHITEBOARD_HOST || (isAntigravity ? "Antigravity" : "Claude");
  const hostProduct = isAntigravity ? "Antigravity" : "Claude Code";
  const defaultListenTimeout = Math.min(
    1800,
    Math.max(5, Number(process.env.WHITEBOARD_LISTEN_TIMEOUT) || (isAntigravity ? 120 : 600)),
  );
  const rawCloseGrace = process.env.WHITEBOARD_CLOSE_GRACE_MS;
  const parsedCloseGrace = rawCloseGrace !== undefined && rawCloseGrace !== "" ? Number(rawCloseGrace) : NaN;
  const closeGraceMs = Number.isFinite(parsedCloseGrace) && parsedCloseGrace >= 0 ? parsedCloseGrace : 2500;
  const singleTool =
    process.env.WHITEBOARD_SINGLE_TOOL === "1" ||
    (process.env.WHITEBOARD_SINGLE_TOOL !== "0" && /^antigravity$/i.test(process.env.WHITEBOARD_HOST || ""));

  return { isAntigravity, hostName, hostProduct, defaultListenTimeout, closeGraceMs, singleTool };
}

export function resolveDir(d: string): string {
  return path.resolve(d.replace(/^~(?=\/|$)/, process.env.HOME || "~"));
}

// Bring the app the host runs in (terminal, editor or desktop app)
// back to the front, so the user lands next to the plan.
export function focusHost(): void {
  if (process.env.WHITEBOARD_NO_OPEN || process.platform !== "darwin") return;
  const bundle = process.env.__CFBundleIdentifier;
  const termProgram = process.env.TERM_PROGRAM || "";
  const appMap: Record<string, string> = {
    Apple_Terminal: "Terminal",
    "iTerm.app": "iTerm",
    vscode: "Visual Studio Code",
    WezTerm: "WezTerm",
    ghostty: "Ghostty",
  };
  const app = appMap[termProgram];
  const args = bundle ? ["-b", bundle] : app ? ["-a", app] : null;
  if (!args) return;
  try {
    const child = spawn("open", args, { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
  } catch { /* best-effort OS focus */ }
}

export function openBrowser(url: string): boolean {
  if (process.env.WHITEBOARD_NO_OPEN) return false;
  const [cmd, args]: [string, string[]] =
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
