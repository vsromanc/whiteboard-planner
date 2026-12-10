// Session detection for hosted Skiss URLs: /s/<sessionId>#<viewToken>

export function getSession() {
  if (typeof window === "undefined") return { hosted: false, sessionId: null, token: null };
  const m = window.location.pathname.match(/^\/s\/([A-Za-z0-9_-]{6,64})\/?$/);
  if (!m) return { hosted: false, sessionId: null, token: null };
  const hashToken = window.location.hash.replace(/^#/, "").trim();
  const queryToken = new URLSearchParams(window.location.search).get("token") || "";
  const token = hashToken || queryToken || null;
  return { hosted: Boolean(m[1] && token), sessionId: m[1], token };
}

export function sessionHeaders() {
  const s = getSession();
  if (!s.hosted) return {};
  return { "x-skiss-session": s.sessionId, "x-skiss-token": s.token };
}
