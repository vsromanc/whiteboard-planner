# AGENTS.md — Engineering Rules & Architecture Guide

This repository (`whiteboard-planner` / **Skiss**) implements an MCP-powered shared Excalidraw whiteboard where an AI assistant talks and draws step-by-step in the user's browser. Every change here should follow Linus Torvalds's core engineering values: **good taste, clear data structures, shallow code, zero breakage for users, and proof through running code.**

---

## 1. Core Engineering Principles

1. **Data structures first.**
   Design around clean, explicit data models (`Board`, `BoardLayout`, `ServerState`, and the wire protocol in `src/shared/types.ts`). Bad programmers worry about the code; good programmers worry about data structures and their relationships. If a function feels contorted, fix the data representation instead of piling on boolean flags.

2. **Good taste — eliminate special cases.**
   Do not patch around edge cases with extra `if` branches or duplicated code blocks. Unify variants behind shared helpers and clean invariants (e.g., `boundsOf()`, `resolveTargetDrawing()`, `exportScenePng()`). When two code paths do nearly the same thing, parameterize the difference once.

3. **Never break userspace.**
   External contracts are an ABI. Never break:
   - All 12 MCP tool names, schemas, and response semantics (`open`, `say`, `listen`, `read`, `save`, `finish`, `canvas`, `focus`, `draw`, `connect`, `edit`, `remove`) in both multi-tool mode (`SKISS_SINGLE_TOOL=0`) and single-tool `skiss` multiplexer mode (`SKISS_SINGLE_TOOL=1`).
   - WebSocket and cloud-relay message formats in `src/shared/types.ts` / `src/shared/protocol.ts`.
   - Saved artifact formats in `skiss/` (with legacy `whiteboard/` discovery compatibility): `.excalidraw`, `-state.json` (`version: 1`), `-plan.md`, `-transcript.md`, and `-metrics.json`.
   - Hot-reload compatibility between `src/server/shim.ts` and `src/server/index.ts` via `ServerState` (`S`).
   - Public `Board` fields and methods (`components`, `items`, `edges`, `groups`, `notes`, `marks`, `direction`, `root`, `files`, `layout()`, `exportState()`, `importState()`, `summary()`), plus exports from `plugins/skiss/dist/core.mjs` (`Board`, `Hub`, `install`).
   - Browser UI contracts: CSS class names, ARIA labels, `data-voice`, `window.__wbApi`, and keyboard shortcuts (`Space`, `Esc`, `Cmd/Ctrl+Enter`, `Alt+A`, `Alt+0`, `Alt+1..9`).

4. **Shallow functions & strict file-size budget (≤ 450 lines).**
   Keep nesting ≤ 3 levels using guard clauses and early returns. Each function should have one clear job. Every `.ts` / `.tsx` source file under `src/` and `web/src/` must stay **≤ 450 lines**. Split along real domain, transport, or UI seams before a file crosses ~450 lines—never create pointless 10-line wrapper modules just to lower line counts.

5. **Centralized constants — single source of truth.**
   Never bury shared palettes, magic limits, MIME maps, tool sets, or UI presets inline in logic files or duplicate them across modules. Put constants in the layer's `constants.ts` module:
   - `src/shared/constants.ts`: cross-boundary constants shared by server, cloud, and web (`COLORS`, `FONT_SIZES`, `ARROWHEAD_TYPES`, `MIN_READABLE_ZOOM`, `WB_ELEMENT_PREFIX`, `DRAWING_LINK_RE`).
   - `src/server/constants.ts`: server and cloud constants (`MIME_TYPES`, `IMAGE_EXT_MIME`, `DRAW_TOOLS`, `HOST_APP_MAP`, `DEFAULT_VIEWPORT`, `GROUP_PAD`, `DRAWING_GAP`, `DRAWING_PAD`, `EMPTY_FRAME_SIZE`, `MIN_FRAME_SIZE`, `DAGRE_GRAPH_DEFAULTS`, `VOICE_ENV_KEYS`, `TECH_TERMS`, `OPENAI_VOICES`, `DEFAULT_ELEVEN_VOICE`, `CUT_IN_MSG`, `CANCELLED_MSG`, `CLOSED_MSG`, `CLOUD_DEFAULTS`).
   - `web/src/constants.ts`: browser UI constants (`CLOUD_PROVIDERS`, `PROVIDER_NAMES`, `TEMPLATES`, `ANNOTATE_COLORS`, `DEFAULT_ANNOTATE_COLOR`, `TARGET_WB_KINDS`, `FINISH_PRESETS`, `GENERIC_TITLES`, `HIGHLIGHT_COLOR`, `EXCALIDRAW_FONTS`, `STROKE_WIDTHS`, `SLOPPINESS`, `SHAPE_NAMES`, `GOOD_VOICE_PATTERNS`, `SPEECH_CHARS_PER_SEC`, `MIC_SAMPLE_RATE`, `MIC_PREROLL_SEC`, `ANIMATOR_SHAPES`).

