import type { VoiceProvider } from "../shared/types.js";

export const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

export const IMAGE_EXT_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

export const DRAW_TOOLS = new Set(["canvas", "focus", "draw", "connect", "edit", "remove"]);

export const HOST_APP_MAP: Record<string, string> = {
  Apple_Terminal: "Terminal",
  "iTerm.app": "iTerm",
  vscode: "Visual Studio Code",
  WezTerm: "WezTerm",
  ghostty: "Ghostty",
};

export const DEFAULT_VIEWPORT = { width: 1100, height: 720, zoom: null, known: false } as const;
export const GROUP_PAD = { top: 52, right: 32, bottom: 32, left: 32 } as const;
export const DRAWING_GAP = 140;
export const DRAWING_PAD = { x: 32, top: 36, bottom: 32 } as const;
export const EMPTY_FRAME_SIZE = { w: 460, h: 300 } as const;
export const MIN_FRAME_SIZE = { w: 360, h: 240 } as const;
export const DAGRE_GRAPH_DEFAULTS = { nodesep: 68, edgesep: 32, ranksep: 72, marginx: 24, marginy: 24 } as const;

export const VOICE_ENV_KEYS: Record<VoiceProvider, string> = {
  elevenlabs: "ELEVENLABS_API_KEY",
  openai: "OPENAI_API_KEY",
  deepgram: "DEEPGRAM_API_KEY",
};

// Speech-to-text knows these words better when we tell it to expect them.
export const TECH_TERMS = [
  "URL", "API", "REST", "gRPC", "HTTP", "HTTPS", "WebSocket", "JSON", "CDN", "DNS", "S3", "SQL", "NoSQL",
  "Postgres", "MySQL", "Redis", "Kafka", "RabbitMQ", "SQS", "DynamoDB", "Cassandra", "MongoDB", "Elasticsearch",
  "Kubernetes", "Docker", "Lambda", "load balancer", "cache", "queue", "shard", "replica", "microservice",
  "OAuth", "JWT", "SDK", "CLI", "UI", "latency", "throughput", "QPS", "idempotent", "webhook", "cron",
];

export const OPENAI_VOICES = [
  "ash", "coral", "ballad", "sage", "verse", "alloy", "echo", "shimmer", "nova", "onyx", "fable",
];

// "George", a warm, natural male voice from the default library.
export const DEFAULT_ELEVEN_VOICE = "JBFqnCBsd6RMkjVDRZzb";

export const CUT_IN_MSG = " The user has started talking over you, so stop here and call listen() now to hear them.";
export const CANCELLED_MSG =
  "The user cancelled the Skiss session and returned to the chat without saving a plan. " +
  "Do not call say(), finish(), or listen(). Stop using Skiss tools and respond briefly in the chat to continue normally.";
export const CLOSED_MSG =
  "The user closed the Skiss tab, so the session has ended without saving a plan. " +
  "Do not call say(), finish(), listen(), or open() again unless the user asks. " +
  "Stop using Skiss tools and reply briefly in the chat to continue normally.";

export const CLOUD_DEFAULTS = {
  maxSessionsPerIp: 10,
  maxTtsCharsPerSession: 40000,
  maxSttReqPerSession: 200,
  maxTtsCharsPerIpDay: 120000,
  maxSttReqPerIpDay: 500,
  maxDailyTtsChars: 2000000,
  maxDailySttReq: 5000,
  elevenVoicesCacheTtlMs: 10 * 60 * 1000,
  maxWsPayloadBytes: 16 * 1024 * 1024,
  maxSmallBodyBytes: 64 * 1024,
  maxAudioBodyBytes: 10 * 1024 * 1024,
  wsPingIntervalMs: 25_000,
  reapIntervalMs: 30_000,
  hostGraceMs: 120_000,
  sessionMaxIdleMs: 6 * 60 * 60 * 1000,
} as const;
