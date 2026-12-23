import { useEffect, useState } from "react";

export type ThemeMode = "light" | "dark" | "system";
const KEY = "tijara_theme";
const EVT = "tijara-theme-change";

function readMode(): ThemeMode {
  const saved = localStorage.getItem(KEY);
  return saved === "dark" || saved === "system" ? saved : "light";
}

function apply(mode: ThemeMode) {
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const dark = mode === "dark" || (mode === "system" && !!prefersDark);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

export function initTheme() {
  apply(readMode());
}

function setMode(mode: ThemeMode) {
  localStorage.setItem(KEY, mode);
  apply(mode);
  window.dispatchEvent(new CustomEvent(EVT));
}

export function useTheme() {
  const [mode, setModeState] = useState<ThemeMode>(readMode);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    const sync = () => {
      const m = readMode();
      setModeState(m);
      setDark(document.documentElement.classList.contains("dark"));
    };
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onChange = () => { if (readMode() === "system") { apply("system"); setDark(document.documentElement.classList.contains("dark")); } };
    window.addEventListener(EVT, sync);
    mq?.addEventListener("change", onChange);
    return () => { window.removeEventListener(EVT, sync); mq?.removeEventListener("change", onChange); };
  }, []);
  return {
    mode,
    dark,
    setMode,
    toggle: () => setMode(mode === "dark" ? "light" : "dark"),
  };
}
