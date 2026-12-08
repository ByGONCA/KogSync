"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export type Theme = "dark" | "light";
export type Density = "comfortable" | "compact";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  density: Density;
  setDensity: (density: Density) => void;
  reduceMotion: boolean;
  setReduceMotion: (reduce: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "dark",
  setTheme: () => {},
  toggleTheme: () => {},
  density: "comfortable",
  setDensity: () => {},
  reduceMotion: false,
  setReduceMotion: () => {},
});

function getInitialTheme(): Theme {
  if (typeof document !== "undefined") {
    return document.documentElement.classList.contains("light") ? "light" : "dark";
  }
  return "dark";
}

function getInitialDensity(): Density {
  if (typeof document !== "undefined") {
    return document.documentElement.dataset.density === "compact"
      ? "compact"
      : "comfortable";
  }
  return "comfortable";
}

function readClientReduceMotion(): boolean {
  if (typeof document === "undefined") return false;
  if (document.documentElement.dataset.reduceMotion === "true") return true;
  if (document.documentElement.dataset.reduceMotion === "false") return false;
  try {
    const saved = localStorage.getItem("kogsync-reduce-motion");
    if (saved === "true") return true;
    if (saved === "false") return false;
  } catch {
    // Ignore storage access errors
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return false;
}

function applyThemeClass(theme: Theme) {
  const root = document.documentElement;
  if (theme === "dark") {
    root.classList.add("dark");
    root.classList.remove("light");
  } else {
    root.classList.add("light");
    root.classList.remove("dark");
  }
}

function applyDensityAttr(density: Density) {
  document.documentElement.dataset.density = density;
}

function applyReduceMotionAttr(reduce: boolean) {
  document.documentElement.dataset.reduceMotion = reduce ? "true" : "false";
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(getInitialTheme);
  const [density, setDensityState] = useState<Density>(getInitialDensity);
  const [reduceMotion, setReduceMotionState] = useState<boolean>(false);

  useEffect(() => {
    const initial = readClientReduceMotion();
    applyReduceMotionAttr(initial);
    setReduceMotionState(initial);
  }, []);

  const setTheme = (next: Theme) => {
    setThemeState(next);
    applyThemeClass(next);
    try {
      localStorage.setItem("kogsync-theme", next);
    } catch {
      // Ignore storage access errors
    }
  };

  const setDensity = useCallback((next: Density) => {
    setDensityState(next);
    applyDensityAttr(next);
    try {
      localStorage.setItem("kogsync-density", next);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const setReduceMotion = useCallback((next: boolean) => {
    setReduceMotionState(next);
    applyReduceMotionAttr(next);
    try {
      localStorage.setItem("kogsync-reduce-motion", next ? "true" : "false");
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const toggleTheme = () => {
    setTheme(theme === "dark" ? "light" : "dark");
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        toggleTheme,
        density,
        setDensity,
        reduceMotion,
        setReduceMotion,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
