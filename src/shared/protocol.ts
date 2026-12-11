import type { BoardLayout, Rect, ViewportInfo } from "./types.js";

export interface UserBoardSummaryEntry {
  id: string;
  desc: string;
}

export interface MovedItem {
  id: string;
  x: number;
  y: number;
}

export interface TranscriptEntry {
  who: "user" | "claude";
  text: string;
  at: number;
  drawingId?: string;
  drawingTitle?: string;
  isAnnotation?: boolean;
}

export interface SavedFiles {
  excalidraw: string;
  png?: string;
  transcript: string;
  plan?: string;
  state?: string;
  metrics?: string;
}

export interface RecentBoard {
  id: string;
  title: string;
  updatedAt: number;
  hasPlan: boolean;
  hasState: boolean;
}

export interface ClientTiming {
  mode?: string;
  tailMs?: number;
  sttMs?: number;
  totalInputMs?: number;
  audioSeconds?: number;
  audioBytes?: number;
  fallback?: string;
}

export interface MetricBreakdown {
  tailMs?: number;
  sttMs?: number;
  computeMs?: number;
  layoutMs?: number;
  pageAckMs?: number;
  queueWaitMs?: number;
  fontsMs?: number;
  animateMs?: number;
  waitPrevSpeechMs?: number;
  ttsStartMs?: number;
  ttsProvider?: string;
  spokenMs?: number;
  interrupted?: boolean;
  error?: string | null;
  provider?: string;
  textLen?: number;
  ms?: number;
  bytes?: number;
  kind?: string;
  mode?: string;
  totalInputMs?: number;
  audioSeconds?: number;
  audioBytes?: number;
  fallback?: string;
}

export interface MetricStep {
  kind: string;
  name: string;
  ms: number;
  detail?: string;
  at: number;
  offsetMs: number;
  breakdown?: MetricBreakdown;
}

export interface TurnTotals {
  totalMs: number;
  sttMs: number;
  coalesceMs: number;
  llmMs: number;
  ttsWaitMs: number;
  drawMs: number;
  otherToolMs: number;
  toolCount: number;
}

export interface MetricTurn {
  turn: number;
  source: string;
  userText: string;
  startedAt: number;
  endedAt: number | null;
  sttMs: number | null;
  tailMs: number | null;
  listenCoalesceMs: number | null;
  llmFirstToolMs: number | null;
  firstActionMs: number | null;
  steps: MetricStep[];
  totals: TurnTotals;
}

export interface MetricsSnapshot {
  sessionId: string;
  startedAt: number;
  host: string;
  title: string;
  logFile: string | null;
  turns: MetricTurn[];
}

export type ApiMetricEvent =
  | { kind: "tts_api"; provider: string; textLen: number; ms: number; error: string | null }
  | { kind: "stt_api"; provider: string; bytes: number; ms: number };

export type VoiceProvider = "elevenlabs" | "openai" | "deepgram";
export type TtsMode = "elevenlabs" | "openai" | "browser" | "off";
export type SttMode = "elevenlabs" | "openai" | "deepgram" | "browser";

export interface VoiceQuota {
  ttsCharsRemaining: number;
  sttRemaining: number;
}

export interface VoiceStatus {
  keys: Record<VoiceProvider, boolean>;
  fromEnv: Record<VoiceProvider, boolean>;
  tts: TtsMode;
  stt: SttMode;
  voices: { openai: string[] };
  elevenVoice: string;
  hosted?: boolean;
  configFile?: string;
  quota?: VoiceQuota;
}

export interface ElevenVoice {
  id: string;
  name: string;
  desc: string;
}

export interface BoardSnapshot {
  layout: BoardLayout;
  userElements: unknown[];
  transcript: TranscriptEntry[];
  listening: boolean;
  title?: string;
  host?: string;
  hostProduct?: string;
  recentBoards?: RecentBoard[];
  metrics?: MetricsSnapshot;
}

export type ServerToClientMessage =
  | ({ type: "snapshot" } & BoardSnapshot)
  | { type: "step"; seq: number; layout: BoardLayout }
  | { type: "say"; seq: number; entry: TranscriptEntry }
  | { type: "metrics"; metrics: MetricsSnapshot }
  | { type: "reload" }
  | { type: "transcript"; entry: TranscriptEntry }
  | { type: "listening"; on: boolean }
  | { type: "turn_started" }
  | { type: "plan"; plan: string; files: SavedFiles }
  | { type: "cancelled" }
  | { type: "title"; title: string }
  | { type: "focus_drawing"; id: string }
  | { type: "focus_view"; seq: number; bounds?: Rect; zoom?: number; minZoom?: number; maxZoom?: number; all?: boolean }
  | { type: "export"; seq: number };

export interface AckMessage {
  type: "ack";
  seq: number;
  interrupted?: boolean;
  started?: boolean;
  timing?: Record<string, unknown>;
  viewport?: ViewportInfo;
  scene?: unknown;
  png?: string | null;
}

export type ClientToServerMessage =
  | AckMessage
  | { type: "viewport"; width: number; height: number; zoom: number; scrollX?: number; scrollY?: number }
  | { type: "user_message"; text: string; source?: "voice" | "typed"; timing?: ClientTiming | null }
  | { type: "interrupt" }
  | { type: "finish"; instruction?: string }
  | { type: "cancel" }
  | { type: "resume_board"; id: string }
  | { type: "focus_drawing"; id: string }
  | { type: "create_drawing"; title: string }
  | { type: "metric"; kind: "speech_done"; textLen: number; ms: number; interrupted: boolean }
  | { type: "user_board"; elements: unknown[]; summary: UserBoardSummaryEntry[]; moved: MovedItem[] }
  | {
      type: "user_annotation";
      prompt?: string;
      summary: string[];
      targets?: string[];
      drawingIds?: string[];
      png?: string | null;
    };

export type RelayHostToCloudMessage =
  | { type: "relay:broadcast"; payload: ServerToClientMessage }
  | { type: "relay:to_client"; clientId: string; payload: ServerToClientMessage }
  | { type: "relay:api_metric"; ev: ApiMetricEvent };

export type RelayCloudToHostMessage =
  | { type: "relay:ready"; sessionId: string }
  | { type: "relay:client_joined"; clientId: string; count: number }
  | { type: "relay:client_left"; clientId: string; count: number }
  | { type: "relay:from_client"; clientId: string; payload: ClientToServerMessage }
  | { type: "relay:api_metric"; ev: ApiMetricEvent };

export interface HttpError extends Error {
  status?: number;
}
