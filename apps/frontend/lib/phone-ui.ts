"use client";
import React from "react";

/** Same breakpoint as Tailwind's `md:`; below it the dashboard uses the app-like phone layout. */
const QUERY = "(max-width: 767px)";
const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
export const isPhone = () => typeof window !== "undefined" && window.matchMedia(QUERY).matches;
export function useIsPhone(): boolean {
  return React.useSyncExternalStore(subscribe, isPhone, () => false);
}

/**
 * Lets the "+" sheet open a form on another page. `run` is called when the page is opened with ?new=<name>,
 * or right away when the page is already on screen.
 */
export function useQuickAction(name: string, run: () => void) {
  const ref = React.useRef(run);
  ref.current = run;
  React.useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("new") === name) {
      url.searchParams.delete("new");
      window.history.replaceState(null, "", url.pathname + url.search);
      ref.current();
    }
    const h = (e: Event) => { if ((e as CustomEvent).detail === name) ref.current(); };
    window.addEventListener("quick-action", h);
    return () => window.removeEventListener("quick-action", h);
  }, [name]);
}
export const fireQuickAction = (name: string) => window.dispatchEvent(new CustomEvent("quick-action", { detail: name }));

/** Hides the app header and bottom bar while a full-screen view (an open conversation) is shown on a phone. */
export function useImmersive(on: boolean) {
  React.useEffect(() => {
    if (!on) return;
    document.body.dataset.immersive = "1";
    return () => { delete document.body.dataset.immersive; };
  }, [on]);
}

/** While `on`, the phone's back button/gesture calls `close` instead of leaving the page. Returns a "back" for on-screen buttons. */
export function useBackToClose(on: boolean, close: () => void): () => void {
  const ref = React.useRef(close);
  ref.current = close;
  React.useEffect(() => {
    if (!on || !isPhone()) return;
    if (!window.history.state?.overlay) window.history.pushState({ ...window.history.state, overlay: true }, "");
    const pop = () => { if (!window.history.state?.overlay) ref.current(); };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [on]);
  return React.useCallback(() => {
    // Close first, then drop the history entry added above: the button must work even if the browser is slow to
    // go back or sends no popstate.
    ref.current();
    if (window.history.state?.overlay) window.history.back();
  }, []);
}
