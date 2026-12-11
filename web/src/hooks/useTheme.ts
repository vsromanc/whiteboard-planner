import { useCallback, useEffect, useRef, useState } from "react";
import { THEME_STORAGE_KEY, type ResolvedTheme, type ThemePreference } from "../constants.js";

function readPreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch { /* ignore storage restrictions */ }
  return "system";
}

function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * Manages the Skiss UI theme preference ("system" | "light" | "dark"), syncs
 * `<html data-theme>` and `color-scheme`, and keeps Excalidraw's built-in theme
 * toggle bidirectionally synchronized without feedback loops.
 */
export function useTheme() {
  const [preference, setPreferenceState] = useState<ThemePreference>(readPreference);
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(getSystemTheme);

  const resolved: ResolvedTheme = preference === "system" ? systemTheme : preference;
  const resolvedRef = useRef<ResolvedTheme>(resolved);
  resolvedRef.current = resolved;
  const lastExcalidrawThemeRef = useRef<ResolvedTheme>(resolved);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (): void => setSystemTheme(mq.matches ? "dark" : "light");
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
    lastExcalidrawThemeRef.current = resolved;
  }, [resolved]);

  const setPreference = useCallback((next: ThemePreference): void => {
    setPreferenceState(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch { /* ignore storage restrictions */ }
  }, []);

  const toggle = useCallback((): void => {
    setPreference(resolvedRef.current === "dark" ? "light" : "dark");
  }, [setPreference]);

  const syncFromExcalidraw = useCallback((excalidrawTheme: ResolvedTheme | undefined): void => {
    if (!excalidrawTheme || excalidrawTheme === lastExcalidrawThemeRef.current) return;
    lastExcalidrawThemeRef.current = excalidrawTheme;
    if (excalidrawTheme !== resolvedRef.current) {
      setPreference(excalidrawTheme);
    }
  }, [setPreference]);

  return { preference, resolved, setPreference, toggle, syncFromExcalidraw };
}
