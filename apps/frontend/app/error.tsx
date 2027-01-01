'use client';

import { useEffect, useState } from 'react';
import { handleChunkError, handleClientError, isChunkLoadError } from '../lib/clientErrors';

const RETRY_KEY = 'render-error-retries';
const MAX_AUTO_RETRIES = 2;
const RETRY_WINDOW_MS = 15_000;

/**
 * Segment error boundary. A render crash is logged and shown as a toast, and the segment is
 * retried automatically (up to MAX_AUTO_RETRIES within RETRY_WINDOW_MS). Only when retries are
 * exhausted does it show a small inline notice instead of a full-page error.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [giveUp, setGiveUp] = useState(false);

  useEffect(() => {
    // Rendering again cannot bring a missing script back; the button below reloads the page instead.
    if (isChunkLoadError(error)) { handleChunkError(error, 'render'); setGiveUp(true); return; }
    handleClientError(error, 'render', error.digest);

    let attempts: number[] = [];
    try { attempts = JSON.parse(sessionStorage.getItem(RETRY_KEY) || '[]'); } catch { /* ignore */ }
    const recent = attempts.filter(t => Date.now() - t < RETRY_WINDOW_MS);
    if (recent.length < MAX_AUTO_RETRIES) {
      try { sessionStorage.setItem(RETRY_KEY, JSON.stringify([...recent, Date.now()])); } catch { /* ignore */ }
      reset();
    } else {
      setGiveUp(true);
    }
  }, [error, reset]);

  if (!giveUp) return null;

  return (
    <div className="flex justify-center p-6" dir="rtl">
      <div className="flex items-center gap-4 bg-theme-card border border-theme rounded-xl px-5 py-4 text-sm text-theme-secondary">
        <span>این بخش بارگذاری نشد.</span>
        <button
          onClick={() => { if (isChunkLoadError(error)) { window.location.reload(); return; } try { sessionStorage.removeItem(RETRY_KEY); } catch { /* ignore */ } reset(); }}
          className="btn-theme-primary px-4 py-2 text-xs"
        >
          تلاش مجدد
        </button>
      </div>
    </div>
  );
}
