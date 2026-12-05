"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import {
  applyTheme,
  readStoredTheme,
  subscribeThemeChange,
  type AppTheme,
} from "@/lib/theme";

export function ThemeToggle() {
  const [theme, setTheme] = useState<AppTheme>("dark");

  useEffect(() => {
    const initial = readStoredTheme();
    setTheme(initial);
    document.documentElement.dataset.theme = initial;
    return subscribeThemeChange(setTheme);
  }, []);

  function toggleTheme() {
    const next: AppTheme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyTheme(next);
  }

  return (
    <button
      type="button"
      className="ios-circle-btn"
      onClick={toggleTheme}
      title={theme === "dark" ? "切换到浅色外观" : "切换到深色外观"}
      aria-label={theme === "dark" ? "切换到浅色模式" : "切换到深色模式"}
    >
      {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}
