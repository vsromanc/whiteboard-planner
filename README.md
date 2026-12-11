# Skiss

**Think through system designs with your AI on a live, shared Excalidraw whiteboard.**

Instead of dumping a wall of architecture text in seconds, your assistant sits at the whiteboard with you—asking questions, drawing step by step with a live pen, and adapting as you talk, sketch, or push back.

Works with **Antigravity** & **Claude Code** · Runs locally on your machine · Zero API keys required

![Skiss drawing a URL shortener and adapting to hand-drawn annotations](docs/demo.gif)

---

## Install

Requires **Node.js 18+**. Paste this into **Antigravity** or **Claude Code**:

```text
Install Skiss from https://github.com/vsromanc/skiss
```

Restart or reload plugins if prompted, then type `/skiss`.

<details>
<summary>Manual install instructions (for you or your agent)</summary>

The plugin in `plugins/skiss` ships prebuilt—no build step needed.

**Antigravity:**

```bash
git clone https://github.com/vsromanc/skiss.git
agy plugin install ./skiss/plugins/skiss
```

*(Or symlink `plugins/skiss` to `~/.gemini/config/plugins/skiss`.)*

**Claude Code:**

```text
/plugin marketplace add vsromanc/skiss
/plugin install skiss@skiss
```

Then restart Claude Code or run `/reload-plugins`.

</details>

---

## How to use

Open your project and type `/skiss`. Your browser opens a local whiteboard — just start talking (or typing) about what you want to design:

- **Talk or type:** Hold `Space` (or click 🎤) to speak, turn on **hands-free** in Voice settings, or type in chat—interrupt your assistant anytime just by talking or typing.
- **Watch it draw:** Your assistant adds one or two elements per turn with live pen strokes and automatic layout.
- **Draw & annotate too:** Click **✎ Annotate** (`Alt+A`) to circle elements, draw arrows, and leave a note so your assistant sees your exact markup and updates the board—or sketch and drag boxes freely.
- **Explore side by side:** Open additional drawings in the sidebar (`Alt+1..9`, `Alt+0`) to compare options or zoom into details.
- **Wrap up:** Click **✓ Done** (or say "let's wrap up") to review the handoff prompt and save the diagram, transcript, and plan locally in `skiss/`.

**Voice:** Works out of the box with your browser's built-in voice and speech recognition; optionally add an ElevenLabs, OpenAI, or Deepgram key in **Voice settings** (🔊), stored only on your machine.

---

[Architecture & design](docs/design.md) · [Developer guide](AGENTS.md) · [Self-hosting](deploy/hetzner/README.md) · [License (Apache-2.0)](LICENSE) · [Third-party licenses](THIRD_PARTY_LICENSES.txt)
