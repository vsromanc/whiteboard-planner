# Whiteboard Planner: Design

Status: draft, agreed direction as of 2026-11-28. Library and vendor choices still need a short spike to confirm current versions, pricing, and licensing.

## 1. What we are building

A web app where you talk to Claude at a shared whiteboard. Claude behaves like a colleague who is sketching a system design with you. It asks questions, proposes one idea at a time, draws while it talks, and keeps pace with you. While the conversation continues, it can send helpers off to do research or build prototypes and bring their results back to the board.

Decisions made so far:

- The app is built on the **Claude Agent SDK**. It is not just a plugin for the Claude Desktop app, because we need background subagents.
- Voice is part of the same app. Version 1 uses **push-to-talk**.
- The drawing surface is **Excalidraw**.
- The board tools live in a separate **MCP server**, so the same board can also be used from Claude Code.

## 2. Architecture

```
┌──────────────────────────── Browser ────────────────────────────┐
│  Excalidraw canvas      Push-to-talk mic      Worker panel       │
│        ▲  │ board diffs        │ audio            ▲              │
└────────┼──┼────────────────────┼──────────────────┼──────────────┘
         │  ▼                    ▼                  │   (WebSocket)
┌────────┴───────────────── App server (Node/TS) ───┴──────────────┐
│  Voice pipeline:  STT ──► Facilitator agent ──► TTS              │
│                               │      │                           │
│              board tools (MCP)│      │ delegate()                │
│                               ▼      ▼                           │
│                    Board MCP server   Worker pool (subagents)    │
│                    (scene + layout)   research / prototype       │
└───────────────────────────────────────────────────────────────────┘
```

Components:

1. **Board client.** A React page with the embedded `@excalidraw/excalidraw` component, the push-to-talk button, and a small panel that lists running workers.
2. **App server.** A Node/TypeScript server. It hosts the facilitator agent through the Agent SDK, runs the voice pipeline, and keeps a WebSocket open to the browser.
3. **Board MCP server.** Holds the board state and exposes semantic drawing tools. It turns those tool calls into Excalidraw elements and runs automatic layout.
4. **Worker pool.** Background subagents started by the facilitator. They have their own tools and report back when they finish.

## 3. Drawing surface

### Why Excalidraw

- It has the hand-drawn whiteboard look that the project is about.
- It embeds as a React component, and its API lets code add, update, and read elements.
- Its element format is plain JSON, which is easy to summarize for Claude.
- The other option was tldraw. It has a stronger API for AI agents, but production use needs a license key. We can revisit it if Excalidraw's API gets in the way.

### Semantic tools, not pixels

Claude never places shapes by pixel coordinates. It calls tools that describe meaning:

| Tool | Purpose |
|---|---|
| `add_component(id, label, kind?, near?)` | A box for a service, database, queue, client, and so on. `kind` picks the shape and color. |
| `connect(from, to, label?, style?)` | An arrow between components. Arrows stay attached when boxes move. |
| `group(ids, label)` | A frame around related components, such as "Region A" or "Write path". |
| `annotate(target, text)` | A sticky note next to a component, for a tradeoff, a question, or a number. |
| `compare(optionA, optionB)` | Puts two alternatives side by side as separate frames. |
| `highlight(ids)` / `focus(ids)` | Draws attention to part of the board or zooms the view to it. |
| `update(id, ...)` / `remove(id)` | Edits or deletes an element. |
| `read_board()` | Returns a compact text summary of the board: components, connections, groups, notes. |

The board server places shapes with an automatic layout engine (elk.js, with dagre as a fallback). It re-runs layout step by step, so existing shapes move as little as possible when something new is added.

### The user draws too

When you draw or edit on the board, the browser sends a diff, such as "user added box 'Cache' connected to 'API'". That diff goes into the facilitator's context. Elements carry a `createdBy` field so Claude can talk about "your cache box" and its own boxes separately.

## 4. Voice

The app uses a three-step pipeline so the thinking stays with Claude:

```
mic (push-to-talk) ─► streaming STT ─► facilitator (streaming) ─► streaming TTS ─► speaker
```

