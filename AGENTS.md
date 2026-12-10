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
   - All 24 MCP tool names, schemas, and response semantics in both multi-tool mode (`WHITEBOARD_SINGLE_TOOL=0`) and single-tool multiplexer mode (`WHITEBOARD_SINGLE_TOOL=1`).
   - WebSocket and cloud-relay message formats in `src/shared/types.ts`.
   - Saved artifact formats in `whiteboard/`: `.excalidraw`, `-state.json` (`version: 1`), `-plan.md`, `-transcript.md`, and `-metrics.json`.
   - Hot-reload compatibility between `src/server/shim.ts` and `src/server/index.ts` via `ServerState` (`S`).
   - Public `Board` fields and methods (`components`, `items`, `edges`, `groups`, `notes`, `marks`, `direction`, `root`, `files`, `layout()`, `exportState()`, `importState()`, `summary()`), plus exports from `plugins/whiteboard/dist/core.mjs` (`Board`, `Hub`, `install`).
   - Browser UI contracts: CSS class names, ARIA labels, `data-voice`, `window.__wbApi`, and keyboard shortcuts (`Space`, `Esc`, `Cmd/Ctrl+Enter`, `Alt+A`, `Alt+0`, `Alt+1..9`).

4. **Shallow, single-purpose functions and cohesive files.**
   Keep nesting ≤ 3 levels using guard clauses and early returns. Each function should have one clear job. Split files along real domain and data seams when they grow past ~400–600 lines—never create pointless one-line wrapper modules just to lower line counts.

5. **No gratuitous abstractions.**
   Plain functions, plain interfaces, and direct data flow beat factories, deep inheritance hierarchies, and speculative event buses. Solve today's problem simply and visibly.

6. **Explicit ownership & single source of truth.**
   Every state domain has one owner:
   - `Board` owns the semantic graph and layout computation.
   - `Hub` owns HTTP/WebSocket/relay transport and `seq`/`ack` pacing.
   - `Animator` owns Excalidraw scene diffing and pen-trace animations.
   Sync derived fields from one helper instead of updating copies in multiple places.

7. **Fail loudly on bugs; handle I/O explicitly.**
   Validate external input at boundaries (Zod schemas, HTTP/WS ingress, saved JSON loads). Never silently swallow errors in core logic. Empty `catch` blocks are strictly reserved for best-effort cleanup (closing sockets, optional OS helpers, `window.close()`).

8. **Pragmatic verification ("Show me the code").**
   A change is not done until `npm run build` (which runs `tsc --noEmit` for both server and web plus all bundles) and the relevant integration tests pass with zero relaxed assertions.

---

## 2. Project-Specific Invariants

- **Zod singleton rule (`src/server/zod.ts`):**
  `src/server/shim.ts` assigns `globalThis.__wbZod = z` before dynamically importing `core.mjs`. Every server module bundled into `core.mjs` (`src/server/tools.ts`, etc.) **MUST** import runtime `{ z }` from `./zod.js` (and `import type { z as zodTypes } from "zod"` for types only). Importing runtime `z` directly from `"zod"` breaks MCP SDK schema validation.

- **Element ownership (`wb:` prefix):**
  Assistant-generated Excalidraw elements always carry `wb:`-prefixed IDs (`isClaude()` in `web/src/scene.ts`). User sketches and temporary annotations never use `wb:`. Preserve this separation across rendering, animation, `onBoardChange`, and `export`.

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
  types.ts              # Wire protocol, layout DTOs, voice & metrics types

src/server/
  shim.ts               # Persistent stdio MCP launcher & hot-reload watcher
  index.ts              # core.mjs entry: exports install(), Board, Hub
  zod.ts                # Shared Zod instance injected by shim.ts
  host.ts               # Host detection (Claude Code / Antigravity), browser launch/focus
  images.ts             # Image loading, MIME sniffing, dimension parsing
  persistence.ts        # Board discovery, legacy rewrite, saveBoardFiles, restoreSavedBoard
  session.ts            # ServerState initialization & WebSocket/relay message handlers
  tools.ts              # 24 MCP tool registrations + single-tool multiplexer
  hub.ts                # Local HTTP/WS server & cloud relay client with req/ack
  voice.ts              # Server-side ElevenLabs / OpenAI / Deepgram proxy
  metrics.ts            # Per-turn latency metrics & JSONL logger
  board.ts              # Board state class, ID resolution, mutations, import/export
  board/
    types.ts            # Board entity, input, serialization, and layout context types
    catalog.ts          # Kinds, colors, icons, text wrapping, size estimation
    geometry.ts         # 2D rect bounds, padding, intersection, relative placement
    layout-tree.ts      # Hierarchical tree layout & elbow edge routing
    layout-fold.ts      # Viewport-aware serpentine horizontal folding
    layout.ts           # Dagre flow layout, hub flips, note placement, viewport report
    summary.ts          # Plain-language board summary for read_board / listen

src/cloud/
  server.ts             # Hosted relay server (/ws/host, /ws/client, rate-limited voice)
  landing.html          # Hosted landing page

web/src/
  App.tsx               # Top-level whiteboard coordinator, WS lifecycle, shortcuts
  canvasUtils.ts        # PNG export, bounds helpers, font loading, UI constants
  scene.ts              # BoardLayout -> Excalidraw skeletons & element reconciliation
  animator.ts           # Pen-trace, slide, arrow-pull animations & camera focus
  voice.ts              # TTS prefetch/playback (Speaker) & mic capture/VAD (Mic)
  annotate.ts           # Spatial annotation summary & cropped export selection
  describe.ts           # Plain-language summary of user-drawn shapes
  finish.ts             # Topic inference & finish-handoff prompt presets
  session.ts            # Hosted URL session/token parser
  hooks/
    useVoiceInput.ts    # Voice settings, API keys, STT capture, hands-free VAD
    useAnnotateMode.ts  # Annotate mode state, markup export, submission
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
