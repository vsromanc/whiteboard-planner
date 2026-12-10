import type {
  FontSizeChoice,
  Importance,
  Kind,
  KindStyle,
  Look,
  Size,
} from "../../shared/types.js";
import type { BoardComponent, BoardItem } from "./types.js";

export const KIND_NAMES = [
  "service",
  "database",
  "queue",
  "cache",
  "client",
  "storage",
  "external",
  "generic",
  "decision",
] as const;

export const KINDS: Record<Kind, KindStyle> = {
  service: { shape: "rectangle", bg: "#d0ebff", stroke: "#1971c2" },
  database: { shape: "ellipse", bg: "#d3f9d8", stroke: "#2f9e44" },
  queue: { shape: "rectangle", bg: "#fff3bf", stroke: "#f08c00" },
  cache: { shape: "rectangle", bg: "#ffe3e3", stroke: "#e03131" },
  client: { shape: "rectangle", bg: "#f1f3f5", stroke: "#495057" },
  storage: { shape: "ellipse", bg: "#e5dbff", stroke: "#6741d9" },
  external: { shape: "rectangle", bg: "transparent", stroke: "#495057", dashed: true },
  generic: { shape: "rectangle", bg: "transparent", stroke: "#1e1e1e" },
  decision: { shape: "diamond", bg: "#fff9db", stroke: "#f08c00" },
};

// Named colours: stroke for lines and text, bg for fills.
export const COLORS: Record<string, { stroke: string; bg: string }> = {
  black: { stroke: "#1e1e1e", bg: "#e9ecef" },
  gray: { stroke: "#495057", bg: "#e9ecef" },
  red: { stroke: "#e03131", bg: "#ffc9c9" },
  pink: { stroke: "#c2255c", bg: "#fcc2d7" },
  purple: { stroke: "#6741d9", bg: "#d0bfff" },
  blue: { stroke: "#1971c2", bg: "#a5d8ff" },
  cyan: { stroke: "#0c8599", bg: "#99e9f2" },
  teal: { stroke: "#099268", bg: "#96f2d7" },
  green: { stroke: "#2f9e44", bg: "#b2f2bb" },
  yellow: { stroke: "#f08c00", bg: "#ffec99" },
  orange: { stroke: "#e8590c", bg: "#ffd8a8" },
  white: { stroke: "#ffffff", bg: "#ffffff" },
};

// Simple pictures by name, drawn as an emoji (the board's stand-in for the
// editor's shape library).
export const ICONS: Record<string, string> = {
  user: "👤", person: "👤", users: "👥", team: "👥", cloud: "☁️", database: "🛢️", db: "🛢️", queue: "📨",
  message: "✉️", mail: "📧", email: "📧", browser: "🌐", web: "🌐", globe: "🌍", phone: "📱", mobile: "📱",
  laptop: "💻", desktop: "🖥️", server: "🖥️", lock: "🔒", key: "🔑", shield: "🛡️", file: "📄", document: "📄",
  folder: "📁", gear: "⚙️", settings: "⚙️", clock: "⏰", timer: "⏱️", bolt: "⚡", fast: "⚡", fire: "🔥",
  warning: "⚠️", money: "💰", payment: "💳", card: "💳", chart: "📊", metrics: "📈", search: "🔍", bell: "🔔",
  robot: "🤖", ai: "🤖", star: "⭐", check: "✅", cross: "❌", question: "❓", idea: "💡", bug: "🐞",
  puzzle: "🧩", package: "📦", box: "📦", link: "🔗", camera: "📷", image: "🖼️", clipboard: "📋",
  upload: "⬆️", download: "⬇️", home: "🏠", cart: "🛒", eye: "👁️", trash: "🗑️", calendar: "📅",
  pin: "📌", flag: "🚩", rocket: "🚀", tools: "🛠️", api: "🔌", plug: "🔌", cache: "⚡", log: "📜",
};