6. **No gratuitous abstractions.**
   Plain functions, plain interfaces, and direct data flow beat factories, deep inheritance hierarchies, and speculative event buses. Solve today's problem simply and visibly.

7. **Explicit ownership & single source of truth.**
   Every state domain has one owner:
   - `Board` owns the semantic graph and layout computation.
   - `Hub` owns HTTP/WebSocket/relay transport and `seq`/`ack` pacing.
   - `Animator` owns Excalidraw scene diffing and pen-trace animations.
   Sync derived fields from one helper instead of updating copies in multiple places.

8. **Fail loudly on bugs; handle I/O explicitly.**
   Validate external input at boundaries (Zod schemas, HTTP/WS ingress, saved JSON loads). Never silently swallow errors in core logic. Empty `catch` blocks are strictly reserved for best-effort cleanup (closing sockets, optional OS helpers, `window.close()`).

9. **Pragmatic verification ("Show me the code").**
   A change is not done until `npm run build` (which runs `tsc --noEmit` for both server and web plus all bundles) and the relevant integration tests pass with zero relaxed assertions.

---

## 2. Project-Specific Invariants

- **Zod singleton rule (`src/server/zod.ts`):**
  `src/server/shim.ts` assigns `globalThis.__wbZod = z` before dynamically importing `core.mjs`. Every server module bundled into `core.mjs` (`src/server/tools.ts`, `src/server/tool-schemas.ts`, `src/server/tools-session.ts`, `src/server/tools-drawing.ts`) **MUST** import runtime `{ z }` from `./zod.js` (and `import type { z as zodTypes } from "zod"` for types only). Importing runtime `z` directly from `"zod"` breaks MCP SDK schema validation.

- **Element ownership (`wb:` prefix):**
  Assistant-generated Excalidraw elements always carry `wb:`-prefixed IDs (`WB_ELEMENT_PREFIX` / `isClaude()` in `web/src/scene.ts`). User sketches and temporary annotations never use `wb:`. Preserve this separation across rendering, animation, `onBoardChange`, and `export`.

- **Human-paced turn loop & cut-ins:**
  `say` and drawing steps use `hub.request()` and block until the browser sends `{ type: "ack", seq }`. User speech, typing, annotation submission, Finish, or Cancel triggers `cutIn` / `hub.interruptPending()` so the model stops drawing and calls `listen()`.

- **Hot-reload boundary:**
  `src/server/shim.ts` holds the stdio MCP connection and persistent `S: ServerState`. Rebuilding `core.mjs` swaps tool handlers in place without dropping the board or browser connection; rebuilding `web/` triggers a browser reload via `{ type: "reload" }`.

- **ESM `.js` relative imports:**
  All relative TypeScript imports in `src/` and `web/src/` use explicit `.js` extensions (e.g. `./board/geometry.js`, `../canvasUtils.js`).

---

## 3. Architecture Map

