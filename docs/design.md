# Whiteboard Planner: Design

Status: draft, revised 2026-11-28 to run inside Claude Code as a plugin. Library and vendor choices still need a short spike to confirm current versions, pricing, and licensing.

## 1. What we are building

A planning mode for Claude. When you start a new conversation in Claude Code, you type `/whiteboard`, and a browser tab opens with a shared board and a push-to-talk button. Claude then plans the work with you there like a colleague. It asks questions, proposes one idea at a time, draws while it talks, and keeps pace with you. When it needs research or a quick prototype, it hands that off to subagents and keeps talking. When you're both happy, the plan (text plus the board) goes back into the conversation so Claude can start building.

Planning at the start of a new conversation is the first use case. More will come later.

Decisions so far:

- It ships as a **Claude Code plugin**, so the planning happens inside your own conversation. Background research and prototypes use Claude Code's own **subagents**.
- You can **talk or type**, and switch freely. Voice runs in the board's browser tab and uses **push-to-talk** in version 1. A chat box next to the board takes typed messages.
- The drawing surface is **Excalidraw**.
- A standalone Agent SDK app is still possible later, for example to get faster voice. It can reuse the same board server.

## 2. Architecture

```
┌──────────────── Browser tab (opened by /whiteboard) ───────────────┐
│  Excalidraw canvas     Push-to-talk + STT      TTS playback         │
└─────────▲──────────────────────┬──────────────────▲────────────────┘
          │ draw ops             │ your turn         │ speech
          │                      ▼ (text + board diffs)
┌─────────┴───────────── Board MCP server (local) ─┴────────────────┐
│  board state + layout   turn queue        speech queue             │
└─────────▲──────────────────────┬──────────────────▲────────────────┘
          │ draw tools           │ listen()          │ say()
┌─────────┴──────────────────────▼──────────────────┴────────────────┐
│  Claude Code session  (the whiteboard skill sets persona + loop)   │
│        └── subagents (Task tool): research, repo review, prototype │
└────────────────────────────────────────────────────────────────────┘
```

The plugin contains:

1. **`whiteboard` skill and `/whiteboard` command.** The facilitator persona, the pacing rules, and the conversation loop below.
2. **Board MCP server.** A small local Node server. It serves the web page, holds the board state, runs layout, and exposes the tools: drawing tools, plus `say`, `listen`, and `finish_plan`.
3. **Board web page.** Excalidraw, push-to-talk, speech-to-text, and text-to-speech. It connects to the board server over a WebSocket.

### The conversation loop

Claude Code is the brain, so the conversation runs as a loop of tool calls:

```
listen()          → waits until you release push-to-talk; returns what you said + your board changes
say(text) + draw  → speaks a sentence, then draws the matching step (repeat 1–3 times)
listen()          → your turn again
...
finish_plan()     → exports the board and a written plan, returns them into the conversation
```

`listen()` blocks until you speak, so Claude only acts when it's its turn. That keeps the pace human. When you say "let's build it" or end the session, Claude calls `finish_plan()` and the plan lands in the normal conversation.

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

The speech pieces run in the browser tab. Claude Code only sees text.

