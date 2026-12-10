// Session detection for hosted Skiss URLs: /s/<sessionId>#<viewToken>

export type SessionInfo =
  | { hosted: true; sessionId: string; token: string }
  | { hosted: false; sessionId: string | null; token: string | null };

export function getSession(): SessionInfo {
  if (typeof window === "undefined") return { hosted: false, sessionId: null, token: null };
  const m = window.location.pathname.match(/^\/s\/([A-Za-z0-9_-]{6,64})\/?$/);
  if (!m) return { hosted: false, sessionId: null, token: null };
  const hashToken = window.location.hash.replace(/^#/, "").trim();
  const queryToken = new URLSearchParams(window.location.search).get("token") || "";
  const token = hashToken || queryToken || null;
  if (m[1] && token) {
    return { hosted: true, sessionId: m[1], token };
  }
  return { hosted: false, sessionId: m[1] || null, token };
}

export function sessionHeaders(): Record<string, string> {
  const s = getSession();
  if (!s.hosted) return {};
  return { "x-skiss-session": s.sessionId, "x-skiss-token": s.token };
}
