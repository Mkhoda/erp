import type { Metadata, Viewport } from "next";
import "@/styles/global.css";
import React from "react";
import { DEFAULT_SYSTEM_NAME } from "../lib/branding";
import { ToastProvider } from "./components/ui/Toast";
import GlobalErrorReporter from "./components/GlobalErrorReporter";
import UpdatePrompt from "./components/UpdatePrompt";

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f9f4' },
    { media: '(prefers-color-scheme: dark)', color: '#141818' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover', // the phone layout pads for the notch and home indicator itself
  interactiveWidget: 'resizes-content', // the on-screen keyboard shrinks the page, so bottom sheets stay above it
};

// Server-side read of the configurable org name, used for the SSR-rendered
// <title>/<meta> tags. Guarded with try/catch + a short revalidate window —
// the backend isn't reachable yet during `next build`, so this must never
// throw (falls back to the hardcoded default).
async function fetchOrgName(): Promise<string> {
  const API = process.env.NEXT_PUBLIC_API_URL || '/api';
  const url = API.startsWith('http') ? `${API}/branding` : `http://localhost:3001/api/branding`;
  try {
    const res = await fetch(url, { next: { revalidate: 60 }, signal: AbortSignal.timeout(3000) });
    if (res.ok) {
      const data = await res.json();
      const name = (data?.name || '').toString().trim();
      if (name) return name;
    }
  } catch {
    // backend unreachable (e.g. at build time) — use the default
  }
  return DEFAULT_SYSTEM_NAME;
}

export async function generateMetadata(): Promise<Metadata> {
  const name = await fetchOrgName();
  return {
    title: {
      template: `%s | ${name}`,
      default: name,
    },
    description: `سیستم برنامه‌ریزی و مدیریت ارزش (${name})`,
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'),
    manifest: '/manifest.json',
    appleWebApp: {
      capable: true,
      statusBarStyle: 'default',
      title: name,
    },
    icons: {
      icon: [
        { url: '/favicon.ico', sizes: '48x48' },
        { url: '/icons/icon-32.png', sizes: '32x32', type: 'image/png' },
        { url: '/favicon.svg', type: 'image/svg+xml' },
      ],
      apple: '/apple-touch-icon.png',
    },
  };
}

const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;

// Keeps the browser's one-time install offer for lib/install.ts (it can arrive before React has started).
const INSTALL_SCRIPT = `addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__installPrompt=e;dispatchEvent(new Event("install-ready"))});addEventListener("appinstalled",function(){window.__installPrompt=null;window.__installed=true;dispatchEvent(new Event("install-ready"))})`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <head>
        <link rel="stylesheet" href="/css/fontiran.css" />
        <script dangerouslySetInnerHTML={{ __html: INSTALL_SCRIPT }} />
      </head>
      <body className="bg-theme-secondary text-theme-primary antialiased">
        {/* One toast host for the whole app: errors anywhere (incl. error boundaries) show here */}
        <ToastProvider>
          <GlobalErrorReporter />
          <UpdatePrompt />
          {children}
        </ToastProvider>
      </body>
    </html>
  );
}