- **Speech-to-text:** with a speech key, the page records your mic as 16 kHz WAV (with a short pre-roll so the first word isn't clipped) and sends it to the local board server when you stop, which sends it to ElevenLabs Scribe, OpenAI gpt-4o-transcribe or Deepgram nova-3. The board's labels and common system-design terms go along as key terms, so "URL" and "Kafka" come back right. The browser's Web Speech API runs alongside only to show your words live, and is the zero-setup fallback.
- **Push-to-talk or hands-free:** hold Space or the mic button, or turn on hands-free in Voice settings: the mic stays open, a 1.1 s pause ends your turn, and starting to talk cuts Claude off.
- **Text-to-speech:** `say(text)` sends the sentence to the page, which asks the local server for it straight away (ElevenLabs Flash v2.5 or OpenAI gpt-4o-mini-tts), so the audio is ready by the time earlier speech and drawing have played. The audio streams to an `<audio>` element and the caption types along with it. The browser's best built-in voice (a "Natural", "Premium" or Siri voice where there is one) is the fallback.
- **Talking while drawing:** `say()` returns as soon as the voice starts, so the next drawing call animates while Claude is still talking. The next `say()` waits for the one before to finish.
- **Interrupting:** talking (or typing) while Claude is speaking stops the voice, drops queued sentences and catches the drawing up at once. The server tells Claude on its next tool call that the user cut in, so it calls `listen()`.
- **Typing:** a chat box sits next to the board. Pressing Enter ends your turn the same way releasing push-to-talk does, and `listen()` returns your text. `listen()` says whether a message was spoken or typed. Starting to type also counts as interrupting.
- **Transcript and captions:** the chat box shows the whole conversation: your spoken words once transcribed, your typed messages, and Claude's `say()` text as captions. Fixing a misheard word is just a typed follow-up.
- **Mute Claude's voice:** Voice settings can turn off text-to-speech, so Claude's replies appear only as captions. That's useful in a quiet office. Drawing still follows the captions at reading pace.
- **API keys:** you paste them into Voice settings on the board (or set `ELEVENLABS_API_KEY`, `OPENAI_API_KEY`, `DEEPGRAM_API_KEY`). They are saved in `~/.config/whiteboard/voice.json` (mode 600), outside any project, and used only by the local server. The speech endpoints refuse requests from other sites (Origin check plus a custom header).

How fast it feels depends on Claude Code's model. A fast model (Sonnet 5.5) for the whiteboard session keeps replies to a couple of seconds. The skill keeps each spoken turn short so speech can start quickly.

## 5. Conversation loop and pacing

### Facilitator agent

- **Model:** whatever the Claude Code session uses. Sonnet 5.5 is recommended for snappy voice.
- **Persona (the `whiteboard` skill):** a senior engineer at the whiteboard. It:
  - asks about requirements and constraints before drawing much
  - draws one or two things per turn, then stops and checks in
  - offers two or three options with their tradeoffs instead of a finished answer
  - thinks out loud in short spoken sentences, never lists or markdown
  - expands a part only when you ask, or after asking you first
  - says when it is unsure, or when something is worth researching

### Drawing in step with speech

This is what makes it feel human. Claude alternates short `say()` calls with drawing calls:

```
say("Let's put a load balancer in front")  → add_component(lb, "Load balancer")
say("and two API servers behind it")        → add_component(api1) add_component(api2) connect(lb, api1) connect(lb, api2)
say("Does that match what you had in mind?") → listen()
```

The board server holds each drawing step until the sentence before it has been spoken. That way a box appears as Claude finishes saying it. Each new element fades in over about 300 ms.

### Context the facilitator sees each turn

- the conversation transcript (older parts summarized as it grows)
- the `read_board()` summary, on request
- your drawing changes, returned by each `listen()`
- results from subagents, when they come back

## 6. Background research and prototypes (subagents)

Claude Code's own subagents do this, run in the background:

- **Kinds:** research (web search), repo review (read a repository), and prototype (write and run code in a scratch folder). The plugin ships these as subagent definitions with their own instructions.
- **Doesn't block:** Claude says something like "I'll have someone dig into that, let's keep going" and goes back to `listen()`.
- **Results come back at a pause:** when a subagent finishes, Claude brings up the result on its next turn, never mid-sentence. It pins a summary card on the board next to the related component with `annotate(...)`.
- **Status:** a corner panel on the page lists running subagents. You can cancel one by saying so.
- **Open point:** we still need to check how a skill learns that a background subagent finished while it is waiting in `listen()`. A likely approach: `listen()` also returns early when a subagent result is waiting.

## 7. Handing the plan back

`finish_plan()` returns three things into the conversation:

- a written plan in Markdown: goals, components, decisions with the options considered, open questions, and next steps
- the board saved as `.excalidraw` and PNG files in the project
- a short summary of the conversation

From there the same conversation can keep going and start building from the plan.

## 8. Build plan

1. **Board spike:** plugin skeleton, board MCP server, Excalidraw page, `add_component`, `connect`, `read_board` and automatic layout. Drive it from Claude Code by typing.
2. **Loop and persona:** the `whiteboard` skill, `listen`/`say` with the chat box (typed input and captions, which stay as a permanent feature), drawing timed to speech, your drawing changes, `finish_plan`.
3. **Voice:** push-to-talk, speech-to-text, text-to-speech, interrupting.
4. **Subagents:** research, repo review and prototype definitions, summary cards on the board, the status panel.
5. **Polish:** saving and loading boards, more use cases beyond planning a new conversation.

## 9. Open questions

- Does Claude Code's `/plan` mode fit, or does the skill run its own planning step?
- Should it also work in the Claude Desktop app, where background subagents aren't available?
- Can the Excalidraw API show strokes being drawn, or only a fade-in?
- How do we keep layout stable when you move shapes by hand? Pin the shapes you moved?
- Which STT and TTS vendor: decide after the latency and voice quality spike.
