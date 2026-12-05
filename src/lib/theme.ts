export type AppTheme = "dark" | "light";

export const THEME_STORAGE_KEY = "study_hub_theme";
const THEME_CHANGE_EVENT = "study-hub-theme-change";

export function readStoredTheme(): AppTheme {
  if (typeof window === "undefined") return "dark";
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // ignore
  }
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

export function applyTheme(theme: AppTheme) {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent<AppTheme>(THEME_CHANGE_EVENT, { detail: theme }));
  }
}

export function subscribeThemeChange(listener: (theme: AppTheme) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<AppTheme>;
    listener(custom.detail === "light" ? "light" : "dark");
  };
  window.addEventListener(THEME_CHANGE_EVENT, handler);
  return () => window.removeEventListener(THEME_CHANGE_EVENT, handler);
}
