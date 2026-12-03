"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { createTheme, ThemeProvider } from "@mui/material/styles";

export type ThemeMode = "dark" | "light";

const THEME_STORAGE_KEY = "financeos_theme_mode";
const THEME_EVENT = "financeos-theme-change";

interface ThemeModeContextValue {
  mode: ThemeMode;
  setMode: (next: ThemeMode) => void;
  toggleMode: () => void;
}

const ThemeModeContext = createContext<ThemeModeContextValue | null>(null);

function readClientTheme(): ThemeMode {
  if (typeof window === "undefined") return "dark";
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // Ignore storage read errors
  }
  return "dark";
}

function subscribeTheme(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => onStoreChange();
  window.addEventListener("storage", handler);
  window.addEventListener(THEME_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(THEME_EVENT, handler);
  };
}

function getServerTheme(): ThemeMode {
  return "dark";
}

export default function CustomThemeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const mode = useSyncExternalStore(
    subscribeTheme,
    readClientTheme,
    getServerTheme
  );

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", mode);
  }, [mode]);

  const setMode = useCallback((next: ThemeMode) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
        document.documentElement.setAttribute("data-theme", next);
        window.dispatchEvent(new Event(THEME_EVENT));
      } catch {
        // Ignore storage write errors
      }
    }
  }, []);

  const toggleMode = useCallback(() => {
    setMode(mode === "dark" ? "light" : "dark");
  }, [mode, setMode]);

  const muiTheme = useMemo(
    () =>
      createTheme({
        palette: {
          mode,
          primary: {
            main: "#C9A24B",
          },
          secondary: {
            main: mode === "dark" ? "#8B93A5" : "#5A6478",
          },
          background: {
            default: mode === "dark" ? "#0F1319" : "#F5F6FA",
            paper: mode === "dark" ? "#151A24" : "#FFFFFF",
          },
          text: {
            primary: mode === "dark" ? "#EDEEF2" : "#141923",
            secondary: mode === "dark" ? "#8B93A5" : "#5A6478",
          },
        },
        typography: {
          fontFamily: "var(--font-geist-sans), Inter, Arial, sans-serif",
        },
      }),
    [mode]
  );

  const contextValue = useMemo<ThemeModeContextValue>(
    () => ({ mode, setMode, toggleMode }),
    [mode, setMode, toggleMode]
  );

  return (
    <ThemeModeContext.Provider value={contextValue}>
      <ThemeProvider theme={muiTheme}>{children}</ThemeProvider>
    </ThemeModeContext.Provider>
  );
}

export function useThemeMode(): ThemeModeContextValue {
  const ctx = useContext(ThemeModeContext);
  if (!ctx) {
    throw new Error("useThemeMode must be used within CustomThemeProvider");
  }
  return ctx;
}