```text
src/shared/
  constants.ts          # Shared palettes, font sizes, arrowheads, zoom/ID constants
  types.ts              # Board/layout DTOs + re-export of protocol.ts
  protocol.ts           # WS/relay messages, voice status, metrics & persistence types

src/server/
  constants.ts          # MIME maps, layout spacing, voice terms, session/cloud defaults
  shim.ts               # Persistent stdio MCP launcher & hot-reload watcher
  index.ts              # core.mjs entry: exports install(), Board, Hub
  zod.ts                # Shared Zod instance injected by shim.ts
  host.ts               # Host detection (Claude Code / Antigravity), browser launch/focus
  images.ts             # Image loading, MIME sniffing, dimension parsing
  persistence.ts        # Board discovery, legacy rewrite, saveBoardFiles, restoreSavedBoard
  session.ts            # ServerState initialization & WebSocket/relay message handlers
  tool-schemas.ts       # Shared Zod schemas, toolDetail, single-tool multiplexer spec
  tools-session.ts      # Session & persistence MCP tools (open, say, listen, read, save, finish)
  tools-drawing.ts      # Drawing & viewport MCP tools (canvas, focus, draw, connect, edit, remove)
  tools.ts              # Tool registration, drawStep wrapper, single/multi-tool wiring
  hub.ts                # Local HTTP/WS server & req/ack sequencing
  hub-relay.ts          # Outbound cloud relay WS client & reconnect loop
  voice.ts              # Server-side ElevenLabs / OpenAI / Deepgram proxy
  metrics.ts            # Per-turn latency metrics & JSONL logger
  board.ts              # Board state class, ID resolution, public delegators
  board/
    types.ts            # Board entity, input, serialization, and layout context types
    catalog.ts          # Kinds, icons, text wrapping, size estimation
    geometry.ts         # 2D rect bounds, padding, intersection, relative placement
    mutations.ts        # Component/item/raw/update/remove mutations on Board state
    serialization.ts    # Semantic board state export/import (version 1)
    layout-tree.ts      # Hierarchical tree layout & elbow edge routing
    layout-fold.ts      # Viewport-aware serpentine horizontal folding
    layout-notes.ts     # Collision-avoiding note placement around boxes & edges
    layout-drawing.ts   # Single-drawing Dagre/tree/fold pass & frame assembly
    layout.ts           # Multi-drawing world layout, hub flips, viewport report
    summary.ts          # Plain-language board summary for read_board / listen

src/cloud/
  quota.ts              # Room model, daily/IP/session voice quota tracking
  ws.ts                 # /ws/host & /ws/client upgrade handling, keepalive & reaping
  server.ts             # Hosted HTTP server (/api/*, /health, /, /s/<id>, static assets)
  landing.html          # Hosted landing page

web/src/
  constants.ts          # UI palettes, presets, style maps, voice/animator constants
  App.tsx               # Top-level whiteboard coordinator & component composition
  canvasUtils.ts        # PNG export, bounds helpers, font loading, formatting helpers
  scene.ts              # BoardLayout -> Excalidraw skeletons & element reconciliation
  animator-paths.ts     # Pen-trace paths, polyline interpolation, geometry keys
  animator.ts           # Pen-trace, slide, arrow-pull animations & camera focus
  voice.ts              # TTS prefetch/playback (Speaker) & mic capture/VAD (Mic)
  annotate.ts           # Spatial annotation summary & cropped export selection
  describe.ts           # Plain-language summary of user-drawn shapes
  finish.ts             # Topic inference & finish-handoff prompt presets
  session.ts            # Hosted URL session/token parser
  hooks/
    useVoiceInput.ts    # Voice settings, API keys, STT capture, hands-free VAD
    useAnnotateMode.ts  # Annotate mode state, markup export, submission
    useBoardNavigation.ts # Drawing switcher, viewport reporting, scroll/resize sync
    useBoardSocket.ts   # WS lifecycle, message queue, snapshot/step/say/export handlers
    useKeyboardShortcuts.ts # Global Space push-to-talk, Esc, Alt+A/0/1..9 shortcuts
  components/
    HeaderBar.tsx       # Top bar, status indicator, annotate/settings/cancel/done
    SettingsModal.tsx   # Voice, animation speed, API keys, and timing breakdown
    FinishModal.tsx     # Finish handoff modal + done/cancelled overlays
    DrawingsRail.tsx    # Side-by-side drawings sidebar & navigation
    AnnotateBar.tsx     # Floating markup toolbar & clear-markup pill
    StartStrip.tsx      # Quick-start templates & recent board resume menu
    ChatPanel.tsx       # Transcript messages with drawing jump links & composer
```

---

## 4. Build & Verification Commands

```bash
npm run typecheck                     # Server + web TypeScript checks
npm run build                         # Full typecheck + server, cloud, and web bundles
node scripts/layout-stability-test.mjs
node scripts/drawings-test.mjs
node scripts/viewport-layout-test.mjs
node scripts/annotate-test.mjs
node scripts/finish-test.mjs
npm run test:relay
```
