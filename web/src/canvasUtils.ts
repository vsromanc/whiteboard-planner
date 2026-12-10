import { exportToBlob } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { BoardLayout, Rect, SavedFiles } from "../../src/shared/types.js";

export const CLOUD_PROVIDERS = new Set(["elevenlabs", "openai", "deepgram"]);

export const PROVIDER_NAMES: Record<string, string> = {
  elevenlabs: "ElevenLabs",
  openai: "OpenAI",
  deepgram: "Deepgram",
  browser: "Browser",
  off: "Off",
};

export const TEMPLATES: Array<{ id: string; icon: string; label: string; prompt: string }> = [
  { id: "arch", icon: "🏗", label: "Architecture", prompt: "Let's design a system architecture. Ask me what we're building." },
  { id: "flow", icon: "🔀", label: "User flow", prompt: "Let's map out a user flow step by step. Ask me what flow we're designing." },
  { id: "data", icon: "🗄", label: "Data model", prompt: "Let's design a data model with entities and relationships. Ask me what domain we're modeling." },
  { id: "compare", icon: "⚖️", label: "Compare options", prompt: "Let's compare a few design options side by side using a decision diagram. Ask me what decision we're weighing." },
];

export interface ChatMessage {
  key: number;
  who: "user" | "claude";
  text: string;
  shown: number;
  drawingId?: string;
  drawingTitle?: string;
  isAnnotation?: boolean;
}

export interface PlanState {
  plan: string;
  files: SavedFiles;
}

export const ls = (k: string, d: string): string => localStorage.getItem(k) ?? d;

export const fmtMs = (ms: number | null | undefined): string =>
  ms === null || ms === undefined ? "—" : ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(2)}s`;

export const fmtAgo = (ts: number): string => {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
};

export function layoutHasContent(layout: BoardLayout, userElements?: readonly unknown[]): boolean {
  return Boolean(
    layout.components.length ||
      (layout.items?.length ?? 0) ||
      (layout.notes?.length ?? 0) ||
      (layout.groups?.length ?? 0) ||
      (layout.drawings?.length ?? 0) > 1 ||
      layout.drawings?.some((d) => d.explicit) ||
      (userElements?.length ?? 0),
  );
}

export function boundsOfRects(rects: readonly Rect[]): Rect | null {
  if (!rects.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  return Number.isFinite(minX) ? { x: minX, y: minY, w: maxX - minX, h: maxY - minY } : null;
}

export function allSceneBounds(layout: BoardLayout | null, api: ExcalidrawImperativeAPI | null): Rect | null {
  const list = layout?.drawings || [];
  if (list.length > 0) return boundsOfRects(list);
  if (!api) return null;
  const els = api.getSceneElements().filter((e) => !e.isDeleted);
  return boundsOfRects(els.map((e) => ({ x: e.x, y: e.y, w: e.width, h: e.height })));
}

export function activeBoundsOf(layout: BoardLayout): Rect | null {
  const list = layout.drawings || [];
  if (list.length <= 1 && !list.some((d) => d.explicit)) return null;
  const d = list.find((x) => x.id === layout.activeDrawing);
  return d ? { x: d.x, y: d.y, w: d.w, h: d.h } : null;
}

// Text is measured when it is placed, and the hand-drawn font loads in
// pieces (by character range). Load the pieces this drawing needs first,
// or labels are measured too narrow and get clipped at the edges.
export async function fontsForLayout(layout: BoardLayout): Promise<void> {
  const texts = [
    ...(layout.drawings || []).map((d) => d.title),
    ...layout.components.map((c) => c.label),
    ...(layout.items || []).map((i) => i.content || i.text || ""),
    ...(layout.notes || []).map((n) => n.text),
    ...(layout.edges || []).map((e) => e.label || ""),
    ...(layout.groups || []).map((g) => g.label || ""),
  ].join(" ");
  const families = new Set(["Excalifont"]);
  const fontMap: Record<string, string> = { normal: "Nunito", heading: "Lilita One", code: "Comic Shanns" };
  for (const x of [...layout.components, ...(layout.items || []), ...(layout.edges || []), ...(layout.groups || [])]) {
    const f = x.look?.font ? fontMap[x.look.font] : undefined;
    if (f) families.add(f);
  }
  try {
    await Promise.race([
      Promise.all([...families].map((f) => document.fonts.load(`20px "${f}"`, texts || "A"))),
      new Promise<void>((r) => setTimeout(r, 2500)),
    ]);
  } catch { /* draw anyway if font preload times out */ }
}

export async function exportScenePng(
  api: ExcalidrawImperativeAPI,
  elements: readonly ExcalidrawElement[],
  opts?: { maxWidthOrHeight?: number },
): Promise<string | null> {
  try {
    const blob = await exportToBlob({
      elements,
      appState: { ...api.getAppState(), exportBackground: true, viewBackgroundColor: "#ffffff" },
      files: api.getFiles(),
      mimeType: "image/png",
      exportPadding: 24,
      ...(opts?.maxWidthOrHeight ? { maxWidthOrHeight: opts.maxWidthOrHeight } : {}),
    });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(bin);
  } catch (err) {
    console.error(err);
    return null;
  }
}
