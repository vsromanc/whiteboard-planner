# Skiss

A planner for Antigravity and Claude Code that works on a shared Excalidraw whiteboard, the way a real colleague would.

Instead of producing a finished system design in seconds, the assistant sits at the whiteboard with you: you talk through the problem together, sketch components and data flows, weigh options, and expand the parts that need more detail. It paces itself the way a person does, so you can follow, push back, and steer.

## Goals

- **Shared whiteboard.** Both you and Claude draw on the same canvas: boxes, arrows, notes, and labels.
- **Conversation first.** You can speak to it (or type). Claude asks questions, thinks out loud, and proposes ideas one at a time.
- **Human pacing.** Claude draws and explains step by step instead of dumping a full solution at once.
- **Explore options.** Compare alternatives side by side, note trade-offs, and keep or discard branches.
- **Expand on demand.** Zoom into any part of the design and work it out in more detail.

![Claude drawing a URL shortener on the board](docs/demo.gif)

## Install (Antigravity)

You need Antigravity and Node.js 18 or newer. Nothing else: the plugin ships prebuilt.

Clone this repository and install the plugin with the Antigravity CLI:

```
git clone https://github.com/vsromanc/whiteboard-planner.git
agy plugin install ./whiteboard-planner/plugins/skiss
```

Or link your local checkout directly into `~/.gemini/config/plugins/skiss` for live development:

```
cd whiteboard-planner
npm run link-antigravity
```

In Antigravity, all Skiss actions run through a single `skiss` MCP tool so you only need to approve permissions once per conversation (or once permanently).

## Install (Claude Code)

You need Claude Code and Node.js 18 or newer. Nothing else: the plugin ships prebuilt.

In Claude Code, run:

```
/plugin marketplace add vsromanc/whiteboard-planner
/plugin install skiss@skiss
```

Then restart Claude Code (or run `/reload-plugins`) so the board's tools load.

The repository is private, so Claude Code clones it with your own git credentials. If the first command fails with an authentication error, clone it yourself and add the local folder instead:

```
git clone https://github.com/vsromanc/whiteboard-planner.git
```
```
/plugin marketplace add ./whiteboard-planner
/plugin install skiss@skiss
```

To update later, run `claude plugin marketplace update skiss` and then `claude plugin update skiss@skiss`, and restart Claude Code.

To try it without installing, start Claude Code with the plugin folder: `claude --plugin-dir ./whiteboard-planner/plugins/skiss`.

## Use it

Start a new conversation in the project you want to plan and type:

```
/skiss
```

A browser tab opens at `https://skiss.dev` with the board and a chat box (falling back automatically to `http://localhost:3737` if offline or unreachable). The assistant says hello and asks what you're designing, so you can just say it out loud (or type it).

You can also give the topic up front, like `/skiss a URL shortener`, and it starts with a first question about it. (In Claude Code, `/skiss:skiss` is the full name if another plugin also has a `/skiss` command.) From there:

- **Talk:** hold **Space** (or the 🎤 button) while you speak, and let go to send. You can also click 🎤 once to start and again to send. Your words show up live in the box, and Esc cancels. The first time, the browser asks for microphone access. Or turn on **hands-free** in Voice settings: just talk, and a short pause sends it.
- **Hear Claude:** Claude talks back in a natural voice and narrates as the pen draws, one short sentence at a time. Start talking (or typing) to cut it off, like in a real conversation.
- **Voice settings** (🔊 at the top): paste an ElevenLabs key (or OpenAI or Deepgram) once, and both your speech-to-text and Claude's voice use it. Keys are saved only on your machine, in `~/.config/skiss/voice.json`, never in the project; `ELEVENLABS_API_KEY`, `OPENAI_API_KEY` and `DEEPGRAM_API_KEY` work too. Without a key it falls back to the browser's free speech recognition and its most natural built-in voice. You can also pick the voice, or turn speech off and keep captions only.
- **Or type** in the chat box and press Enter. The status at the top says when it's your turn. Talking or typing while Claude is talking cuts in.
- **Watch it draw.** Claude adds one or two things per turn. Each box is traced with a pen, labels are written out, arrows are pulled from box to box, and the layout slides around as the diagram grows.
- **Draw too.** Anything you add (boxes, arrows, text) is described to Claude on your next message. If you drag one of Claude's boxes, it stays where you put it.
- **Speed** at the top slows the drawing down or speeds it up.
- **Finish:** press **✓ Done** at the top right (or just say "let's wrap up"). Clicking **Done** opens a modal pre-filled with what the agent should do with the drawing (for example, creating a plan for the topic) so you can review or edit the instruction before sending. The board, transcript, and plan are saved in `skiss/` in your project (`.excalidraw`, `.png`, `-plan.md`), and the session hands back to your conversation.

If the tab doesn't open, Claude prints the URL in the terminal. Set `SKISS_LOCAL=1` to always use `localhost`, `SKISS_URL=https://your-domain` to point at a self-hosted server, or `SKISS_PORT` to choose a local port. You can also pass `mode: "local"` or `mode: "cloud"` (with an optional `url`) to `open` to switch at runtime without restarting.

