import fs from "node:fs";
import path from "node:path";
import type { Board, SerializedBoardState } from "./board.js";
import type { Hub } from "./hub.js";
import type { Metrics } from "./metrics.js";
import type { RecentBoard, SavedFiles, TranscriptEntry } from "../shared/types.js";

export interface DiscoveredBoard extends RecentBoard {
  excalidrawPath: string;
  statePath: string;
  planPath: string;
}

function fallbackBoardTitle(id: string): string {
  const m = /^board-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-\d{2}$/.exec(id);
  if (m) return `Board ${m[1]} ${m[2]}:${m[3]}`;
  return id.replace(/[-_]+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function extractPlanTitle(planPath: string): string | null {
  try {
    const content = fs.readFileSync(planPath, "utf8");
    const m = /^\s*#\s+(.+)$/m.exec(content);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

function isGenericTitle(t: string): boolean {
  return t === "Whiteboard" || t === "Skiss";
}

function extractStateTitle(statePath: string): string | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, "utf8")) as { title?: unknown };
    if (typeof parsed?.title === "string") {
      const t = parsed.title.trim();
      if (t && !isGenericTitle(t)) return t;
    }
  } catch { /* ignore invalid state file when scanning */ }
  return null;
}

export function discoverRecentBoards(projectDir: string, limit = 5): DiscoveredBoard[] {
  const dirs = [path.join(projectDir, "skiss"), path.join(projectDir, "whiteboard")];
  const byId = new Map<string, DiscoveredBoard>();
  for (const dir of dirs) {
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const file of names) {
      if (!file.endsWith(".excalidraw")) continue;
      const excalidrawPath = path.join(dir, file);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(excalidrawPath);
        if (!stat.isFile()) continue;
      } catch {
        continue;
      }
      const id = file.slice(0, -".excalidraw".length);
      if (!id || byId.has(id)) continue;
      const statePath = path.join(dir, `${id}-state.json`);
      const planPath = path.join(dir, `${id}-plan.md`);
      const hasState = fs.existsSync(statePath);
      const hasPlan = fs.existsSync(planPath);
      const title =
        (hasState ? extractStateTitle(statePath) : null) ||
        (hasPlan ? extractPlanTitle(planPath) : null) ||
        fallbackBoardTitle(id);
      byId.set(id, {
        id,
        title,
        updatedAt: stat.mtimeMs,
        hasPlan,
        hasState,
        excalidrawPath,
        statePath,
        planPath,
      });
    }
  }
  const entries = [...byId.values()];
  entries.sort((a, b) => b.updatedAt - a.updatedAt);
  return entries.slice(0, limit);
}

export function listRecentBoards(projectDir: string, limit = 5): RecentBoard[] {
  return discoverRecentBoards(projectDir, limit).map(({ id, title, updatedAt, hasPlan, hasState }) => ({
    id,
    title,
    updatedAt,
    hasPlan,
    hasState,
  }));
}

export function rewriteLegacyExcalidraw(rawElements: unknown[], boardTitle: string): {
  elements: unknown[];
  summary: Array<{ id: string; desc: string }>;
} {
  const active = rawElements.filter(
    (el): el is Record<string, unknown> => Boolean(el && typeof el === "object" && !(el as Record<string, unknown>).isDeleted),
  );
  const idMap = new Map<string, string>();
  for (const el of active) {
    if (typeof el.id === "string" && el.id.startsWith("wb:")) {
      idMap.set(el.id, `resumed:${el.id.slice(3)}`);
    }
  }
  const mapId = (v: unknown): unknown => (typeof v === "string" && idMap.has(v) ? idMap.get(v) : v);

  const rewritten = active.map((el) => {
    const next: Record<string, unknown> = { ...el };
    if (typeof next.id === "string") next.id = mapId(next.id);
    if (typeof next.containerId === "string") next.containerId = mapId(next.containerId);
    if (typeof next.frameId === "string") next.frameId = mapId(next.frameId);
    if (Array.isArray(next.boundElements)) {
      next.boundElements = next.boundElements.map((b) => {
        if (!b || typeof b !== "object") return b;
        const rec = b as Record<string, unknown>;
        return { ...rec, id: mapId(rec.id) };
      });
    }
    if (next.startBinding && typeof next.startBinding === "object") {
      const sb = next.startBinding as Record<string, unknown>;
      next.startBinding = { ...sb, elementId: mapId(sb.elementId) };
    }
    if (next.endBinding && typeof next.endBinding === "object") {
      const eb = next.endBinding as Record<string, unknown>;
      next.endBinding = { ...eb, elementId: mapId(eb.elementId) };
    }
    if (next.customData && typeof next.customData === "object") {
      const cd = { ...(next.customData as Record<string, unknown>) };
      delete cd.wb;
      next.customData = Object.keys(cd).length ? cd : undefined;
    }
    return next;
  });

  const summary: Array<{ id: string; desc: string }> = [];
  for (const el of rewritten) {
    if (el.type === "text" && typeof el.text === "string" && el.text.trim()) {
      const id = typeof el.id === "string" ? el.id : `text-${summary.length}`;
      summary.push({ id, desc: `text "${el.text.trim().replace(/\s+/g, " ").slice(0, 80)}"` });
      if (summary.length >= 25) break;
    }
  }
  if (!summary.length) summary.push({ id: "resumed-board", desc: `resumed board "${boardTitle}"` });
  return { elements: rewritten, summary };
}

