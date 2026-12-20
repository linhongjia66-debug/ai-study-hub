"use client";

import { useEffect, useRef, useState } from "react";
import { readStoredTheme } from "@/lib/theme";

const SPLASH_SEEN_KEY = "xidian_dot_splash_seen_v1";
const SPLASH_DURATION_MS = 1420;
const SPLASH_SKIP_FADE_MS = 180;

type SplashPhase = "idle" | "playing" | "exiting" | "done";

export function SplashIntro() {
  const [phase, setPhase] = useState<SplashPhase>("idle");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearPendingFlag = () => {
      delete document.documentElement.dataset.splashPending;
    };

    // 确保在任意入口首帧即对齐用户保存的深浅主题
    const storedTheme = readStoredTheme();
    document.documentElement.dataset.theme = storedTheme;

    const params = new URLSearchParams(window.location.search);
    const forceReplay = params.get("splash") === "1";
    const isSwitchMode = params.get("switch") === "1";

    if (isSwitchMode && !forceReplay) {
      clearPendingFlag();
      setPhase("done");
      return;
    }

    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion && !forceReplay) {
      clearPendingFlag();
      setPhase("done");
      return;
    }

    let alreadySeen = false;
    try {
      alreadySeen = window.sessionStorage.getItem(SPLASH_SEEN_KEY) === "1";
    } catch {
      alreadySeen = false;
    }

    if (alreadySeen && !forceReplay) {
      clearPendingFlag();
      setPhase("done");
      return;
    }

    try {
      window.sessionStorage.setItem(SPLASH_SEEN_KEY, "1");
    } catch {
      // ignore storage errors in private browsing
    }

    setPhase("playing");
    clearPendingFlag();

    timerRef.current = window.setTimeout(() => {
      setPhase("done");
    }, SPLASH_DURATION_MS);

    return () => {
      clearPendingFlag();
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  function handleSkipNow() {
    if (phase !== "playing") return;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPhase("exiting");
    timerRef.current = window.setTimeout(() => {
      setPhase("done");
    }, SPLASH_SKIP_FADE_MS);
  }

  if (phase === "done") return null;

  return (
    <div
      className={`splash-intro-overlay ${
        phase === "playing"
          ? "is-playing"
          : phase === "exiting"
            ? "is-exiting"
            : "is-idle"
      }`}
      role="presentation"
      onClick={handleSkipNow}
    >
      <div className="splash-intro-glow" aria-hidden="true" />
      {phase !== "idle" && (
        <div className="splash-beam-wrap">
          <div className="splash-beam-sweep" aria-hidden="true" />
          <div className="splash-beam-title">
            <span>析点</span>
            <span className="splash-beam-dot" aria-hidden="true">
              ·
            </span>
            <span className="splash-beam-en">Dot</span>
          </div>
          <div className="splash-beam-sub">错题，至此为止</div>
        </div>
      )}
    </div>
  );
}
