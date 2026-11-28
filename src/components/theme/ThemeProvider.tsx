"use client";

import React, { createContext, useCallback, useContext, useState } from "react";

export type Theme = "dark" | "light";
export type Density = "comfortable" | "compact";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  density: Density;
  setDensity: (density: Density) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "dark",
  setTheme: () => {},
  toggleTheme: () => {},
  density: "comfortable",
  setDensity: () => {},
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

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(getInitialTheme);
  const [density, setDensityState] = useState<Density>(getInitialDensity);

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

  const toggleTheme = () => {
    setTheme(theme === "dark" ? "light" : "dark");
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme, density, setDensity }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
