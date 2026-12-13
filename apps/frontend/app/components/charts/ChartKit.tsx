"use client";
// Shared chart building blocks (management dashboard, work-log person dashboard, printable reports).
// Palette: the validated reference palette in fixed slot order, separate light/dark steps
// (light slots 3-5 are under 3:1 contrast, so every ChartCard offers a table view as relief).
import React from "react";
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Treemap, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";
import { Table2, BarChart3, PieChart as PieIcon, Box, Hexagon, LayoutGrid, Maximize2, Search } from "lucide-react";
import Modal from "../ui/Modal";

export const toFa = (s: string) => s.replace(/[0-9]/g, d => "۰۱۲۳۴۵۶۷۸۹"[+d]);
export const faNum = (n: number) => (n ?? 0).toLocaleString("fa-IR");
export const hrs = (min: number) => Math.round((min || 0) / 6) / 10; // minutes → hours, 1 decimal
export const fmtH = (min: number) => `${faNum(hrs(min))} ساعت`;
export const money = (n: number) => `${faNum(Math.round(n || 0))} تومان`;
export const pct = (a: number, b: number) => (b ? `${faNum(Math.round((a / b) * 100))}٪` : "—");
export const faDay = (iso: string) => toFa(new Date(iso + "T00:00:00Z").toLocaleDateString("en-US-u-ca-persian", { day: "numeric", timeZone: "UTC" }));