## Hosted mode (`skiss.dev`) & Self-Hosting

By default, the local MCP plugin connects outbound over WebSocket to `https://skiss.dev`, opens `https://skiss.dev/s/<session>#<token>`, and uses hosted voice on `skiss.dev` without storing API keys on your machine (plans, transcripts, `.excalidraw`, and `.png` files still save locally into `skiss/`). If `skiss.dev` is offline or unreachable, it falls back to `http://localhost:3737` automatically.

### Deploy your own instance

**Hetzner / VPS (Docker + Caddy, automatic HTTPS — recommended):**

See [deploy/hetzner/README.md](deploy/hetzner/README.md) for the full VPS setup (`setup.sh` + `deploy.sh` + Caddy reverse proxy). In short, after pointing DNS for `skiss.dev` to your server and configuring `.env` from `.env.example`:

```
./deploy/hetzner/deploy.sh
```

**Local / generic Docker Compose:**

Copy `.env.example` to `.env`, add any cloud voice keys (`OPENAI_API_KEY`, `DEEPGRAM_API_KEY`, `ELEVENLABS_API_KEY`), and run:

```
docker compose up -d
```

**Fly.io** (using the included `Dockerfile` and `fly.toml`):

```
fly launch --no-deploy
fly secrets set OPENAI_API_KEY=sk-...
fly deploy
fly certs create skiss.dev
```

Then point your DNS `A`/`AAAA` (or `CNAME`) records at the Fly.io app IP/hostname shown by `fly certs show skiss.dev`, and set `SKISS_URL=https://your-domain` if using a custom domain.

## What's in this version

This is step 1 of the [build plan](docs/design.md#8-build-plan) plus the typed half of step 2: Claude draws on the board from a typed chat.

- **12 consolidated MCP primitives** (exposed directly, or via a single `skiss(action, params)` multiplexer in Antigravity / `SKISS_SINGLE_TOOL=1`):
  - Session & persistence: `open`, `say`, `listen`, `read`, `save`, `finish`.
  - Drawing & workspace: `canvas` (`new`, `switch`, `layout`, `clear`), `focus` (pan/zoom & highlight), `draw` (`box`, `text`, `list`, `sticky`, `rectangle`, `ellipse`, `diamond`, `icon`, `line`, `arrow`, `freedraw`, `image`, `group`, `note`, `raw`), `connect`, `edit` (content, style, layer, move, mark), `remove`.
- Automatic layout with dagre. Claude never deals with coordinates: it marks the boxes the design hangs on as core (drawn bigger and kept in the middle) and minor helpers as detail, and the layout routes arrows apart (two-way pairs included), puts notes right beside their box, and keeps the drawing centred in view.
- Draws anything the editor can: text, bullet lists, sticky notes, shapes, icons, lines, freehand strokes, images and frames, placed below, above, beside, inside or over anything on the board. It can circle, strike, cross out or tick things, restyle them (colours, fill, stroke, sloppiness, fonts, arrowheads, opacity, layer), move them, and fall back to raw Excalidraw elements.
- Ask for a tree and it redraws as one: the root on top, one row per level, each parent centred over its children, elbow connectors. Arrows never run through lists, notes or labels, and Claude's view of the board says where each thing actually sits.
- Done wraps up with a reviewable handoff modal: the board shows a short done screen (or closes) and brings you back to Claude with your instruction and saved files.
- Voice: push-to-talk or hands-free, speech-to-text with ElevenLabs Scribe, OpenAI or Deepgram (the board's labels go along as key terms), Claude's voice from ElevenLabs or OpenAI, narrated in step with the drawing and interruptible. The browser's own speech is the free fallback.
- Not yet: background research subagents.

## Development

```
npm install
npm run build        # bundles the server and the page into plugins/skiss/dist
node scripts/smoke.mjs /tmp/out   # drives the tools and a headless browser, saves screenshots
# Full session with real Claude: run scripts/e2e-user.mjs (plays the user in a browser)
# next to: SKISS_NO_OPEN=1 claude -p "/skiss a URL shortener" --plugin-dir plugins/skiss
```

Developing: run `npm run link-plugin` (Claude Code) or `npm run link-antigravity` (Antigravity) once so the host runs the plugin straight from this checkout, then `npm run dev`. Every save rebuilds; the running Skiss server swaps in the new code without losing the board, and the open board tab reloads itself, so there's no need to restart. Only edits to the `/skiss` skill (`plugins/skiss/skills/skiss/SKILL.md`) or to the launcher (`src/server/shim.ts`) need a plugin reload. `node scripts/reload-test.mjs` checks the live reload.

The source is in `src/server` (MCP server, board model and layout, local web server) and `web/src` (the Excalidraw page and the drawing animator). The built files in `plugins/skiss/dist` are committed so the plugin installs without a build step: run `npm run build` and commit them after changing the source.

See [docs/design.md](docs/design.md) for the architecture and the rest of the plan.
