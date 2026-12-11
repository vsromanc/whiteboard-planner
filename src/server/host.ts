import path from "node:path";
import { spawn } from "node:child_process";
import { HOST_APP_MAP } from "./constants.js";

export interface HostEnv {
  isAntigravity: boolean;
  hostName: string;
  hostProduct: string;
  defaultListenTimeout: number;
  closeGraceMs: number;
  singleTool: boolean;
}

function envVal(skissKey: string, legacyKey: string): string | undefined {
  return process.env[skissKey] ?? process.env[legacyKey];
}

export function detectHostEnv(): HostEnv {
  const hostOverride = envVal("SKISS_HOST", "WHITEBOARD_HOST");
  const isAntigravity =
    /^antigravity$/i.test(hostOverride || "") ||
    process.env.__CFBundleIdentifier === "com.google.antigravity" ||
    Boolean(process.env.ANTIGRAVITY_AGENT || process.env.ANTIGRAVITY_LS_ADDRESS);
  const hostName = hostOverride || (isAntigravity ? "Antigravity" : "Claude");
  const hostProduct = isAntigravity ? "Antigravity" : "Claude Code";
  const defaultListenTimeout = Math.min(
    1800,
    Math.max(5, Number(envVal("SKISS_LISTEN_TIMEOUT", "WHITEBOARD_LISTEN_TIMEOUT")) || (isAntigravity ? 120 : 600)),
  );
  const rawCloseGrace = envVal("SKISS_CLOSE_GRACE_MS", "WHITEBOARD_CLOSE_GRACE_MS");
  const parsedCloseGrace = rawCloseGrace !== undefined && rawCloseGrace !== "" ? Number(rawCloseGrace) : NaN;
  const closeGraceMs = Number.isFinite(parsedCloseGrace) && parsedCloseGrace >= 0 ? parsedCloseGrace : 2500;
  const rawSingleTool = envVal("SKISS_SINGLE_TOOL", "WHITEBOARD_SINGLE_TOOL");
  const singleTool =
    rawSingleTool === "1" ||
    (rawSingleTool !== "0" && /^antigravity$/i.test(hostOverride || ""));

  return { isAntigravity, hostName, hostProduct, defaultListenTimeout, closeGraceMs, singleTool };
}

export function resolveDir(d: string): string {
  return path.resolve(d.replace(/^~(?=\/|$)/, process.env.HOME || "~"));
}

// Bring the app the host runs in (terminal, editor or desktop app)
// back to the front, so the user lands next to the plan.
export function focusHost(): void {
  if (envVal("SKISS_NO_OPEN", "WHITEBOARD_NO_OPEN") || process.platform !== "darwin") return;
  const bundle = process.env.__CFBundleIdentifier;
  const termProgram = process.env.TERM_PROGRAM || "";
  const app = HOST_APP_MAP[termProgram];
  const args = bundle ? ["-b", bundle] : app ? ["-a", app] : null;
  if (!args) return;
  try {
    const child = spawn("open", args, { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
  } catch { /* best-effort OS focus */ }
}

export function openBrowser(url: string): boolean {
  if (envVal("SKISS_NO_OPEN", "WHITEBOARD_NO_OPEN")) return false;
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