export function iconFor(icon: string | undefined | null): string {
  if (!icon) return "";
  const k = String(icon).trim();
  return ICONS[k.toLowerCase()] || (/[^\x00-\x7f]/.test(k) && k.length <= 8 ? k : "");
}

export const FONT_SIZES: Record<FontSizeChoice, number> = { small: 16, medium: 20, large: 28, xl: 36 };
export const SIDES = ["below", "above", "left", "right", "inside", "over"] as const;
export const ITEM_TYPES = [
  "text",
  "list",
  "sticky",
  "rectangle",
  "ellipse",
  "diamond",
  "icon",
  "line",
  "arrow",
  "freedraw",
  "image",
] as const;

export function resolveFontSize(v: Look["font_size"], fallback: number): number {
  if (typeof v === "number") return v;
  if (v && v in FONT_SIZES) return FONT_SIZES[v];
  return fallback;
}

export function slug(s: string): string {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "item";
}

// Models often send a literal backslash-n instead of a newline. Normalize, and
// turn "- " / "* " list markers into bullets.
export function cleanText(t: string | undefined | null): string {
  return String(t ?? "")
    .replace(/\\n/g, "\n")
    .split("\n")
    .map((l) => l.trim().replace(/^[-*]\s+/, "• "))
    .filter((l, i, a) => l || (i > 0 && i < a.length - 1))
    .join("\n");
}

export function formatEdgeLabel(label: string | undefined): string | undefined {
  if (!label) return undefined;
  const cleaned = cleanText(label).trim();
  return cleaned ? wrap(cleaned, 14) : undefined;
}

// Wrap on word boundaries so the board never breaks a word in half.
export function wrap(text: string, max: number): string {
  const out: string[] = [];
  for (const para of String(text).split("\n")) {
    const bullet = para.startsWith("• ");
    const words = para.split(/\s+/).filter(Boolean);
    let line = "";
    for (const w of words) {
      if (line && (line + " " + w).length > max) {
        out.push(line);
        line = (bullet ? "  " : "") + w;
      } else line = line ? `${line} ${w}` : w;
    }
    out.push(line);
  }
  return out.join("\n");
}

const CHAR_W = 13.4; // 20px Excalifont, measured
const LINE_H = 25;
const EDGE_FONT_W = 10.8; // 16px Excalifont

// How much a box matters to the picture. Core boxes are drawn bigger and
// bolder and the layout puts them in the middle; detail boxes are smaller.
export const IMPORTANCE: Record<Importance, { scale: number; font: number; stroke: number }> = {
  core: { scale: 1.3, font: 26, stroke: 3 },
  normal: { scale: 1, font: 20, stroke: 2 },
  detail: { scale: 0.85, font: 16, stroke: 1.5 },
};

const SHAPE_KIND: Record<"rectangle" | "ellipse" | "diamond", Kind> = {
  rectangle: "generic",
  ellipse: "database",
  diamond: "decision",
};

const SIZE_IMPORTANCE: Record<FontSizeChoice, Importance> = {
  small: "detail",
  medium: "normal",
  large: "core",
  xl: "core",
};

export function sizeFor(label: string, kind: Kind, importance: Importance = "normal"): Size {
  const imp = IMPORTANCE[importance] || IMPORTANCE.normal;
  const k = imp.font / 20;
  const lines = String(label).split("\n");
  const longest = Math.max(...lines.map((l) => l.length));
  const tw = longest * CHAR_W * k;
  const th = lines.length * LINE_H * k;
  const s = imp.scale;
  const shape = (KINDS[kind] || KINDS.generic).shape;
  // Text must fit the inside of the shape: half the width/height for a
  // diamond, about 70% for an ellipse.
  if (shape === "diamond") return { w: Math.round(Math.max(190 * s, tw * 2 + 40)), h: Math.round(Math.max(110 * s, th * 2 + 40)) };
  if (shape === "ellipse") return { w: Math.round(Math.max(170 * s, tw * 1.45 + 40)), h: Math.round(Math.max(86 * s, th * 1.45 + 34)) };
  return { w: Math.round(Math.max(140 * s, tw + 48 * s)), h: Math.round(Math.max(64 * s, th + 36 * s)) };
}

