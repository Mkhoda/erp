"use client";
import React from "react";
import {
  Bell, BarChart3, Biohazard, Bot, BookOpen, Boxes, Building, Building2, CalendarCheck, CalendarRange,
  Cpu, Compass, DoorOpen, FileText, Fingerprint, FolderTree, GitMerge, Globe, Handshake, Home, Inbox,
  KeyRound, Landmark, Layers, LayoutDashboard, ListTodo, Mail, MapPin, Megaphone, MessageCircle,
  MessageSquare, Navigation, NotebookPen, Package, PieChart, PlusCircle, ScrollText, Settings,
  Shield, ShieldCheck, SlidersHorizontal, Star, Tag, Target, Terminal, Ticket, TicketCheck, Trophy,
  UserCog, Users, UsersRound, ClipboardCheck, ClipboardList, Wrench, Database, Lock, Briefcase,
  Calendar, Clock, Flag, Folder, Activity, Sparkles, type LucideIcon,
} from "lucide-react";
import type { MenuItem } from "./menu";

export type NavOverride = { itemId: string; label: string | null; icon: string | null };
export type NavOverrideMap = Record<string, NavOverride>;

/** Icons an administrator can pick from. Stored by name, so keep the names stable. */
export const ICON_CHOICES: Record<string, LucideIcon> = {
  Activity, Bell, BarChart3, Biohazard, Bot, BookOpen, Boxes, Briefcase, Building, Building2, Calendar,
  CalendarCheck, CalendarRange, ClipboardCheck, ClipboardList, Clock, Compass, Cpu, Database, DoorOpen,
  FileText, Fingerprint, Flag, Folder, FolderTree, GitMerge, Globe, Handshake, Home, Inbox, KeyRound,
  Landmark, Layers, LayoutDashboard, ListTodo, Lock, Mail, MapPin, Megaphone, MessageCircle,
  MessageSquare, Navigation, NotebookPen, Package, PieChart, PlusCircle, ScrollText, Settings, Shield,
  ShieldCheck, SlidersHorizontal, Sparkles, Star, Tag, Target, Terminal, Ticket, TicketCheck, Trophy,
  UserCog, Users, UsersRound, Wrench,
};

/** Name of a component in ICON_CHOICES, or "" when it is not one of them. */
export function iconNameOf(icon: LucideIcon | undefined): string {
  if (!icon) return "";
  for (const [name, comp] of Object.entries(ICON_CHOICES)) if (comp === icon) return name;
  return "";
}

/** Returns the menu with admin overrides applied (labels and icons, including nested children). */
export function applyNavOverrides(items: MenuItem[], overrides: NavOverrideMap): MenuItem[] {
  return items.map(item => {
    const o = overrides[item.id];
    const next: MenuItem = {
      ...item,
      title: o?.label || item.title,
      icon: (o?.icon && ICON_CHOICES[o.icon]) || item.icon,
    };
    if (item.children) next.children = applyNavOverrides(item.children, overrides);
    return next;
  });
}

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
let cache: NavOverrideMap | null = null;
const listeners = new Set<(m: NavOverrideMap) => void>();

function toMap(rows: NavOverride[]): NavOverrideMap {
  const m: NavOverrideMap = {};
  for (const r of rows) m[r.itemId] = r;
  return m;
}

/** Loads the overrides (once per page load) and pushes the result to every mounted sidebar. */
export async function refreshNavOverrides(): Promise<void> {
  try {
    const token = localStorage.getItem("token");
    if (!token) return;
    const res = await fetch(`${API}/navigation/overrides`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return;
    cache = toMap(await res.json());
    listeners.forEach(l => l(cache!));
  } catch { /* keep built-in navigation */ }
}

/** Current overrides; empty until the first load completes, so the default menu shows first. */
export function useNavOverrides(): NavOverrideMap {
  const [ov, setOv] = React.useState<NavOverrideMap>(cache ?? {});
  React.useEffect(() => {
    listeners.add(setOv);
    if (!cache) refreshNavOverrides();
    return () => { listeners.delete(setOv); };
  }, []);
  return ov;
}

/** Keyword → icon names used to suggest icons for a menu item (matched against title and page). */
const SUGGEST: [RegExp, string[]][] = [
  [/گزارش|report/i, ["FileText", "BarChart3", "NotebookPen"]],
  [/تنظیم|setting/i, ["Settings", "SlidersHorizontal", "Wrench"]],
  [/کاربر|user/i, ["Users", "UserCog", "UsersRound"]],
  [/تیکت|ticket/i, ["Ticket", "TicketCheck", "Inbox"]],
  [/دارایی|asset|انبار/i, ["Boxes", "Package", "Tag"]],
  [/واگذار|assignment|handshake/i, ["Handshake", "ClipboardCheck"]],
  [/حضور|کارکرد|attendance|شیفت|shift/i, ["Fingerprint", "CalendarCheck", "Clock"]],
  [/تعطیل|تقویم|calendar/i, ["Calendar", "CalendarRange", "CalendarCheck"]],
  [/اطلاع|announce|اعلان|notif/i, ["Megaphone", "Bell", "Flag"]],
  [/پیام|messag|chat|گفتگو/i, ["MessageCircle", "MessageSquare", "Mail"]],
  [/امنیت|نشست|session|security/i, ["Shield", "ShieldCheck", "Lock"]],
  [/ساختمان|building/i, ["Building", "Building2", "MapPin"]],
  [/طبقه|floor|اتاق|room/i, ["Layers", "DoorOpen", "Home"]],
  [/لاگ|log/i, ["ScrollText", "Terminal", "Database"]],
  [/عملکرد|امتیاز|score|performance|شاخص/i, ["Trophy", "Target", "Star"]],
  [/تحلیل|داشبورد|dashboard|analytics|آمار/i, ["PieChart", "LayoutDashboard", "Activity"]],
  [/دسترسی|نقش|access|role|permission/i, ["KeyRound", "UserCog", "ShieldCheck"]],
  [/هوش|ai|عامل|agent|بات/i, ["Bot", "Cpu", "Sparkles"]],
  [/دانش|knowledge|کتاب/i, ["BookOpen", "Database", "FileText"]],
  [/جریان|workflow/i, ["GitMerge", "Layers", "ListTodo"]],
  [/حسابداری|مالی|account/i, ["Landmark", "Briefcase", "PieChart"]],
  [/جهان|world|global/i, ["Globe", "Compass", "Navigation"]],
  [/زیست|bio|امنیت/i, ["Biohazard", "Shield", "Activity"]],
  [/دپارتمان|بخش|department/i, ["FolderTree", "Building2", "Users"]],
  [/صفحه|page/i, ["FileText", "Folder", "Layers"]],
  [/کار|task|todo|لیست/i, ["ListTodo", "ClipboardList", "PlusCircle"]],
  [/جدید|new|افزودن/i, ["PlusCircle", "Sparkles", "Star"]],
];

/** Icon names that fit a menu item, best matches first. The current icon is left out. */
export function suggestIcons(title: string, page: string | undefined, exclude?: string): string[] {
  const text = `${title} ${page ?? ""}`;
  const out: string[] = [];
  for (const [re, names] of SUGGEST) {
    if (!re.test(text)) continue;
    for (const n of names) if (n !== exclude && ICON_CHOICES[n] && !out.includes(n)) out.push(n);
  }
  return out.slice(0, 4);
}