export function restoreSavedBoard(
  board: Board,
  entry: DiscoveredBoard,
  log: (...args: unknown[]) => void,
): { restoredSemantic: boolean; planExcerpt: string } {
  let restoredSemantic = false;
  if (entry.hasState) {
    try {
      const parsed = JSON.parse(fs.readFileSync(entry.statePath, "utf8")) as SerializedBoardState;
      if (parsed && parsed.version === 1) {
        board.importState(parsed);
        restoredSemantic = true;
      }
    } catch (err) {
      log(`failed to restore state ${entry.statePath}:`, err instanceof Error ? err.message : String(err));
    }
  }

  if (!restoredSemantic) {
    board.reset();
    try {
      const scene = JSON.parse(fs.readFileSync(entry.excalidrawPath, "utf8")) as { elements?: unknown[] };
      const rawEls = Array.isArray(scene?.elements) ? scene.elements : [];
      const legacy = rewriteLegacyExcalidraw(rawEls, entry.title);
      board.userElements = legacy.elements;
      board.userSummary = legacy.summary;
    } catch (err) {
      log(`failed to load legacy board ${entry.excalidrawPath}:`, err instanceof Error ? err.message : String(err));
    }
  }

  let planExcerpt = "";
  if (entry.hasPlan) {
    try {
      const rawPlan = fs.readFileSync(entry.planPath, "utf8").trim();
      planExcerpt = rawPlan.length > 2500 ? `${rawPlan.slice(0, 2500)}\n…(truncated)` : rawPlan;
    } catch { /* ignore unreadable plan */ }
  }
  return { restoredSemantic, planExcerpt };
}

export async function saveBoardFiles({
  hub,
  board,
  transcript,
  metrics,
  title,
  hostName,
  baseDir,
  targetPath,
  plan,
}: {
  hub: Hub;
  board: Board;
  transcript: TranscriptEntry[];
  metrics: Metrics;
  title: string;
  hostName: string;
  baseDir: string;
  targetPath?: string;
  plan?: string;
}): Promise<SavedFiles> {
  await hub.start();
  const res = await hub.request({ type: "export" }, 30000);
  if (res.noPage || res.timeout || !res.scene) {
    throw new Error("The board tab is not open, so there is nothing to export. Ask the user to open " + hub.url);
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const base = path.resolve(baseDir, targetPath || path.join("skiss", `board-${stamp}`));
  fs.mkdirSync(path.dirname(base), { recursive: true });

  const files: SavedFiles = {
    excalidraw: `${base}.excalidraw`,
    transcript: `${base}-transcript.md`,
    state: `${base}-state.json`,
  };
  fs.writeFileSync(files.excalidraw, JSON.stringify(res.scene, null, 2));
  fs.writeFileSync(files.state!, JSON.stringify({ ...board.exportState(), title }, null, 2));
  if (res.png) {
    files.png = `${base}.png`;
    fs.writeFileSync(files.png, Buffer.from(res.png, "base64"));
  }
  const md = transcript.map((t) => `**${t.who === "user" ? "You" : hostName}:** ${t.text}`).join("\n\n");
  fs.writeFileSync(files.transcript, `# Skiss session\n\n${md}\n`);
  if (plan) {
    files.plan = `${base}-plan.md`;
    const rel = (f: string): string => path.relative(path.dirname(files.plan!), f);
    const links = [
      files.png ? `![Board](${rel(files.png)})` : null,
      `Board: [${path.basename(files.excalidraw)}](${rel(files.excalidraw)}) (open at excalidraw.com) · Transcript: [${path.basename(files.transcript)}](${rel(files.transcript)})`,
    ]
      .filter((x): x is string => x !== null)
      .join("\n\n");
    fs.writeFileSync(files.plan, `${plan.trim()}\n\n---\n\n${links}\n`);
  }
  if (metrics.events.length > 0) {
    files.metrics = `${base}-metrics.json`;
    fs.writeFileSync(files.metrics, JSON.stringify(metrics.snapshot(), null, 2));
  }
  return files;
}
