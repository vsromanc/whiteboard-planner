import type { BoardLayout, LayoutDrawing } from "../../src/shared/types.js";

export type FinishPresetId = "plan" | "implement" | "spec" | "summarize";

export interface FinishPreset {
  id: FinishPresetId;
  label: string;
}

export interface FinishContext {
  title: string;
  drawings: LayoutDrawing[];
  layout: BoardLayout | null;
}

export const FINISH_PRESETS: FinishPreset[] = [
  { id: "plan", label: "Create a plan" },
  { id: "implement", label: "Implement it" },
  { id: "spec", label: "Write a spec" },
  { id: "summarize", label: "Summarize decisions" },
];

const GENERIC_TITLES = new Set(["skiss", "whiteboard", "untitled", "overview", "main"]);

function cleanLabel(s: string | undefined | null): string {
  return (s || "").replace(/\s+/g, " ").trim();
}

function isGenericTitle(s: string): boolean {
  const cleaned = cleanLabel(s).toLowerCase();
  return !cleaned || GENERIC_TITLES.has(cleaned);
}

function joinUnique(values: string[], limit: number): string | null {
  const seen = new Set<string>();
  const picked: string[] = [];
  for (const raw of values) {
    const cleaned = cleanLabel(raw);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(cleaned);
    if (picked.length >= limit) break;
  }
  return picked.length ? picked.join(", ") : null;
}

export function inferBoardTopic(ctx: FinishContext): string | null {
  const boardTitle = cleanLabel(ctx.title);
  if (boardTitle && !isGenericTitle(boardTitle)) {
    return boardTitle;
  }

  const drawingTopic = joinUnique(
    (ctx.drawings || []).map((d) => d.title).filter((t) => !isGenericTitle(t)),
    3,
  );
  if (drawingTopic) return drawingTopic;

  const components = ctx.layout?.components || [];
  if (components.length > 0) {
    const coreFirst = [
      ...components.filter((c) => c.importance === "core" || c.core),
      ...components.filter((c) => c.importance !== "core" && !c.core),
    ];
    const compTopic = joinUnique(coreFirst.map((c) => c.label), 3);
    if (compTopic) return compTopic;
  }

  const groupTopic = joinUnique((ctx.layout?.groups || []).map((g) => g.label), 2);
  if (groupTopic) return groupTopic;

  const itemTopic = joinUnique(
    (ctx.layout?.items || [])
      .map((it) => cleanLabel(it.title || it.text || it.content))
      .filter((t) => t.length > 0 && t.length <= 48),
    2,
  );
  if (itemTopic) return itemTopic;

  return null;
}

export function buildDefaultFinishPrompt(ctx: FinishContext, preset: FinishPresetId = "plan"): string {
  const topic = inferBoardTopic(ctx);
  const noun = ctx.drawings.length > 1 ? "these drawings" : "this drawing";
  switch (preset) {
    case "plan":
      return topic ? `Create a plan for ${topic} based on ${noun}.` : `Create an implementation plan based on ${noun}.`;
    case "implement":
      return topic ? `Implement ${topic} based on ${noun}.` : `Implement the design from ${noun}.`;
    case "spec":
      return topic ? `Write a technical spec for ${topic} based on ${noun}.` : `Write a technical spec based on ${noun}.`;
    case "summarize":
      return topic
        ? `Summarize the architecture and key decisions for ${topic} from ${noun}.`
        : `Summarize the architecture and key decisions from ${noun}.`;
  }
}
