import type { ChangeEvent, FormEvent, PointerEvent as ReactPointerEvent, ReactNode, RefObject } from "react";
import type { LayoutDrawing } from "../../../src/shared/types.js";
import type { ChatMessage } from "../canvasUtils.js";

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function renderPlainWithDrawingTitles(
  text: string,
  drawings: LayoutDrawing[],
  onNavigate: (id: string) => void,
  keyPrefix: string,
): ReactNode {
  const candidates = drawings
    .filter((d) => d.title.trim().length >= 3)
    .slice()
    .sort((a, b) => b.title.length - a.title.length);
  if (drawings.length < 2 || !candidates.length || !text) return text;

  const byLower = new Map(candidates.map((d) => [d.title.trim().toLowerCase(), d]));
  const pattern = new RegExp(`(?<![\\w])(${candidates.map((d) => escapeRegex(d.title.trim())).join("|")})(?![\\w])`, "gi");
  const out: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const matched = match[1];
    const target = byLower.get(matched.toLowerCase());
    if (target) {
      out.push(
        <button
          key={`${keyPrefix}-t-${idx++}`}
          type="button"
          className="chat-drawing-link"
          onClick={() => onNavigate(target.id)}
          title={`Jump to "${target.title}"`}
        >
          {matched} ↗
        </button>,
      );
    } else {
      out.push(matched);
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.length ? out : text;
}

function renderMessageText(text: string, drawings: LayoutDrawing[], onNavigate: (id: string) => void): ReactNode {
  if (!text) return text;
  const linkRe = /\[([^\]]+)\]\(#drawing:([a-z0-9-]+)\)/gi;
  const nodes: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = linkRe.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push(renderPlainWithDrawingTitles(text.slice(last, match.index), drawings, onNavigate, `p-${idx}`));
    }
    const label = match[1];
    const targetId = match[2];
    nodes.push(
      <button
        key={`l-${idx++}`}
        type="button"
        className="chat-drawing-link"
        onClick={() => onNavigate(targetId)}
        title={`Jump to drawing "${label}"`}
      >
        {label} ↗
      </button>,
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    nodes.push(renderPlainWithDrawingTitles(text.slice(last), drawings, onNavigate, `p-${idx}`));
  }
  return nodes.length ? nodes : text;
}

export interface ChatPanelProps {
  host: string;
  messages: ChatMessage[];
  drawings: LayoutDrawing[];
  connected: boolean;
  listening: boolean;
  speaking: boolean;
  drawing: boolean;
  planSent: boolean;
  cancelled: boolean;
  transcribing: boolean;
  annotating: boolean;
  recording: boolean;
  isRecordingAuto: boolean;
  hasActiveRec: boolean;
  handsFree: boolean;
  cloudStt: boolean;
  level: number;
  draft: string;
  micError: string;
  talkHint: string;
  chatEndRef: RefObject<HTMLDivElement | null>;
  onNavigateDrawing: (id: string) => void;
  onSubmit: (e: FormEvent) => void;
  onDraftChange: (e: ChangeEvent<HTMLTextAreaElement>) => void;
  onStopTalk: () => void;
  onCutIn: () => void;
  onMicDown: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onMicUp: () => void;
}

