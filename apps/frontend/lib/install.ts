"use client";
import React from "react";
import { isInstalledApp } from "./session";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// The browser offers installing only once, often before React has started, so a script in app/layout.tsx keeps the
// event in window.__installPrompt and announces it with "install-ready".
const w = () => window as unknown as { __installPrompt?: BeforeInstallPromptEvent | null; __installed?: boolean };

/** Which instructions fit this device when the browser has no install dialog of its own. */
export type InstallGuide = "ios" | "ios-other" | "in-app" | "android" | "desktop-chromium" | "desktop-safari" | "unsupported";

export function installGuide(): InstallGuide {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  // Pages opened inside a messenger cannot be installed: they have to be opened in the real browser first.
  if (/Instagram|FBAN|FBAV|Telegram|; wv\)/i.test(ua) || (ios && !/Safari\//.test(ua))) return "in-app";
  if (ios) return /CriOS|FxiOS|EdgiOS/.test(ua) ? "ios-other" : "ios";
  if (/Android/.test(ua)) return "android";
  if (/Edg\/|Chrome\//.test(ua)) return "desktop-chromium";
  if (/Macintosh/.test(ua) && /Safari\//.test(ua)) return "desktop-safari";
  return "unsupported";
}

/** `installed` hides the offer; `install()` opens the browser's own dialog, or returns "guide" when it has none. */
export function useInstall() {
  const [state, setState] = React.useState({ installed: true, canPrompt: false });
  React.useEffect(() => {
    const sync = () => setState({ installed: isInstalledApp() || !!w().__installed, canPrompt: !!w().__installPrompt });
    sync();
    window.addEventListener("install-ready", sync);
    return () => window.removeEventListener("install-ready", sync);
  }, []);
  const install = React.useCallback(async (): Promise<"accepted" | "dismissed" | "guide"> => {
    const e = w().__installPrompt;
    if (!e) return "guide";
    try {
      await e.prompt();
      const { outcome } = await e.userChoice;
      return outcome;
    } catch { return "guide"; } finally {
      w().__installPrompt = null; // the event works once
      window.dispatchEvent(new Event("install-ready"));
    }
  }, []);
  return { ...state, install };
}