// ── Chart palette (validated reference palette, fixed slot order, light + dark steps) ──
export const SERIES_LIGHT = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4"];
export const SERIES_DARK = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181"];
export const INK = {
  light: { grid: "#e1e0d9", axis: "#c3c2b7", muted: "#898781", text: "#52514e", surface: "#fcfcfb" },
  dark: { grid: "#2c2c2a", axis: "#383835", muted: "#898781", text: "#c3c2b7", surface: "#1a1a19" },
};
export function useIsDark() {
  const [dark, setDark] = React.useState(false);
  React.useEffect(() => {
    const check = () => setDark(document.documentElement.classList.contains("dark"));
    check();
    const obs = new MutationObserver(check);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return dark;
}
export function useChartTheme() {
  const dark = useIsDark();
  return { series: dark ? SERIES_DARK : SERIES_LIGHT, ink: dark ? INK.dark : INK.light };
}

// Bar shapes with explicit corner rounding. recharts mirrors `radius` for negative widths (our reversed RTL
// axes), which left the rounded end on the baseline instead of the tip — so the path is drawn by hand.
function TipLeftBar({ x, y, width, height, fill }: any) {
  const w = Math.abs(width), h = Math.abs(height);
  if (!(w > 0) || !(h > 0)) return null;
  const x0 = Math.min(x, x + width), r = Math.min(4, w / 2, h / 2);
  return <path d={`M${x0 + w},${y} H${x0 + r} Q${x0},${y} ${x0},${y + r} V${y + h - r} Q${x0},${y + h} ${x0 + r},${y + h} H${x0 + w} Z`} fill={fill} />;
}
// Stacked column segment: only the topmost visible segment of a day gets rounded top corners.
function StackSeg({ x, y, width, height, fill, stroke, strokeWidth, round }: any) {
  const w = Math.abs(width), h = Math.abs(height);
  if (!(w > 0) || !(h > 0)) return null;
  const r = round ? Math.min(4, w / 2, h) : 0;
  return <path d={`M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />;
}

// ═════════════════════════════ Building blocks ═════════════════════════════

export function Tile({ label, value, sub, icon: Icon }: { label: string; value: string; sub?: string; icon?: any }) {
  return (
    <div className="bg-theme-card border border-theme rounded-2xl px-4 py-3">
      <div className="flex items-center gap-1.5 text-xs text-theme-muted">{Icon && <Icon className="w-3.5 h-3.5" />}{label}</div>
      <div className="mt-1 text-2xl font-extrabold text-theme-primary">{value}</div>
      {sub && <div className="text-[11px] text-theme-muted mt-0.5">{sub}</div>}
    </div>
  );
}

// Every chart has a table view (relief for light-mode series below 3:1, and for exact values).
export function ChartCard({ title, subtitle, table, children, className = "" }: {
  title: string; subtitle?: string; className?: string;
  table: { head: string[]; rows: (string | number)[][] }; children: React.ReactNode;
}) {
  const [asTable, setAsTable] = React.useState(false);
  const [detail, setDetail] = React.useState<{ focus?: string } | null>(null);
  return (
    <DetailCtx.Provider value={(focus?: string) => setDetail({ focus })}>
    <div className={`bg-theme-card border border-theme rounded-xl p-3 ${className}`}>
      <div className="flex items-start justify-between gap-2 mb-2">
        <div>
          <div className="text-sm font-semibold text-theme-primary">{title}</div>
          {subtitle && <div className="text-[11px] text-theme-muted">{subtitle}</div>}
        </div>
        <div className="flex items-center">
          <button onClick={() => setDetail({})} title="نمایش همه‌ی داده‌ها" className="p-1.5 rounded-lg text-theme-muted hover:bg-theme-hover"><Maximize2 className="w-4 h-4" /></button>
          <button onClick={() => setAsTable(v => !v)} title={asTable ? "نمایش نمودار" : "نمایش جدول"} className="p-1.5 rounded-lg text-theme-muted hover:bg-theme-hover">
            {asTable ? <BarChart3 className="w-4 h-4" /> : <Table2 className="w-4 h-4" />}
          </button>
        </div>
      </div>
      {table.rows.length === 0 ? (
        <div className="h-40 flex items-center justify-center text-xs text-theme-muted">داده‌ای وجود ندارد</div>
      ) : asTable ? (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-theme-muted border-b border-theme">{table.head.map(h => <th key={h} className="text-right py-1.5 px-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{table.rows.map((r, i) => (
              <tr key={i} className="border-b border-theme/40">{r.map((c, j) => <td key={j} className="py-1.5 px-2 text-theme-secondary">{typeof c === "number" ? faNum(c) : c}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      ) : children}
    </div>
    <Modal open={!!detail} onClose={() => setDetail(null)} title={title} subtitle={subtitle} size="xl">
      {detail && <FullTable head={table.head} rows={table.rows} focus={detail.focus} />}
    </Modal>
    </DetailCtx.Provider>
  );
}

export function TooltipBox({ active, payload, label, fmt, labelFmt }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div dir="rtl" className="bg-theme-card border border-theme rounded-lg shadow-lg px-3 py-2 text-xs">
      {label != null && <div className="text-theme-primary font-medium mb-1">{labelFmt ? labelFmt(label) : label}</div>}
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex items-center gap-1.5 text-theme-secondary">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ background: p.color }} />
          <span>{p.name}:</span><span className="text-theme-primary font-medium">{fmt ? fmt(p.value) : faNum(p.value)}</span>
        </div>
      ))}
    </div>
  );
}

// ── Extra palette so charts with many categories (donut, treemap, 3D pie) stay distinguishable ──
const EXTRA = ["#7a5ad6", "#14a3b8", "#9aa23a", "#c2554f", "#5b7083"];
const colorAt = (series: string[], i: number) => (i < series.length ? series[i] : EXTRA[(i - series.length) % EXTRA.length]);

// Click on any chart element opens the card's full-data modal (ChartCard provides this).
const DetailCtx = React.createContext<((focus?: string) => void) | null>(null);
export const useChartDetail = () => React.useContext(DetailCtx);

// Render-prop access to the card's detail modal for custom charts built directly with recharts.
export function WithDetail({ children }: { children: (open: ((focus?: string) => void) | null) => React.ReactNode }) {
  return <>{children(useChartDetail())}</>;
}

export type Kind = "bar" | "donut" | "pie3d" | "radar" | "tree";
const KINDS: Array<[Kind, string, any]> = [["bar", "میله‌ای", BarChart3], ["donut", "دونات", PieIcon], ["pie3d", "پای سه‌بعدی", Box], ["radar", "راداری", Hexagon], ["tree", "نقشه درختی", LayoutGrid]];

function LegendList({ data, series, fmt, onPick }: { data: { name: string; value: number }[]; series: string[]; fmt?: (v: number) => string; onPick?: (n: string) => void }) {
  const total = data.reduce((s, x) => s + x.value, 0) || 1;
  return (
    <ul className="flex-1 min-w-0 max-h-52 overflow-auto space-y-1 text-xs" dir="rtl">
      {data.map((d, i) => (
        <li key={d.name} onClick={() => onPick?.(d.name)} className="flex items-center gap-2 cursor-pointer hover:bg-theme-hover rounded px-1 py-0.5">
          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: colorAt(series, i) }} />
          <span className="truncate text-theme-secondary">{d.name}</span>
          <span className="mr-auto text-theme-primary font-medium whitespace-nowrap">{fmt ? fmt(d.value) : faNum(d.value)} <span className="text-theme-muted font-normal">({faNum(Math.round((d.value / total) * 100))}٪)</span></span>
        </li>
      ))}
    </ul>
  );
}

function Donut({ data, series, fmt, onPick }: { data: { name: string; value: number }[]; series: string[]; fmt?: (v: number) => string; onPick?: (n: string) => void }) {
  return (
    <div className="flex items-center gap-3" dir="ltr">
      <div style={{ width: 190, height: 190 }} className="shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="92%" paddingAngle={1} stroke="none" onClick={(d: any) => onPick?.(d?.name)} style={{ cursor: "pointer" }}>
              {data.map((_, i) => <Cell key={i} fill={colorAt(series, i)} />)}
            </Pie>
            <Tooltip content={<TooltipBox fmt={fmt} />} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <LegendList data={data} series={series} fmt={fmt} onPick={onPick} />
    </div>
  );
}

// Pseudo-3D pie: a tilted ellipse with an extruded front wall, drawn as plain SVG (no WebGL needed).
function Pie3D({ data, series, fmt, onPick }: { data: { name: string; value: number }[]; series: string[]; fmt?: (v: number) => string; onPick?: (n: string) => void }) {
  const [hot, setHot] = React.useState<number | null>(null);
  const total = data.reduce((s, x) => s + x.value, 0);
  if (!(total > 0)) return null;
  const cx = 110, cy = 82, rx = 96, ry = 48, depth = 24;
  const P = (t: number, dy = 0) => `${(cx + rx * Math.cos(t)).toFixed(2)},${(cy + ry * Math.sin(t) + dy).toFixed(2)}`;
  let t = -Math.PI / 2;
  const slices = data.filter(d => d.value > 0).map((d, i) => { const span = Math.min((d.value / total) * Math.PI * 2, Math.PI * 2 - 0.002); const s = { d, i, t0: t, t1: t + span }; t += (d.value / total) * Math.PI * 2; return s; });
  // Only the part of a slice facing the viewer (angle 0..π, i.e. below the centre) shows a wall.
  const wall = (t0: number, t1: number) => { const a = Math.max(t0, 0), b = Math.min(t1, Math.PI); return b > a ? `M${P(a)} A${rx},${ry} 0 0 1 ${P(b)} L${P(b, depth)} A${rx},${ry} 0 0 0 ${P(a, depth)} Z` : null; };
  return (
    <div className="flex items-center gap-3" dir="ltr">
      <svg viewBox="0 0 220 175" style={{ width: 230, height: 182 }} className="shrink-0">
        <ellipse cx={cx} cy={cy + depth + 6} rx={rx} ry={ry * 0.9} fill="#000" opacity={0.12} />
        {slices.map(({ d, i, t0, t1 }) => { const w = wall(t0, t1); return w ? <path key={"w" + i} d={w} fill={colorAt(series, i)} style={{ filter: "brightness(0.68)" }} /> : null; })}
        {slices.map(({ d, i, t0, t1 }) => {
          const mid = (t0 + t1) / 2, lift = hot === i ? 5 : 0;
          const path = `M${cx},${cy} L${P(t0)} A${rx},${ry} 0 ${t1 - t0 > Math.PI ? 1 : 0} 1 ${P(t1)} Z`;
          const pctv = Math.round((d.value / total) * 100);
          return (
            <g key={"t" + i} transform={`translate(${Math.cos(mid) * lift},${Math.sin(mid) * lift * 0.5 - lift * 0.4})`} style={{ cursor: "pointer" }}
              onMouseEnter={() => setHot(i)} onMouseLeave={() => setHot(null)} onClick={() => onPick?.(d.name)}>
              <title>{`${d.name}: ${fmt ? fmt(d.value) : faNum(d.value)}`}</title>
              <path d={path} fill={colorAt(series, i)} stroke="#fff" strokeOpacity={0.55} strokeWidth={1} />
              {pctv >= 7 && <text x={cx + rx * 0.6 * Math.cos(mid)} y={cy + ry * 0.6 * Math.sin(mid) + 3} fontSize={10} fill="#fff" textAnchor="middle" fontWeight={700}>{toFa(String(pctv))}٪</text>}
            </g>
          );
        })}
      </svg>
      <LegendList data={data} series={series} fmt={fmt} onPick={onPick} />
    </div>
  );
}

function TreeCell(p: any) {
  const { x, y, width, height, index, name, series } = p;
  if (width < 4 || height < 4) return null;
  return (
    <g style={{ cursor: "pointer" }}>
      <rect x={x} y={y} width={width} height={height} rx={6} fill={colorAt(series, index ?? 0)} stroke="#fff" strokeOpacity={0.5} strokeWidth={2} />
      {width > 54 && height > 22 && <text x={x + width / 2} y={y + height / 2 + 4} textAnchor="middle" fontSize={11} fill="#fff" fontWeight={600}>{String(name).slice(0, Math.max(3, Math.floor(width / 7)))}</text>}
    </g>
  );
}

// Ranked single-series chart. Switchable between bars, donut, 3D pie, radar and treemap; a click on any
// element opens the surrounding ChartCard's full-data modal.
export function HBars({ data, valueLabel, fmt, limit = 10, kind: initialKind = "bar" }: { data: { name: string; value: number }[]; valueLabel: string; fmt?: (v: number) => string; limit?: number; kind?: Kind }) {
  const { series, ink } = useChartTheme();
  const open = useChartDetail();
  const [kind, setKind] = React.useState<Kind>(initialKind);
  const sorted = [...data].sort((a, b) => b.value - a.value);
  const top = sorted.slice(0, limit);
  if (sorted.length > limit) top.push({ name: "سایر", value: sorted.slice(limit).reduce((s, x) => s + x.value, 0) });
  const h = Math.max(120, top.length * 30 + 30);
  const pick = (n?: string) => open?.(n === "سایر" ? undefined : n);
  const eff: Kind = kind === "radar" && top.length < 3 ? "bar" : kind;
  const switcher = top.length >= 2 && (
    <div className="flex justify-end gap-0.5 mb-1" dir="ltr">
      {KINDS.map(([k, label, Icon]) => (
        <button key={k} type="button" title={label} onClick={() => setKind(k)} className={`p-1 rounded-md ${kind === k ? "bg-theme-secondary text-theme-primary" : "text-theme-muted hover:bg-theme-hover"}`}><Icon className="w-3.5 h-3.5" /></button>
      ))}
    </div>
  );
  return (
    <div>
      {switcher}
      {eff === "donut" ? <Donut data={top} series={series} fmt={fmt} onPick={pick} />
        : eff === "pie3d" ? <Pie3D data={top} series={series} fmt={fmt} onPick={pick} />
        : eff === "radar" ? (
          <div dir="ltr" style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={top} outerRadius="68%">
                <PolarGrid stroke={ink.grid} />
                <PolarAngleAxis dataKey="name" tick={{ fill: ink.text, fontSize: 10 }} />
                <PolarRadiusAxis tick={{ fill: ink.muted, fontSize: 9 }} tickFormatter={v => faNum(v)} axisLine={false} />
                <Tooltip content={<TooltipBox fmt={fmt} />} />
                <Radar dataKey="value" name={valueLabel} stroke={series[0]} fill={series[0]} fillOpacity={0.35} onClick={() => pick()} style={{ cursor: "pointer" }} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        ) : eff === "tree" ? (
          <div dir="ltr" style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <Treemap data={top.map(x => ({ name: x.name, size: x.value }))} dataKey="size" aspectRatio={4 / 3} isAnimationActive={false} content={<TreeCell series={series} />} onClick={(n: any) => pick(n?.name)}>
                <Tooltip content={<TooltipBox fmt={fmt} />} />
              </Treemap>
            </ResponsiveContainer>
          </div>
        ) : (
          <div dir="ltr" style={{ height: h }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={top} layout="vertical" margin={{ top: 4, right: 4, bottom: 4, left: 4 }} barCategoryGap={6}>
                <CartesianGrid horizontal={false} stroke={ink.grid} />
                <XAxis type="number" reversed tick={{ fill: ink.muted, fontSize: 11 }} tickFormatter={v => faNum(v)} axisLine={{ stroke: ink.axis }} tickLine={false} />
                <YAxis type="category" dataKey="name" orientation="right" width={96} tick={{ fill: ink.text, fontSize: 10 }} axisLine={{ stroke: ink.axis }} tickLine={false} />
                <Tooltip cursor={{ fill: ink.grid, opacity: 0.4 }} content={<TooltipBox fmt={fmt} />} />
                <Bar dataKey="value" name={valueLabel} fill={series[0]} shape={<TipLeftBar />} maxBarSize={18} onClick={(d: any) => pick(d?.name ?? d?.payload?.name)} style={{ cursor: open ? "pointer" : undefined }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
    </div>
  );
}

// Two-pool horizontal stacked bars (e.g. annual vs sick leave hours per person), one colour per pool.
export function HBarsStack({ data, labels, fmt, limit = 10 }: { data: { name: string; a: number; b: number }[]; labels: [string, string]; fmt?: (v: number) => string; limit?: number }) {
  const { series, ink } = useChartTheme();
  const open = useChartDetail();
  const top = [...data].sort((x, y) => y.a + y.b - (x.a + x.b)).slice(0, limit);
  const h = Math.max(140, top.length * 30 + 56);
  return (
    <div dir="ltr" style={{ height: h }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={top} layout="vertical" margin={{ top: 4, right: 4, bottom: 4, left: 4 }} barCategoryGap={6}>
          <CartesianGrid horizontal={false} stroke={ink.grid} />
          <XAxis type="number" reversed tick={{ fill: ink.muted, fontSize: 11 }} tickFormatter={v => faNum(v)} axisLine={{ stroke: ink.axis }} tickLine={false} />
          <YAxis type="category" dataKey="name" orientation="right" width={96} tick={{ fill: ink.text, fontSize: 10 }} axisLine={{ stroke: ink.axis }} tickLine={false} />
          <Tooltip cursor={{ fill: ink.grid, opacity: 0.4 }} content={<TooltipBox fmt={fmt} />} />
          <Legend wrapperStyle={{ fontSize: 11, direction: "rtl" }} />
          <Bar dataKey="a" name={labels[0]} stackId="s" fill={series[0]} maxBarSize={18} onClick={(d: any) => open?.(d?.name ?? d?.payload?.name)} style={{ cursor: open ? "pointer" : undefined }} />
          <Bar dataKey="b" name={labels[1]} stackId="s" fill={series[1]} shape={<TipLeftBar />} maxBarSize={18} onClick={(d: any) => open?.(d?.name ?? d?.payload?.name)} style={{ cursor: open ? "pointer" : undefined }} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// Sortable, searchable full table shown in the detail modal; `focus` highlights the clicked item.
function FullTable({ head, rows, focus }: { head: string[]; rows: (string | number)[][]; focus?: string }) {
  const [q, setQ] = React.useState("");
  const [si, setSi] = React.useState<number | null>(null);
  const [dir, setDir] = React.useState<1 | -1>(-1);
  const shown = React.useMemo(() => {
    let r = rows.filter(x => !q || x.some(c => String(c).includes(q)));
    if (si != null) r = [...r].sort((a, b) => { const x = a[si], y = b[si]; return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "fa")) * dir; });
    return r;
  }, [rows, q, si, dir]);
  const focusRef = React.useRef<HTMLTableRowElement | null>(null);
  React.useEffect(() => { focusRef.current?.scrollIntoView({ block: "center" }); }, [focus]);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="relative"><Search className="w-3.5 h-3.5 text-theme-muted absolute top-2.5 right-2.5" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="جستجو..." className="input-theme text-xs !pr-8 !w-56" /></div>
        <span className="text-xs text-theme-muted">{faNum(shown.length)} مورد</span>
      </div>
      <div className="max-h-[60vh] overflow-auto border border-theme rounded-lg">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-theme-secondary"><tr className="text-theme-muted border-b border-theme">
            {head.map((h, i) => <th key={h} onClick={() => { if (si === i) setDir(d => (d === 1 ? -1 : 1)); else { setSi(i); setDir(-1); } }} className="text-right py-2 px-2 font-medium cursor-pointer select-none whitespace-nowrap hover:text-theme-primary">{h}{si === i ? (dir === 1 ? " ↑" : " ↓") : ""}</th>)}
          </tr></thead>
          <tbody>{shown.map((r, i) => {
            const hit = focus != null && String(r[0]) === focus;
            return <tr key={i} ref={hit ? focusRef : undefined} className={`border-b border-theme/40 ${hit ? "bg-blue-500/10" : ""}`}>{r.map((c, j) => <td key={j} className="py-1.5 px-2 text-theme-secondary">{typeof c === "number" ? faNum(c) : c}</td>)}</tr>;
          })}</tbody>
        </table>
      </div>
    </div>
  );
}

// Stacked daily bars: fixed slot order per series, legend always present (>= 2 series).
// onSelect: click a segment → (date, seriesKey); only real ISO days are reported (monthly roll-ups are not drillable).
export function DailyStack({ data, series: defs, height = 240, xFormat = faDay, onSelect: onSelectProp }: { data: any[]; series: { key: string; label: string }[]; height?: number; xFormat?: (v: string) => string; onSelect?: (date: string, key: string) => void }) {
  const { series, ink } = useChartTheme();
  const open = useChartDetail();
  const onSelect = onSelectProp ?? (open ? () => open() : undefined);
  return (
    <div dir="ltr" style={{ height }} className={onSelect ? "[&_.recharts-bar-rectangle]:cursor-pointer" : undefined}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke={ink.grid} />
          <XAxis dataKey="date" reversed tickFormatter={xFormat} tick={{ fill: ink.muted, fontSize: 10 }} axisLine={{ stroke: ink.axis }} tickLine={false} interval="preserveStartEnd" />
          <YAxis orientation="right" width={36} allowDecimals={false} tick={{ fill: ink.muted, fontSize: 10 }} tickFormatter={v => faNum(v)} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: ink.grid, opacity: 0.4 }} content={<TooltipBox labelFmt={(l: string) => (xFormat === faDay ? `روز ${faDay(l)}` : xFormat(l))} />} />
          <Legend wrapperStyle={{ fontSize: 11, direction: "rtl" }} />
          {defs.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} stackId="a" fill={series[i]} stroke={ink.surface} strokeWidth={1}
              shape={(p: any) => <StackSeg {...p} round={defs.slice(i + 1).every(d => !(p.payload?.[d.key] > 0))} />} maxBarSize={22}
              onClick={onSelect ? (d: any) => { const date = d?.payload?.date ?? d?.date; if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) onSelect(date, s.key); } : undefined} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DailyLines({ data, series: defs, height = 240, xFormat = faDay, area = false }: { data: any[]; series: { key: string; label: string }[]; height?: number; xFormat?: (v: string) => string; area?: boolean }) {
  const { series, ink } = useChartTheme();
  const open = useChartDetail();
  const Chart: any = area ? AreaChart : LineChart;
  return (
    <div dir="ltr" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <Chart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} onClick={open ? () => open() : undefined} style={{ cursor: open ? "pointer" : undefined }}>
          <CartesianGrid vertical={false} stroke={ink.grid} />
          <XAxis dataKey="date" reversed tickFormatter={xFormat} tick={{ fill: ink.muted, fontSize: 10 }} axisLine={{ stroke: ink.axis }} tickLine={false} interval="preserveStartEnd" />
          <YAxis orientation="right" width={36} allowDecimals={false} tick={{ fill: ink.muted, fontSize: 10 }} tickFormatter={v => faNum(v)} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ stroke: ink.axis }} content={<TooltipBox labelFmt={(l: string) => (xFormat === faDay ? `روز ${faDay(l)}` : xFormat(l))} />} />
          {defs.length > 1 && <Legend wrapperStyle={{ fontSize: 11, direction: "rtl" }} />}
          {defs.map((s, i) => area
            ? <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={series[i]} fill={series[i]} fillOpacity={0.22} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: ink.surface, strokeWidth: 2 }} />
            : <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={series[i]} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: ink.surface, strokeWidth: 2 }} />)}
        </Chart>
      </ResponsiveContainer>
    </div>
  );
}
