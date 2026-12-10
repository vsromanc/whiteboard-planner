import type {
  Align,
  BoardLayout,
  Direction,
  EdgeStyle,
  Importance,
  ItemType,
  Kind,
  LayerOrder,
  LayoutFile,
  Look,
  MarkKind,
  NormalizedPlace,
  PlaceInput,
  Point,
  Side,
  UserBoardSummaryEntry,
  ViewportInfo,
} from "../../shared/types.js";

export interface BoardDrawing {
  id: string;
  title: string;
  direction: Direction;
  root: string | null;
  explicit: boolean;
  createdAt: number;
  lastAdded?: string | null;
}

export interface BoardComponent {
  id: string;
  label: string;
  kind: Kind;
  importance: Importance;
  near?: string;
  icon: string;
  look: Look;
  place?: NormalizedPlace;
  drawing?: string;
}

export interface BoardEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  style: EdgeStyle;
  look: Look;
}

export interface BoardGroup {
  id: string;
  label: string;
  members: string[];
  look: Look;
}

export interface BoardNote {
  id: string;
  target: string;
  text: string;
  place?: NormalizedPlace;
  look?: Look;
}

export interface BoardItem {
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
  elements?: Array<Record<string, unknown> & { type: string; x?: number; y?: number; width?: number; height?: number }>;
  anchor?: string;
}

export interface BoardMark {
  id: string;
  target: string;
  mark: MarkKind;
  color?: string;
}

export interface InlineConnectionInput {
  from?: string;
  to?: string;
  label?: string;
  style?: EdgeStyle;
  look?: Look;
}

export interface AddComponentInput {
  id?: string;
  label: string;
  kind?: Kind;
  near?: string;
  importance?: Importance;
  icon?: string;
  look?: Look;
  place?: PlaceInput;
  drawing?: string;
  connections?: InlineConnectionInput[];
}

export interface DrawItemInput {
  id?: string;
  type?: ItemType;
  text?: string;
  title?: string;
  items?: string[];
  icon?: string;
  points?: number[][];
  width?: number;
  height?: number;
  src?: string;
  place?: PlaceInput;
  look?: Look;
  drawing?: string;
}

export interface DrawRawInput {
  id?: string;
  elements: Array<Record<string, unknown>>;
  relative_to?: string;
  drawing?: string;
}

export interface NewDrawingInput {
  id?: string;
  title: string;
  direction?: Direction;
  link_from?: string;
}

export interface SwitchDrawingInput {
  id: string;
  title?: string;
}

export interface ConnectInput {
  from: string;
  to: string;
  label?: string;
  style?: EdgeStyle;
  look?: Look;
}

export interface GroupInput {
  id?: string;
  label: string;
  members: string[];
  look?: Look;
}

export interface AnnotateInput {
  target: string;
  text: string;
  side?: "below" | "above" | "left" | "right";
}

export interface MarkInput {
  target: string;
  mark: MarkKind | "clear";
  color?: string;
}

export interface MoveInput {
  id: string;
  relative_to: string;
  side?: Side;
  gap?: number;
  align?: Align;
}

export interface UpdateInput {
  id: string;
  label?: string;
  kind?: Kind;
  text?: string;
  importance?: Importance;
  icon?: string;
  items?: string[];
  title?: string;
}

export interface SetLayoutInput {
  direction?: Direction;
  root?: string;
  reset_positions?: boolean;
  drawing?: string;
}

export interface SerializedBoardState {
  version: 1;
  title?: string;
  direction: Direction;
  root: string | null;
  activeDrawing?: string;
  drawings?: BoardDrawing[];
  components: BoardComponent[];
  edges: BoardEdge[];
  groups: BoardGroup[];
  notes: BoardNote[];
  items: BoardItem[];
  marks: BoardMark[];
  order: Array<[string, LayerOrder]>;
  pinned: Array<[string, { x: number; y: number }]>;
  files: Array<LayoutFile & { aspect?: number }>;
  userElements: unknown[];
  userSummary: UserBoardSummaryEntry[];
}

export interface BlockLayout {
  w: number;
  h: number;
  ox: number;
  oy: number;
  parts: Map<string, { rx: number; ry: number }>;
}

export interface BoardStateView {
  drawings: Map<string, BoardDrawing>;
  activeDrawing: string;
  drawingOrigins: Map<string, { x: number; y: number }>;
  components: Map<string, BoardComponent>;
  edges: Map<string, BoardEdge>;
  groups: Map<string, BoardGroup>;
  notes: Map<string, BoardNote>;
  items: Map<string, BoardItem>;
  marks: Map<string, BoardMark>;
  order: Map<string, LayerOrder>;
  pinned: Map<string, { x: number; y: number }>;
  highlights: Set<string>;
  direction: Direction;
  root: string | null;
  lastLayout: BoardLayout | null;
  userSummary: UserBoardSummaryEntry[];
  files: Map<string, LayoutFile & { aspect?: number }>;
  rev: number;
  sides: Map<string, "flip" | "keep">;
  viewport: ViewportInfo | null;
  ensureMigrated: (defaultTitle?: string) => void;
  drawingOf: (id: string) => string | null;
  resolveDrawing: (rawId: string | null | undefined) => BoardDrawing | null;
  layout: () => BoardLayout;
}
