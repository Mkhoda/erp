'use client';

import { useEffect, useState } from 'react';
import { getSystemName } from '../../lib/branding';
import { useInstall } from '../../lib/install';

const DISMISS_KEY = 'install.dismissedAt';

/** Install offer on the public pages, when the browser can install right away. The sign-in page has its own button. */
export default function PWAInstaller() {
  const { installed, canPrompt, install } = useInstall();
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => { setDismissed(Date.now() - +(localStorage.getItem(DISMISS_KEY) || 0) < 14 * 86_400_000); }, []);

  if (installed || !canPrompt || dismissed) return null;
  const later = () => { localStorage.setItem(DISMISS_KEY, String(Date.now())); setDismissed(true); };

  return (
    <div className="right-4 bottom-4 left-4 z-50 fixed flex justify-between items-center bg-brand-600 shadow-lg p-4 rounded-lg text-white">
      <div className="flex-1">
        <h3 className="font-bold text-sm">نصب اپلیکیشن</h3>
        <p className="opacity-90 text-xs">{getSystemName()} را روی دستگاه خود نصب کنید</p>
      </div>
      <div className="flex gap-2">
        <button onClick={later} className="bg-transparent hover:bg-white/10 px-3 py-1 border border-white/30 rounded text-xs">بعداً</button>
        <button onClick={() => install()} className="bg-theme-card hover:bg-theme-hover px-3 py-1 rounded font-medium text-brand-600 text-xs">نصب</button>
      </div>
    </div>
  );
}
