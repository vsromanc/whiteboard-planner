import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z as zodTypes } from "zod";
import { focusHost, openBrowser, resolveDir } from "./host.js";
import { listRecentBoards, saveBoardFiles } from "./persistence.js";
import type { SessionContext } from "./session.js";
import { isGenericTitle, type ToolHelpers } from "./tools.js";
import { z } from "./zod.js";
import type { TranscriptEntry } from "../shared/types.js";

export function registerSessionTools(ctx: SessionContext, h: ToolHelpers): void {
  const { S, env, board, hub, metrics, inbox, transcript } = ctx;
  const { reg, guard, text, setBreakdown } = h;

  reg(
    "open",
    {
      description: "Start Skiss and open it in the user's browser. Call this once at the start of a session.",
      inputSchema: {
        title: z.string().optional().describe("Short title for the session, shown at the top of the page"),
        fresh: z.boolean().optional().describe("Clear the board and the chat first (default false)"),
        project_dir: z.string().optional().describe("Absolute path to the user's workspace directory, used when saving files"),
        mode: z.enum(["local", "cloud"]).optional().describe("Where to host the board: 'local' (localhost, default) or 'cloud' (skiss.dev or url)"),
        url: z.string().optional().describe("Custom cloud relay base URL when mode is 'cloud'"),
      },
    },
    guard(async ({ title: newTitle, fresh, project_dir, mode, url: cloudUrl }) => {
      ctx.clearCloseTimer();
      S.closedReason = null;
      ctx.drainStopItems();
      const prevUrl = hub.url;
      const url = await hub.start({ retryRelay: Boolean(fresh) || !hub.connected, mode, url: cloudUrl });
      if (prevUrl && url && prevUrl !== url) S.sessionActive = false;
      if (project_dir && project_dir.trim()) {
        S.projectDir = resolveDir(project_dir.trim());
        metrics.setProjectDir(S.projectDir);
      }
      if (fresh) {
        board.reset();
        board.viewport = S.viewport ?? null;
        transcript.length = 0;
        inbox.length = 0;
        S.cutIn = false;
        S.lastSeenUser = new Map();
        S.viewedDrawing = null;
        S.userDrawingEvents = [];
        S.finishInstruction = null;
        S.title = newTitle || "Skiss";
        board.defaultDrawingTitle = isGenericTitle(S.title) ? "Overview" : S.title;
        metrics.reset({ title: S.title, host: env.hostName, projectDir: ctx.workDir() });
        hub.broadcast({ type: "snapshot", ...S.handlers!.getSnapshot() });
      } else if (newTitle) {
        S.title = newTitle;
        board.defaultDrawingTitle = newTitle;
        metrics.title = S.title;
        if (board.drawings.size === 1 && board.drawings.has("main")) {
          const main = board.drawings.get("main")!;
          if (!main.explicit && main.title === "Overview") main.title = newTitle;
        }
        hub.broadcast({ type: "title", title: S.title });
      }
      const opened = hub.connected ? "already open" : url && openBrowser(url) ? "opening in the browser" : "could not open a browser";
      for (let i = 0; i < 40 && !hub.connected; i++) await new Promise((r) => setTimeout(r, 250));
      if (hub.connected) S.sessionActive = true;
      else if (fresh) S.sessionActive = false;
      if (hub.connected && !S.viewport) {
        for (let i = 0; i < 6 && !S.viewport; i++) await new Promise((r) => setTimeout(r, 50));
      }
      const recent = listRecentBoards(ctx.workDir(), 3);
      const recentHint = recent.length
        ? `\nRecent saved boards in skiss/: ${recent.map((b) => `"${b.title}"`).join(", ")} (the user can also click Resume on the board).`
        : "";
      const vpHint = S.viewport
        ? `\nCanvas viewport: ${S.viewport.width}×${S.viewport.height} px (keep drawings compact so text stays readable without zooming far out).`
        : "";
      return text(
        `Skiss at ${url} (${opened}; ${hub.connected ? "page connected" : "page not connected yet"}).${vpHint}${recentHint}\n` +
          "Tell the user the URL in case the tab did not open. Then greet them with say() and call listen().",
      );
    }),
  );

  reg(
    "say",
    {
      description:
        "Say one short spoken sentence to the user, out loud in a natural voice (and as a caption in chat). " +
        "Returns as soon as speaking starts so drawing runs in parallel; the next say() waits for this one. Plain conversational text only.",
      inputSchema: { text: z.string().describe("What to say, as you would say it out loud") },
    },
    guard(async ({ text: t }) => {
      await hub.start();
      const preStop = ctx.consumeStop();
      if (preStop) return text(ctx.stopMessage(preStop));
      if (!hub.connected && (S.closedReason === "closed" || S.closedReason === "cancel")) {
        return text(ctx.stopMessage(S.closedReason));
      }
      if (S.cutIn || inbox.length > 0) return text("Not said: the user cut in and is talking over you. Call listen() now to hear them.");
      const activeD = board.drawings.get(board.activeDrawing);
      const entry: TranscriptEntry = {
        who: "claude",
        text: t,
        at: Date.now(),
        ...(activeD && board.drawings.size > 0 ? { drawingId: activeD.id, drawingTitle: activeD.title } : {}),
      };
      transcript.push(entry);
      const ackT0 = Date.now();
      const res = await hub.request({ type: "say", entry }, 60000);
      setBreakdown({ pageAckMs: Date.now() - ackT0, ...(res.timing || {}) });
      const postStop = ctx.consumeStop();
      if (postStop) return text(ctx.stopMessage(postStop));
      if (res.interrupted || S.cutIn) return text("The user cut in while you were talking. Call listen() now to hear them.");
      if (inbox.length) return text(`Said.${ctx.noPageHint(res)} The user has sent a message meanwhile; call listen() to read it.`);
      return text(`Saying it.${ctx.noPageHint(res)}`);
    }),
  );

  reg(
    "listen",
    {
      description:
        "Wait for the user's next message (voice, typed, hand-drawn annotations, or canvas edits). " +
        "Blocks until they send something or cancel/close the tab. Call it whenever it is the user's turn.",
      inputSchema: {
        timeout_seconds: z.number().int().min(5).max(1800).optional().describe("Give up waiting after this long (default 600, or 120 in Antigravity)"),
      },
    },
    guard(async ({ timeout_seconds = env.defaultListenTimeout }) => {
      await hub.start();
      const immediateStop = ctx.consumeStop();
      if (immediateStop) {
        metrics.onListenReturned({ waitedMs: 0, coalesceMs: 0, hadUserMsg: true });
        return text(ctx.stopMessage(immediateStop));
      }
      if (!hub.connected && inbox.length === 0 && (S.closedReason === "closed" || S.closedReason === "cancel")) {
        return text(ctx.stopMessage(S.closedReason));
      }
      const hadPending = inbox.length > 0;
      let waitedMs = 0;
      if (!hadPending) {
        metrics.onListenWaiting();
        ctx.pushMetrics();
        const waitT0 = Date.now();
        S.listening = true;
        hub.broadcast({ type: "listening", on: true });
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => { S.inboxWaiter = null; resolve(); }, timeout_seconds * 1000);
          S.inboxWaiter = () => { clearTimeout(timer); resolve(); };
        });
        waitedMs = Date.now() - waitT0;
        S.listening = false;
        hub.broadcast({ type: "listening", on: false });
      }
      const hasStop = inbox.some((m) => m.cancel || m.closed);
      const coalesceT0 = Date.now();
      if (!hasStop) await new Promise((r) => setTimeout(r, hadPending ? 150 : 400));
      const coalesceMs = Date.now() - coalesceT0;
      S.cutIn = false;

      const parts: string[] = [];
      const images: Array<{ data: string; mimeType: string }> = [];
      const msgs = inbox.splice(0);
      if (msgs.some((m) => m.cancel)) {
        metrics.onListenReturned({ waitedMs, coalesceMs, hadUserMsg: true });
        return text(ctx.stopMessage("cancel"));
      }
      if (msgs.some((m) => m.closed)) {
        metrics.onListenReturned({ waitedMs, coalesceMs, hadUserMsg: true });
        return text(ctx.stopMessage("closed"));
      }
      if (msgs.length > 0) hub.broadcast({ type: "turn_started" });
      metrics.onListenReturned({ waitedMs, coalesceMs, hadUserMsg: msgs.length > 0 });
      for (const m of msgs) {
        if (m.image) images.push(m.image);
        if (!m.finish) parts.push(m.source === "annotate" ? m.text : `User (${m.source || "typed"}): ${m.text}`);
      }
      const finishMsg = msgs.find((m) => m.finish);
      if (finishMsg?.instruction) {
        parts.push(
          `The user finished the Skiss session with this instruction for what to do next:\n"${finishMsg.instruction}"\n\n` +
            "Wrap up on the board now: say() a one-sentence closing remark, then call finish() with the written summary/plan from the board. Don't ask more questions on the board first. Once finish() completes, follow the user's instruction above in the main conversation.",
        );
      } else if (finishMsg) {
        parts.push(
          "The user pressed Done to finish the Skiss session. Wrap up now: say() a one-sentence recap, then call finish() with the full written plan. Don't ask more questions first.",
        );
      }

      const now = new Map(board.userSummary.map((u) => [u.id, u.desc]));
      const lastSeen = S.lastSeenUser!;
      const added = [...now].filter(([id]) => !lastSeen.has(id)).map(([, d]) => `added ${d}`);
      const changed = [...now].filter(([id, d]) => lastSeen.has(id) && lastSeen.get(id) !== d).map(([, d]) => `changed to ${d}`);
      const removed = [...lastSeen].filter(([id]) => !now.has(id)).map(([, d]) => `removed ${d}`);
      S.lastSeenUser = now;
      const boardChanges = [...added, ...changed, ...removed];
      if (boardChanges.length) parts.push(`User's board changes:\n- ${boardChanges.join("\n- ")}`);
      if (S.userDrawingEvents?.length) {
        parts.push(`Drawing workspace changes:\n- ${S.userDrawingEvents.splice(0).join("\n- ")}`);
      }

      if (!parts.length && images.length === 0) return text("No reply yet. The user may be thinking or away; call listen() again to keep waiting.");
      const content: CallToolResult["content"] = [{ type: "text" as const, text: parts.join("\n\n") }];
      for (const img of images) content.push({ type: "image" as const, data: img.data, mimeType: img.mimeType });
      return { content };
    }),
  );

  reg(
    "read",
    {
      description:
        "Read everything currently on the board (all drawings, positions, and user sketches), or pass metrics: true for session latency timing.",
      inputSchema: {
        metrics: z.boolean().optional().describe("Return per-turn timing metrics and JSONL log path instead of the board summary"),
      },
    },
    guard(async ({ metrics: wantMetrics }: { metrics?: zodTypes.infer<zodTypes.ZodOptional<zodTypes.ZodBoolean>> }) =>
      text(wantMetrics ? metrics.formatMarkdown() : board.summary(S.viewedDrawing)),
    ),
  );

  reg(
    "save",
    {
      description: "Save the board (.excalidraw, .png, state JSON) and transcript as Markdown without ending the session.",
      inputSchema: {
        path: z.string().optional().describe("File path without extension (default: skiss/board-<timestamp> in the current project)"),
        project_dir: z.string().optional().describe("Project directory to save into (defaults to open's project_dir)"),
      },
    },
    guard(async ({ path: p, project_dir }) => {
      const files = await saveBoardFiles({
        hub,
        board,
        transcript,
        metrics,
        title: S.title || "Skiss",
        hostName: env.hostName,
        baseDir: ctx.workDir(project_dir),
        targetPath: p,
      });
      return text(`Saved:\n${Object.values(files).join("\n")}\n\nBoard summary:\n${board.summary()}`);
    }),
  );

  reg(
    "finish",
    {
      description:
        "End the Skiss session and hand the plan back to this conversation. Saves the board (.excalidraw, .png), transcript, and plan Markdown, and returns focus to chat.",
      inputSchema: {
        plan: z
          .string()
          .describe("Full plan in Markdown: # title, ## Goal, ## Components, ## Decisions, ## Open questions, ## Next steps."),
        project_dir: z.string().optional().describe("Project directory to save into (defaults to open's project_dir)"),
      },
    },
    guard(async ({ plan, project_dir }) => {
      const files = await saveBoardFiles({
        hub,
        board,
        transcript,
        metrics,
        title: S.title || "Skiss",
        hostName: env.hostName,
        baseDir: ctx.workDir(project_dir),
        plan,
      });
      const handoffInstruction = S.finishInstruction;
      S.finishInstruction = null;
      ctx.clearCloseTimer();
      S.sessionActive = false;
      S.closedReason = "finished";
      hub.broadcast({ type: "plan", plan, files });
      setTimeout(focusHost, 1500);
      const handoffGuidance = handoffInstruction
        ? `The user's handoff instruction is: "${handoffInstruction}"\n` +
          "The board page now shows a short done screen and the user has been brought back here. In this conversation (not with say), carry out the user's instruction above using the board and saved files, and link the saved plan/board files where relevant. From here on, work normally in this conversation."
        : "The board page now shows a short done screen and the user has been brought back here. In this conversation (not with say), show the user the plan in full, link the plan file, and ask whether to start building it. From here on, work normally in this conversation.";
      return text(`Plan handed back. Files:\n${Object.values(files).join("\n")}\n\n${handoffGuidance}\n\nBoard summary:\n${board.summary()}`);
    }),
  );
}
