# Skiss

**Think through system designs with your AI on a live, shared Excalidraw whiteboard.**

Instead of dumping a wall of architecture text in seconds, your assistant sits at the whiteboard with you—asking questions, drawing step by step with a live pen, and adapting as you talk, sketch, or push back.

Works with **Antigravity** & **Claude Code** · Runs locally on `http://localhost:3737` by default · Optional hosted mode (`https://skiss.dev` or self-hosted) · Saves plans & diagrams locally in `skiss/`

![Skiss drawing a URL shortener on the shared whiteboard](docs/demo.gif)

---

## Install

Requires **Node.js 18+** and **Antigravity** or **Claude Code**. The plugin ships prebuilt—no build step needed.

### Option 1: Just ask your agent (easiest)

Paste this into **Antigravity** or **Claude Code**:

```text
Install the Skiss plugin from https://github.com/vsromanc/whiteboard-planner by following its README.
```

Reload or restart if prompted, then type `/skiss`.

### Option 2: Install manually

#### Antigravity

```bash
git clone https://github.com/vsromanc/whiteboard-planner.git
agy plugin install ./whiteboard-planner/plugins/skiss
```

Or link a local checkout directly into `~/.gemini/config/plugins/skiss` (handy for live development):

```bash
cd whiteboard-planner
npm run link-antigravity
```

> All Skiss actions in Antigravity run through a single `skiss` MCP tool, so you only need to approve permissions once.

#### Claude Code

```text
/plugin marketplace add vsromanc/whiteboard-planner
/plugin install skiss@skiss
```

Then restart Claude Code (or run `/reload-plugins`) to load the board tools.

<details>
<summary>Claude Code options: local install, updating, and trying without installing</summary>

- **Install from a local clone** (if you prefer cloning first):
  ```bash
  git clone https://github.com/vsromanc/whiteboard-planner.git
  ```
  ```text
  /plugin marketplace add ./whiteboard-planner
  /plugin install skiss@skiss
  ```
- **Update later:** run `claude plugin marketplace update skiss`, then `claude plugin update skiss@skiss`, and restart Claude Code.
- **Try without installing:** `claude --plugin-dir ./whiteboard-planner/plugins/skiss`

</details>

---

## Use it

Open your project and type:

```text
/skiss
```

Or pass a topic right away:

```text
/skiss a URL shortener
```

*(In Claude Code, use `/skiss:skiss` if another plugin also defines `/skiss`.)*

A browser tab opens locally at `http://localhost:3737` and your assistant greets you. From there:

- **Talk or type:** Hold `Space` (or click 🎤) to speak, turn on **hands-free** in Voice settings, or type in the chat box (`Enter`). Start talking or typing anytime to cut the assistant off—just like a real conversation.
- **Human-paced drawing:** Your agent adds one or two elements per turn with live pen strokes and automatic layout (flowcharts, trees, groups, notes, shapes, and icons—no manual coordinates).
- **Draw & annotate together:** Sketch your own boxes and arrows, drag existing boxes (they stay where you put them), or toggle **Annotate** (`Alt+A`) to circle or mark up parts of the diagram you want changed.
- **Multiple drawings:** Open side-by-side drawings from the sidebar (`Alt+1..9`, `Alt+0`) to compare alternatives or zoom into a subsystem.
- **Wrap up cleanly:** Click **✓ Done** (or say "let's wrap up") to review or edit the handoff prompt, then return to your conversation. The `.excalidraw`, `.png`, `-plan.md`, and `-transcript.md` files are saved locally in `skiss/`.

**Voice & controls:** In local mode, Skiss works out of the box with your browser's free built-in speech recognition and voice. In **Voice settings** (🔊), you can optionally paste an **ElevenLabs**, **OpenAI**, or **Deepgram** key (stored locally in `~/.config/skiss/voice.json`, or via `ELEVENLABS_API_KEY`, `OPENAI_API_KEY`, `DEEPGRAM_API_KEY`), pick a voice, or switch to captions only—or opt into hosted `skiss.dev` (`SKISS_CLOUD=1`) for zero-key hosted voice. Use the **Speed** control at the top to slow down or speed up drawing.

---

## Local mode, cloud mode & self-hosting

By default on install, Skiss runs locally on `http://localhost:3737` (or the next free port) and keeps all files (`skiss/*.excalidraw`, `.png`, `-plan.md`, `-transcript.md`) on your machine.

