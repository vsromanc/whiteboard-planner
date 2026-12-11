import type { FontSizeChoice } from "./types.js";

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

export const FONT_SIZES: Record<FontSizeChoice, number> = {
  small: 16,
  medium: 20,
  large: 28,
  xl: 36,
};

export const ARROWHEAD_TYPES = [
  "none",
  "arrow",
  "bar",
  "dot",
  "circle",
  "circle_outline",
  "triangle",
  "triangle_outline",
  "diamond",
  "diamond_outline",
  "crowfoot_one",
  "crowfoot_many",
  "crowfoot_one_or_many",
] as const;

export const MIN_READABLE_ZOOM = 0.78;
export const WB_ELEMENT_PREFIX = "wb:";
export const DRAWING_LINK_RE = /^#drawing:([a-z0-9-]+)$/i;
