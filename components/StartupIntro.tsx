"use client";

import { useEffect, useState, type ReactNode } from "react";

const AUTH_AND_UTILITY_PATHS = [
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/confirm",
  "/auth",
];

const STARTUP_SEEN_KEY = "tracemind-startup-seen";

function markStartupSeen() {
  try {
    sessionStorage.setItem(STARTUP_SEEN_KEY, "1");
  } catch {
    // sessionStorage may be unavailable (private mode); the animation still
    // runs for this page load without persisting.
  }
}

function hasSeenStartup() {
  try {
    return sessionStorage.getItem(STARTUP_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export default function StartupIntro({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(true);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const pathname = window.location.pathname;
    const isUtilityPage = AUTH_AND_UTILITY_PATHS.some((path) =>
      pathname === path || pathname.startsWith(`${path}/`)
    );

    // Skip the intro on utility/auth pages and on every subsequent page load
    // within the same browser session (refresh, navigation, re-renders).
    if (isUtilityPage || hasSeenStartup()) {
      setVisible(false);
      setExiting(false);
      delete document.documentElement.dataset.tmSplash;
      document.documentElement.dataset.tmSplashSkip = "true";
      return;
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const exitAt = reducedMotion ? 80 : 1850;
    const removeAt = reducedMotion ? 180 : 2300;

    // Persist immediately so a refresh during the animation never replays it.
    markStartupSeen();

    setVisible(true);
    setExiting(false);
    delete document.documentElement.dataset.tmSplashSkip;
    document.documentElement.dataset.tmSplash = "active";

    const exitTimer = window.setTimeout(() => setExiting(true), exitAt);
    const removeTimer = window.setTimeout(() => {
      setVisible(false);
      setExiting(false);
      delete document.documentElement.dataset.tmSplash;
    }, removeAt);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(removeTimer);
    };
  }, []);

  return (
    <>
      {visible && (
        <div
          className="tm-startup-intro"
          data-exiting={exiting ? "true" : undefined}
          role="presentation"
          aria-label="TraceMind startup presentation"
        >
          <div className="tm-startup-aura" aria-hidden="true" />
          <div className="tm-startup-composition">
            <img
              className="tm-startup-logo"
              src="/tracemind-ai-head.webp"
              alt=""
              width={500}
              height={300}
              decoding="async"
              draggable={false}
            />
            <div className="tm-startup-wordmark" aria-label="TraceMind">
              <span>Trace</span><span>Mind</span>
            </div>
            <span className="tm-startup-subtitle">Capture • Organize • Remember</span>
            <span className="tm-startup-underline" aria-hidden="true" />
            <p className="tm-startup-quote">
              Never lose a thought, never forget a moment, find everything that matters.
            </p>
            <div className="tm-startup-dots" aria-hidden="true">
              <span /><span /><span />
            </div>
          </div>
        </div>
      )}
      <div className="tm-app-ready-stage">{children}</div>
    </>
  );
}
