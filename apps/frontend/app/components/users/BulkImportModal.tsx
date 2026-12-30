"use client";
import React from "react";
import { Upload } from "lucide-react";
import Modal from "../ui/Modal";
import { useToast } from "../ui/Toast";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";

export default function BulkImportModal({ onClose, onImported, departments }: { onClose: () => void; onImported: () => void; departments: Array<{ id: string; name: string }> }) {
  const toast = useToast();
  const [text, setText]         = React.useState("");
  const [preview, setPreview]   = React.useState<Array<Record<string, string>> | null>(null);
  const [headers, setHeaders]   = React.useState<string[] | null>(null);
  const [mapping, setMapping]   = React.useState<Record<string, string>>({});
  const [fileName, setFileName] = React.useState<string | null>(null);
  const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;

  function parseCSV(src: string) {
    const lines = src.split(/\r?\n/).filter(l => l.trim().length > 0);
    if (!lines.length) return { headers: [], rows: [] };
    const delim = lines[0].includes("\t") ? "\t" : ",";
    const parseLine = (line: string) => {
      const cols: string[] = []; let cur = ""; let inQ = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === '"') { if (inQ && line[i + 1] === '"') { cur += '"'; i++; } else inQ = !inQ; }
        else if (c === delim && !inQ) { cols.push(cur); cur = ""; }
        else cur += c;
      }
      cols.push(cur);
      return cols.map(c => c.trim());
    };
    const h = parseLine(lines[0]);
    const rows = lines.slice(1).map(line => { const c = parseLine(line); const o: Record<string, string> = {}; h.forEach((k, i) => { o[k] = c[i] ?? ""; }); return o; });
    return { headers: h, rows };
  }

  function process(src: string) {
    setText(src);
    const { headers: h, rows } = parseCSV(src);
    setHeaders(h); setPreview(rows);
    if (h.length && !Object.keys(mapping).length) {
      const map: Record<string, string> = {};
      for (const hdr of h) {
        const l = hdr.toLowerCase();
        if (!map.phone      && (l.includes("phone")  || l.includes("تلفن") || l.includes("موبایل")))    map.phone = hdr;
        if (!map.firstName  && (l.includes("first")  || l === "نام"))                                     map.firstName = hdr;
        if (!map.lastName   && (l.includes("last")   || l.includes("خانوادگی")))                          map.lastName = hdr;
        if (!map.role       && (l === "role"          || l.includes("نقش")))                               map.role = hdr;
        if (!map.departmentId && (l.includes("department") || l.includes("دپارتمان")))                    map.departmentId = hdr;
        if (!map.password   && l.includes("pass"))                                                         map.password = hdr;
        if (!map.email      && l.includes("email"))                                                        map.email = hdr;
      }
      setMapping(map);
    }
  }

  async function importNow() {
    if (!preview?.length) { toast.warning("هیچ داده‌ای وجود ندارد"); return; }
    const users = preview.map(r => ({
      phone:        mapping.phone        ? r[mapping.phone]        : r.phone,
      email:        mapping.email        ? r[mapping.email]        : r.email,
      firstName:    mapping.firstName    ? r[mapping.firstName]    : r.firstName,
      lastName:     mapping.lastName     ? r[mapping.lastName]     : r.lastName,
      role:         mapping.role         ? r[mapping.role]         : "USER",
      departmentId: mapping.departmentId ? r[mapping.departmentId] : r.departmentId,
      password:     mapping.password     ? r[mapping.password]     : r.password,
    }));
    try {
      const res = await fetch(`${API}/users/bulk`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ users }) });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      toast.success(`وارد شده: ${data.imported} | خطاها: ${data.errors?.length || 0}`);
      onImported();
    } catch (err: any) { toast.error("خطا: " + (err?.message || String(err))); }
  }

  return (
    <Modal open onClose={onClose} title="وارد کردن دسته‌ای کاربران (CSV)" size="xl"
      footer={<><button onClick={onClose} className="text-sm btn-theme-secondary">انصراف</button><button onClick={importNow} disabled={!preview?.length} className="gap-1.5 disabled:opacity-50 text-sm btn-theme-primary"><Upload className="w-4 h-4" />وارد کن</button></>}
    >
      <div className="space-y-4">
        <div className="gap-4 grid grid-cols-2">
          <div>
            <label className="block mb-1.5 font-medium text-theme-secondary text-xs">آپلود فایل CSV</label>
            <label className="flex flex-col justify-center items-center hover:bg-theme-hover p-6 border-2 border-theme border-dashed rounded-xl transition-colors cursor-pointer">
              <Upload className="mb-2 w-6 h-6 text-theme-muted" />
              <span className="text-theme-muted text-xs">{fileName || "کلیک کنید یا بکشید"}</span>
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (!f) return; setFileName(f.name); f.text().then(process); }} />
            </label>
          </div>
          <div>
            <label className="block mb-1.5 font-medium text-theme-secondary text-xs">یا متن CSV پیست کنید</label>
            <textarea rows={8} value={text} onChange={e => process(e.target.value)} className="font-mono text-xs resize-none input-theme" placeholder="firstName,lastName,phone,role" dir="ltr" />
          </div>
        </div>
        {headers && headers.length > 0 && (
          <div className="bg-theme-secondary p-4 border border-theme rounded-xl">
            <div className="mb-2 font-medium text-theme-primary text-xs">نقشه‌بندی ستون‌ها</div>
            <div className="gap-2 grid grid-cols-2">
              {["phone","firstName","lastName","role","departmentId","password","email"].map(field => (
                <label key={field} className="flex items-center gap-2 text-xs">
                  <span className="w-24 text-theme-secondary text-right">{field}</span>
                  <select className="flex-1 py-1 text-xs select-theme" value={mapping[field] || ""} onChange={e => setMapping(m => ({ ...m, [field]: e.target.value }))}>
                    <option value="">-- انتخاب --</option>
                    {headers.map(h => <option key={h} value={h}>{h}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </div>
        )}
        {preview && preview.length > 0 && (
          <div>
            <div className="mb-1.5 font-medium text-theme-secondary text-xs">پیش‌نمایش ({preview.length} ردیف)</div>
            <div className="table-theme-container max-h-40 overflow-auto">
              <table className="table-theme text-xs">
                <thead><tr>{Object.keys(preview[0]).slice(0, 6).map(h => <th key={h}>{h}</th>)}</tr></thead>
                <tbody>{preview.slice(0, 8).map((r, i) => <tr key={i}>{Object.values(r).slice(0, 6).map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
