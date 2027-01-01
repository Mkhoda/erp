"use client";
import { useEffect } from "react";
import { handleChunkError, handleClientError, isChunkLoadError, purgeLegacyServiceWorkers, registerAppWorker } from "../../lib/clientErrors";

/**
 * Mounted once in the root layout. Catches errors that no error boundary sees
 * (failed async work, event handlers, stale chunks) and reports them as toasts + logs.
 */
export default function GlobalErrorReporter() {
  useEffect(() => {
    purgeLegacyServiceWorkers().then(registerAppWorker);

    const onError = (e: ErrorEvent) => {
      // Harmless browser noise, not an application failure
      if (/ResizeObserver loop/i.test(e.message)) return;
      if (isChunkLoadError(e.error ?? e.message)) { handleChunkError(e.error ?? e.message, "window"); return; }
      handleClientError(e.error ?? e.message, "window");
    };

    const onRejection = (e: PromiseRejectionEvent) => {
      const reason = e.reason;
      if (reason?.name === "AbortError") return; // user-cancelled request
      if (isChunkLoadError(reason)) { handleChunkError(reason, "promise"); return; }
      handleClientError(reason, "promise");
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