- **Speech-to-text:** Deepgram or AssemblyAI, both with streaming. Push-to-talk means we don't need turn detection in version 1. Releasing the button ends your turn.
- **Text-to-speech:** Cartesia Sonic or ElevenLabs. Pick by voice quality and time to first sound during the spike.
- **Orchestration:** this is a small pipeline, so start with our own code. Move to Pipecat or LiveKit Agents if we need always-on listening, interruption, or phone and WebRTC transport later.
- **Interrupting:** pressing the talk button while Claude is speaking stops the voice right away and cancels any drawing steps that haven't happened yet.
- **Text fallback:** a text box sends the same message as speech would. It is useful for debugging and in noisy places.

Target speed: under about 1.5 s from releasing the button to hearing the first word.

## 5. Conversation loop and pacing

### Facilitator agent

- **Model:** `claude-sonnet-5-5`, for low latency. It runs with streaming and tool use.
- **Persona (system prompt, also packaged as a skill):** a senior engineer at the whiteboard. It:
  - asks about requirements and constraints before drawing much
  - draws one or two things per turn, then stops and checks in
  - offers two or three options with their tradeoffs instead of a finished answer
  - thinks out loud in short spoken sentences, never lists or markdown
  - expands a part only when you ask, or after asking you first
  - says when it is unsure, or when something is worth researching

### Drawing in step with speech

This is what makes it feel human. The facilitator's output is a mix of speech and drawing actions:

```
"Let's put a load balancer in front"  → add_component(lb, "Load balancer")
"and two API servers behind it"       → add_component(api1) add_component(api2) connect(lb, api1) connect(lb, api2)
"Does that match what you had in mind?"
```

The server queues the drawing actions and plays each one when the voice reaches the matching sentence. That way a box appears while Claude is saying it, not before. Each new element fades in over about 300 ms. If timing turns out to be hard, the fallback is simpler: play each drawing action after the sentence that comes before it finishes speaking.

### Context the facilitator sees each turn

- the conversation transcript (older parts summarized as it grows)
- the `read_board()` summary
- the user's drawing changes since the last turn
- status and results of workers

## 6. Background workers (subagents)

The facilitator has one extra tool:

```
delegate(task, kind: "research" | "prototype" | "repo_review", context?)
  → returns a worker id right away; the work runs in the background
```

- **Model:** `claude-opus-5-5` for workers.
- **Worker tools:**
  - research: web search and fetch
  - repo_review: clone and read a repository
  - prototype: write and run code in a sandbox directory
- **Doesn't block:** the facilitator answers right away, for example "I'll have someone dig into that, let's keep going", and the conversation continues.
- **Reporting back:** when a worker finishes, its summary is queued. The facilitator brings it up at the next natural pause, never in the middle of speaking. It pins a summary card on the board next to the related component, with a link to the full report or prototype.
- **Control:** the worker panel shows each running task. You can cancel one by voice ("stop the Kafka research") or in the panel.
- **Limits:** at most N workers at the same time (start with 3). Each has a time and token budget.

## 7. Using it from Claude Code

The board MCP server and the facilitator persona skill can be packaged as a Claude Code plugin. That gives a text-only version that runs inside Claude Code, which also has subagents. It is useful for development and for sessions where you'd rather type.

## 8. Build plan

1. **Spike the board:** Excalidraw page, board MCP server with `add_component`, `connect`, `read_board` and automatic layout, driven by Claude through a text chat.
2. **Facilitator persona:** system prompt, the drawing queue in step with text output, and user drawing diffs.
3. **Voice:** push-to-talk, STT and TTS, drawing in step with the voice, stopping when interrupted.
4. **Workers:** `delegate`, the worker panel, summary cards on the board.
5. **Polish:** saving and loading boards, exporting to PNG or Excalidraw files, the Claude Code plugin package.

## 9. Open questions

- Hosting: does it stay local-only (your machine, your API keys) for now?
- Can the Excalidraw API show strokes being drawn, or only a fade-in?
- How do we keep layout stable when you move shapes by hand? Pin the shapes you moved?
- Which STT and TTS vendor: decide after the latency and voice quality spike.