- **Hosted / cloud mode:** Set `SKISS_CLOUD=1` (or `SKISS_LOCAL=0`) to connect outbound over WebSocket to `https://skiss.dev/s/<session>#<token>` with zero-key hosted voice (falling back automatically to `localhost` if unreachable), or set `SKISS_URL=https://your-domain` to use a self-hosted relay.
- **Port & overrides:** Set `SKISS_PORT` to choose a local port, or `SKISS_LOCAL=1` to force local mode even if `SKISS_URL` is set.
- **Switch at runtime:** Pass `mode: "cloud"` (with an optional `url`) or `mode: "local"` to `open` without restarting.

<details>
<summary>Self-host your own instance (Hetzner / Docker / Fly.io)</summary>

**Hetzner / VPS (Docker + Caddy, automatic HTTPS — recommended):**

See [deploy/hetzner/README.md](deploy/hetzner/README.md) for the full setup (`setup.sh` + `deploy.sh` + Caddy reverse proxy). Once DNS points to your server and `.env` is configured from `.env.example`:

```bash
./deploy/hetzner/deploy.sh
```

**Local / generic Docker Compose:**

Copy `.env.example` to `.env`, add any cloud voice keys (`OPENAI_API_KEY`, `DEEPGRAM_API_KEY`, `ELEVENLABS_API_KEY`), and run:

```bash
docker compose up -d
```

**Fly.io** (uses the included `Dockerfile` and `fly.toml`):

```bash
fly launch --no-deploy
fly secrets set OPENAI_API_KEY=sk-...
fly deploy
fly certs create skiss.dev
```

Point your DNS `A`/`AAAA` (or `CNAME`) records at the target shown by `fly certs show skiss.dev`, and set `SKISS_URL=https://your-domain` when using a custom domain.

</details>

---

## Under the hood

<details>
<summary>MCP tools, layout engine, and voice architecture</summary>

- **12 consolidated MCP primitives** (exposed directly, or via a single `skiss(action, params)` multiplexer in Antigravity / `SKISS_SINGLE_TOOL=1`):
  - **Session & persistence:** `open`, `say`, `listen`, `read`, `save`, `finish`
  - **Drawing & workspace:** `canvas` (`new`, `switch`, `layout`, `clear`), `focus`, `draw` (`box`, `text`, `list`, `sticky`, `rectangle`, `ellipse`, `diamond`, `icon`, `line`, `arrow`, `freedraw`, `image`, `group`, `note`, `raw`), `connect`, `edit`, `remove`
- **Automatic layout:** Dagre graph layout plus hierarchical tree layout (`root` on top, centered children, elbow connectors) and viewport-aware serpentine folding. Marks `core` boxes larger/central, keeps `detail` boxes compact, routes two-way arrows cleanly, and places notes without overlapping labels or lists.
- **Voice pipeline:** Push-to-talk or hands-free VAD; STT via ElevenLabs Scribe, OpenAI, or Deepgram (passing board labels as key terms); interruptible TTS via ElevenLabs or OpenAI synchronized with drawing steps; browser speech fallback.

</details>

## Development

```bash
npm install
npm run build                         # typechecks and bundles server, cloud, and web into plugins/skiss/dist
node scripts/smoke.mjs /tmp/out       # drives the tools + headless browser, saves screenshots
```

Full end-to-end session with Claude:

```bash
# Terminal 1 (plays the user in a browser)
node scripts/e2e-user.mjs

# Terminal 2
SKISS_NO_OPEN=1 claude -p "/skiss a URL shortener" --plugin-dir plugins/skiss
```

Live reload while developing:

1. Run `npm run link-plugin` (Claude Code) or `npm run link-antigravity` (Antigravity) once so the host runs directly from this checkout.
2. Run `npm run dev` to rebuild on save—the running Skiss server hot-swaps updated code without dropping the board, and the browser tab reloads itself.
3. Only edits to `plugins/skiss/skills/skiss/SKILL.md` or `src/server/shim.ts` require a plugin reload. Run `node scripts/reload-test.mjs` to verify live reload.

The source lives in `src/` (MCP server, board model, layout engine, cloud relay) and `web/src/` (Excalidraw frontend and pen animator). Because `plugins/skiss/dist` is committed so the plugin installs without a build step, run `npm run build` and commit the updated bundle after source changes.

See [docs/design.md](docs/design.md) for the architecture and design notes.
