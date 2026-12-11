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

export const ANNOTATE_COLORS = [
  { name: "red", hex: "#e03131" },
  { name: "orange", hex: "#e8590c" },
  { name: "blue", hex: "#1971c2" },
  { name: "green", hex: "#2f9e44" },
] as const;

export const DEFAULT_ANNOTATE_COLOR = "#e03131";
export const TARGET_WB_KINDS = new Set(["component", "item", "group", "note", "edge"]);

export type FinishPresetId = "plan" | "implement" | "spec" | "summarize";

export interface FinishPreset {
  id: FinishPresetId;
  label: string;
}

export const FINISH_PRESETS: FinishPreset[] = [
  { id: "plan", label: "Create a plan" },
  { id: "implement", label: "Implement it" },
  { id: "spec", label: "Write a spec" },
  { id: "summarize", label: "Summarize decisions" },
];

export const GENERIC_TITLES = new Set(["skiss", "whiteboard", "untitled", "overview", "main"]);

export const HIGHLIGHT_COLOR = "#e8590c";
export const EXCALIDRAW_FONTS: Record<string, number> = { hand: 5, normal: 6, heading: 7, code: 8 };
export const STROKE_WIDTHS: Record<string, number> = { thin: 1, bold: 2, extra: 4 };
export const SLOPPINESS: Record<string, number> = { architect: 0, artist: 1, cartoonist: 2 };
export const SHAPE_NAMES: Record<string, string> = { rectangle: "box", ellipse: "ellipse", diamond: "diamond" };
export const ANIMATOR_SHAPES = new Set(["rectangle", "ellipse", "diamond"]);

// The built-in voices vary a lot. These names are the natural-sounding ones on
// macOS, Windows, Chrome and Edge; anything else is the robotic default.
export const GOOD_VOICE_PATTERNS = [
  /natural/i,
  /neural/i,
  /premium/i,
  /enhanced/i,
  /siri/i,
  /^Google (US|UK) English/i,
  /^(Ava|Evan|Zoe|Samantha|Alex|Daniel|Karen|Moira|Serena|Tom)\b/i,
];

export const SPEECH_CHARS_PER_SEC = 15; // a relaxed speaking pace, used to time captions
export const MIC_SAMPLE_RATE = 16000;
export const MIC_PREROLL_SEC = 0.35;

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "wb-theme";
export const THEME_OPTIONS: ReadonlyArray<{ id: ThemePreference; label: string }> = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];
