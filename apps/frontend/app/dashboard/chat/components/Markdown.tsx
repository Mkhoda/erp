"use client";
import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, Download } from "lucide-react";
import { API, authHeaders } from "../lib";

/** A file or image the assistant made (the server stores it for the owner; the download needs the login token). */
function ArtifactCard({ raw }: { raw: string }) {
  const a = React.useMemo(() => { try { return JSON.parse(raw); } catch { return null; } }, [raw]);
  const [preview, setPreview] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  const url = a ? `${API}/chat-history/artifacts/${encodeURIComponent(a.id)}?name=${encodeURIComponent(a.name)}` : "";
  React.useEffect(() => {
    if (!a || a.kind !== "image") return;
    let objectUrl: string | null = null; let alive = true;
    fetch(url, { headers: authHeaders() }).then(r => (r.ok ? r.blob() : Promise.reject())).then(b => { if (alive) { objectUrl = URL.createObjectURL(b); setPreview(objectUrl); } }).catch(() => {});
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a?.id]);
  if (!a) return <CodeBlock lang="" code={raw} />;
  const download = async () => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(url, { headers: authHeaders() });
      if (!r.ok) throw new Error(String(r.status));
      const u = URL.createObjectURL(await r.blob());
      const el = document.createElement("a");
      el.href = u; el.download = a.name; document.body.appendChild(el); el.click(); el.remove();
      setTimeout(() => URL.revokeObjectURL(u), 2000);
    } catch { setErr("دانلود ناموفق بود، دوباره تلاش کنید."); } finally { setBusy(false); }
  };
  const kb = a.size ? (a.size / 1024 < 1024 ? `${Math.max(1, Math.round(a.size / 1024))} کیلوبایت` : `${(a.size / 1048576).toFixed(1)} مگابایت`) : "";
  return (
    <div className="my-3 rounded-xl border border-theme bg-theme-card p-3 text-right" dir="rtl">
      {a.kind === "image" && (preview
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={preview} alt={a.name} className="max-h-96 rounded-lg mb-3 mx-auto" />
        : <div className="h-40 rounded-lg bg-theme-hover animate-pulse mb-3" />)}
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium text-theme-primary truncate" dir="auto">{a.name}</div>
          <div className="text-[11px] text-theme-muted">{kb}</div>
        </div>
        <button onClick={download} disabled={busy} className="btn-theme-primary flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs disabled:opacity-50">
          <Download className="w-3.5 h-3.5" /> {busy ? "در حال آماده‌سازی…" : "دانلود"}
        </button>
      </div>
      {err && <div className="mt-2 text-xs text-red-500">{err}</div>}
    </div>
  );
}

const EXT: Record<string, string> = { html: "html", htm: "html", svg: "svg", css: "css", js: "js", javascript: "js", ts: "ts", typescript: "ts", json: "json", md: "md", markdown: "md", csv: "csv", xml: "xml", sql: "sql", python: "py", py: "py", txt: "txt", text: "txt" };

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [done, setDone] = React.useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* */ }
  };
  // Download the block as a file (the name extension follows the language, e.g. html → .html).
  const download = () => {
    const ext = EXT[(lang || "").toLowerCase()] || "txt";
    const url = URL.createObjectURL(new Blob([code], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `output-${Date.now()}.${ext}`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="my-3 rounded-xl overflow-hidden border border-slate-700/60 bg-slate-900 text-left" dir="ltr">
      <div className="flex items-center justify-between px-3 py-1.5 bg-slate-800/80 text-[11px] text-slate-300">
        <span className="font-mono">{lang || "code"}</span>
        <div className="flex items-center gap-3">
          <button onClick={download} className="flex items-center gap-1 hover:text-white transition-colors"><Download className="w-3 h-3" /> دانلود</button>
          <button onClick={copy} className="flex items-center gap-1 hover:text-white transition-colors">
            {done ? <><Check className="w-3 h-3 text-green-400" /> کپی شد</> : <><Copy className="w-3 h-3" /> کپی</>}
          </button>
        </div>
      </div>
      <pre className="p-3 text-[12.5px] leading-relaxed overflow-x-auto text-slate-100 font-mono"><code>{code}</code></pre>
    </div>
  );
}

/** Safe Markdown (raw HTML is never rendered). Links open in a new tab; only http(s)/mailto/tel are kept. */
function MarkdownImpl({ text }: { text: string }) {
  return (
    <div className="text-sm leading-7 break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(u) => (/^(https?:|mailto:|tel:|#)/i.test(u) ? u : "")}
        components={{
          a: ({ children, href }) => <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-brand-500 hover:underline break-all">{children}</a>,
          p: ({ children }) => <p className="my-1.5 first:mt-0 last:mb-0">{children}</p>,
          ul: ({ children }) => <ul className="list-disc ps-5 my-2 space-y-0.5">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal ps-5 my-2 space-y-0.5">{children}</ol>,
          h1: ({ children }) => <h1 className="text-lg font-bold mt-4 mb-2">{children}</h1>,
          h2: ({ children }) => <h2 className="text-base font-bold mt-3 mb-1.5">{children}</h2>,
          h3: ({ children }) => <h3 className="text-sm font-bold mt-3 mb-1">{children}</h3>,
          blockquote: ({ children }) => <blockquote className="border-s-4 border-brand-400/60 ps-3 my-2 text-theme-secondary">{children}</blockquote>,
          hr: () => <hr className="my-3 border-theme" />,
          table: ({ children }) => <div className="my-3 overflow-x-auto rounded-lg border border-theme"><table className="w-full text-xs">{children}</table></div>,
          th: ({ children }) => <th className="bg-theme-hover px-3 py-1.5 text-start font-semibold border-b border-theme">{children}</th>,
          td: ({ children }) => <td className="px-3 py-1.5 border-b border-theme/60">{children}</td>,
          img: () => null,
          code: ({ className, children }) => {
            const lang = /language-(\w+)/.exec(className || "")?.[1];
            const code = String(children).replace(/\n$/, "");
            if (lang === "artifact") return <ArtifactCard raw={code} />;
            if (!lang && !code.includes("\n")) return <code className="bg-black/10 dark:bg-white/10 rounded px-1 py-0.5 text-[0.85em] font-mono" dir="ltr">{code}</code>;
            return <CodeBlock lang={lang || ""} code={code} />;
          },
          pre: ({ children }) => <>{children}</>,
        }}
      >{text}</ReactMarkdown>
    </div>
  );
}
export const Markdown = React.memo(MarkdownImpl);
