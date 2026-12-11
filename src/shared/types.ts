import type { ARROWHEAD_TYPES } from "./constants.js";

export * from "./protocol.js";

export type Point = [number, number];

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Size {
  w: number;
  h: number;
}

export interface ViewportInfo {
  width: number;
  height: number;
  zoom: number;
  scrollX?: number;
  scrollY?: number;
}

export type Direction = "LR" | "TB" | "RL" | "BT";
export type Side = "below" | "above" | "left" | "right" | "inside" | "over";
export type Align = "start" | "center" | "end";
export type Importance = "core" | "normal" | "detail";
export type Kind =
  | "service"
  | "database"
  | "queue"
  | "cache"
  | "client"
  | "storage"
  | "external"
  | "generic"
  | "decision";

export type ItemType =
  | "text"
  | "list"
  | "sticky"
  | "rectangle"
  | "ellipse"
  | "diamond"
  | "icon"
  | "line"
  | "arrow"
  | "freedraw"
  | "image";

export type MarkKind = "circle" | "strike" | "cross" | "underline" | "check" | "star" | "question";
export type LayerOrder = "front" | "back";
export type EdgeStyle = "solid" | "dashed";
export type FontChoice = "hand" | "normal" | "heading" | "code";
export type FontSizeChoice = "small" | "medium" | "large" | "xl";

export type ArrowheadType = (typeof ARROWHEAD_TYPES)[number];

export interface Look {
  color?: string | null;
  stroke_color?: string | null;
  background_color?: string | null;
  fill?: "hachure" | "cross-hatch" | "solid" | "zigzag" | null;
  stroke_width?: "thin" | "bold" | "extra" | number | null;
  stroke_style?: "solid" | "dashed" | "dotted" | null;
  sloppiness?: "architect" | "artist" | "cartoonist" | null;
  edges?: "sharp" | "round" | null;
  opacity?: number | null;
  font?: FontChoice | null;
  font_size?: FontSizeChoice | number | null;
  font_size_px?: number | null;
  text_align?: "left" | "center" | "right" | null;
  text_color?: string | null;
  start_arrowhead?: ArrowheadType | null;
  end_arrowhead?: ArrowheadType | null;
  link?: string | null;
  locked?: boolean | null;
  layer?: LayerOrder | null;
}

export interface PlaceInput {
  relative_to: string;
  side?: Side;
  align?: Align;
  gap?: number;
}

export interface NormalizedPlace {
  anchor: string;
  side: Side;
  gap?: number;
  align?: Align;
}

export interface KindStyle {
  shape: "rectangle" | "ellipse" | "diamond";
  bg: string;
  stroke: string;
  dashed?: boolean;
}

export interface LayoutComponent {
  id: string;
  label: string;
  kind: Kind;
  importance: Importance;
  near?: string;
  icon: string;
  look: Look;
  place?: NormalizedPlace;
  drawing?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  core: boolean;
  fontSize: number;
  strokeWidth: number;
  style: KindStyle;
  highlight: boolean;
}

export interface LayoutEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  style: EdgeStyle;
  look: Look;
  points?: Point[];
  elbow?: boolean;
  labelBox?: Rect | null;
}

export interface LayoutGroup {
  id: string;
  label: string;
  members: string[];
  look: Look;
  drawing?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  highlight: boolean;
}

export interface LayoutNote {
  id: string;
  target: string;
  text: string;
  place?: NormalizedPlace;
  look?: Look;
  drawing?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutItem {
  id: string;
  type: ItemType | "raw";
  text?: string;
  title?: string;
  items?: string[];
  icon?: string;
  points?: Point[];
  width?: number;
  height?: number;
  place?: NormalizedPlace;
  near?: string;
  look?: Look;
  drawing?: string;
  fileId?: string;
  aspect?: number;
  elements?: Record<string, unknown>[];
  anchor?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  content: string;
  highlight: boolean;
}

export interface LayoutMark {
  id: string;
  target: string;
  mark: MarkKind;
  color?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutFile {
  id: string;
  mimeType: string;
  dataURL: string;
  aspect?: number;
}

export interface LayoutDrawing {
  id: string;
  title: string;
  direction: Direction;
  root: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  elementCount: number;
  active: boolean;
  explicit: boolean;
  linkedTo?: string[];
}

export interface BoardLayout {
  rev: number;
  direction: Direction;
  root: string | null;
  activeDrawing: string;
  drawings: LayoutDrawing[];
  components: LayoutComponent[];
  edges: LayoutEdge[];
  groups: LayoutGroup[];
  notes: LayoutNote[];
  items: LayoutItem[];
  marks: LayoutMark[];
  order: Record<string, LayerOrder>;
  files: LayoutFile[];
}