export function ChatPanel({
  host,
  messages,
  drawings,
  connected,
  listening,
  speaking,
  drawing,
  planSent,
  cancelled,
  transcribing,
  annotating,
  recording,
  isRecordingAuto,
  hasActiveRec,
  handsFree,
  cloudStt,
  level,
  draft,
  micError,
  talkHint,
  chatEndRef,
  onNavigateDrawing,
  onSubmit,
  onDraftChange,
  onStopTalk,
  onCutIn,
  onMicDown,
  onMicUp,
}: ChatPanelProps) {
  return (
    <aside className="chat">
      <div className="messages">
        {messages.length === 0 && <div className="empty">{host} will say hello here. You can type at any time.</div>}
        {messages.map((m, idx) => {
          const prev = idx > 0 ? messages[idx - 1] : null;
          const showDrawingChip =
            drawings.length >= 2 &&
            m.drawingId &&
            m.drawingId !== prev?.drawingId &&
            drawings.some((d) => d.id === m.drawingId);
          const chipTitle = drawings.find((d) => d.id === m.drawingId)?.title || m.drawingTitle || m.drawingId;
          const shownText = m.text.slice(0, m.shown);
          const continued = Boolean(prev && prev.who === m.who && !showDrawingChip && !m.isAnnotation);
          return (
            <div key={m.key} className={`msg ${m.who} ${continued ? "continued" : ""}`}>
              {(!continued || showDrawingChip || m.isAnnotation) && (
                <div className="who">
                  <span>{m.who === "user" ? "You" : host}</span>
                  {m.isAnnotation && <span className="chat-annotate-pill">✎ Annotated</span>}
                  {showDrawingChip && (
                    <button
                      type="button"
                      className="chat-drawing-pill"
                      onClick={() => onNavigateDrawing(m.drawingId!)}
                      title={`Jump to "${chipTitle}"`}
                    >
                      ◫ {chipTitle} ↗
                    </button>
                  )}
                </div>
              )}
              <div className="text">
                {renderMessageText(shownText, drawings, onNavigateDrawing)}
                {m.shown < m.text.length && <span className="caret">▍</span>}
              </div>
            </div>
          );
        })}
        {connected && !listening && !speaking && !drawing && !planSent && !cancelled && !transcribing && messages.length > 0 && (
          <div className="msg claude thinking"><div className="text"><span>●</span><span>●</span><span>●</span></div></div>
        )}
        <div ref={chatEndRef} />
      </div>
      {!annotating && (
        <form onSubmit={onSubmit} className={recording ? "recording" : ""}>
          <div className="composer-box">
            <div className="inputrow">
              <button
                type="button"
                className={`mic ${recording ? "on" : ""} ${listening && !recording && !speaking ? "invite" : ""}`}
                onPointerDown={onMicDown}
                onPointerUp={onMicUp}
                onPointerLeave={onMicUp}
                title="Hold to talk, or click to start and click again to send"
                aria-label={recording ? "Stop and send" : "Talk"}
                style={handsFree && cloudStt && !recording ? { boxShadow: `0 0 0 ${Math.min(8, Math.round(level * 160))}px var(--mic-level-ring)` } : undefined}
              >
                {recording ? (
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
                    <rect x="2" y="2" width="10" height="10" rx="2.5" />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="5.5" y="1.75" width="5" height="8" rx="2.5" />
                    <path d="M3.25 7.75a4.75 4.75 0 0 0 9.5 0" />
                    <line x1="8" y1="12.5" x2="8" y2="14.5" />
                    <line x1="5.75" y1="14.5" x2="10.25" y2="14.5" />
                  </svg>
                )}
              </button>
              {connected && !listening && !planSent && !cancelled && !recording && (
                <button
                  type="button"
                  className="stopbtn"
                  onClick={onCutIn}
                  title="Stop and listen to me (Esc)"
                  aria-label="Stop assistant"
                >
                  <svg width="13" height="13" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
                    <rect x="2.25" y="2.25" width="9.5" height="9.5" rx="2" />
                  </svg>
                </button>
              )}
              <textarea
                value={transcribing ? (draft || "Transcribing…") : draft}
                onChange={onDraftChange}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    if (hasActiveRec) { e.preventDefault(); onStopTalk(); } else onSubmit(e);
                  }
                }}
                placeholder={recording ? (isRecordingAuto ? "Listening… pause to send" : "Listening… release to send") : listening ? "Your turn: hold Space to talk, or type and press Enter" : "Hold Space to talk, or type to cut in…"}
                rows={2}
                readOnly={recording || transcribing}
                className={recording || transcribing ? "live" : ""}
              />
              <button
                type="submit"
                className="sendbtn"
                aria-label="Send message"
                title="Send (Enter)"
                disabled={!draft.trim() || recording || transcribing}
              >
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="8" y1="13" x2="8" y2="3" />
                  <polyline points="3.5 7.5 8 3 12.5 7.5" />
                </svg>
              </button>
            </div>
          </div>
          <div className="hint">
            {micError || (recording
              ? (isRecordingAuto ? "Pause to send · Esc to cancel" : "Release Space (or click stop) to send · Esc to cancel")
              : talkHint)}
          </div>
        </form>
      )}
    </aside>
  );
}