export function noteSize(text: string): Size {
  const lines = String(text).split("\n");
  const longest = Math.max(...lines.map((l) => l.length));
  return { w: Math.round(Math.max(160, longest * 10.8 + 36)), h: Math.round(lines.length * 21 + 32) };
}

export function edgeLabelSize(label: string | undefined): Size {
  if (!label) return { w: 0, h: 0 };
  const lines = String(label).split("\n");
  return { w: Math.round(Math.max(...lines.map((l) => l.length)) * EDGE_FONT_W + 16), h: lines.length * 20 + 8 };
}

export function textSize(text: string, f: number): Size {
  const lines = String(text).split("\n");
  const longest = Math.max(1, ...lines.map((l) => [...l].length));
  return { w: Math.round(longest * f * 0.68 + 12), h: Math.round(lines.length * f * 1.25 + 8) };
}

export function componentLabel(c: BoardComponent): string {
  return c.icon ? `${c.icon}\n${c.label}` : c.label;
}

export function componentSize(c: BoardComponent): Size {
  return sizeFor(componentLabel(c), c.kind, c.importance);
}

export function itemText(it: BoardItem): string {
  const f = resolveFontSize(it.look?.font_size, it.look?.font_size_px || 20);
  switch (it.type) {
    case "text": return wrap(it.text || "", f >= 28 ? 28 : 40);
    case "list": {
      const lines = (it.items || []).map((x) => wrap(`• ${x}`, 36));
      return [it.title ? wrap(it.title, 36) : null, ...lines].filter((x): x is string => x != null).join("\n");
    }
    case "sticky": return wrap(it.text || "", 26);
    case "icon": return it.text ? `${it.icon || ""}\n${wrap(it.text, 14)}` : (it.icon || "");
    case "rectangle": case "ellipse": case "diamond": {
      const label = wrap(it.text || "", it.type === "rectangle" ? 18 : 14);
      return it.icon ? `${it.icon}\n${label}` : label;
    }
    default: return it.text || "";
  }
}

export function itemSize(it: BoardItem): Size {
  const f = resolveFontSize(it.look?.font_size, 20);
  const t = itemText(it);
  switch (it.type) {
    case "text": case "list": return textSize(t, f);
    case "icon": {
      const s = it.text ? textSize(t, f) : { w: 0, h: 0 };
      return { w: Math.max(56, s.w), h: Math.max(56, s.h + 30) };
    }
    case "sticky": {
      const s = textSize(t, resolveFontSize(it.look?.font_size, 16));
      return { w: Math.max(150, s.w + 24), h: s.h + 24 };
    }
    case "rectangle": case "ellipse": case "diamond": {
      const fsKey = typeof it.look?.font_size === "string" ? it.look.font_size : undefined;
      const imp: Importance = fsKey && fsKey in SIZE_IMPORTANCE ? SIZE_IMPORTANCE[fsKey] : "normal";
      const s = sizeFor(t || " ", SHAPE_KIND[it.type], imp);
      return { w: it.width || s.w, h: it.height || s.h };
    }
    case "line": case "arrow": case "freedraw": {
      const pts = it.points || [[0, 0]];
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      return { w: Math.max(1, Math.max(...xs) - Math.min(...xs)), h: Math.max(1, Math.max(...ys) - Math.min(...ys)) };
    }
    case "image": {
      const aspect = it.aspect || 1;
      const w = it.width || (it.height ? it.height * aspect : 220);
      return { w: Math.round(w), h: Math.round(it.height || w / aspect) };
    }
    case "raw": {
      let x2 = 1;
      let y2 = 1;
      for (const e of it.elements || []) {
        x2 = Math.max(x2, (e.x || 0) + (e.width || 100));
        y2 = Math.max(y2, (e.y || 0) + (e.height || 30));
      }
      return { w: x2, h: y2 };
    }
  }
  return { w: 100, h: 40 };
}
