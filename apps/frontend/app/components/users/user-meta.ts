import { J_MONTHS, faN, jMonthLen, parseIso } from "../ui/jalali-calendar";

export type User = {
  id: string; firstName: string; lastName: string; email?: string | null; phone?: string | null;
  role: "ADMIN" | "MANAGER" | "USER" | "EXPERT" | "MANAGEMENT";
  disabled?: boolean; attendanceCardNo?: string | null; cooperationStartDate?: string | null; createdAt?: string;
  birthDate?: string | null; gender?: "FEMALE" | "MALE" | null;
  maxSessions?: number; maxAppSessions?: number; lastSeenAt?: string | null; appSessions?: number; browserSessions?: number;
  userDepartments?: Array<{ departmentId: string; department?: { id: string; name: string } }>;
};

export const ROLES = {
  ADMIN: { label: "مدیر ارشد", badge: "badge-danger" }, MANAGEMENT: { label: "مدیریت", badge: "badge-warning" }, MANAGER: { label: "مدیر", badge: "badge-purple" },
  EXPERT: { label: "کارشناس", badge: "badge-info" }, USER: { label: "کاربر", badge: "badge-neutral" },
} as const;
export const GENDERS = { FEMALE: "خانم", MALE: "آقا" } as const;

export const fullName = (u: Pick<User, "firstName" | "lastName">) => `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim();
/** «کارت ۱۲» users are attendance-only placeholders made by the card reader sync. */
export const isPlaceholder = (u: User) => u.firstName === "کارت";
export const isOnline = (u: User) => !!u.lastSeenAt && Date.now() - Date.parse(u.lastSeenAt) < 5 * 60_000;

const todayIso = () => new Date(Date.now() + 3.5 * 3_600_000).toISOString().slice(0, 10); // Tehran
const plus = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString().slice(0, 10);

/** Days until the next birthday when it is within a week (0 = today), otherwise null. Someone born on 30 Esfand has it on the 29th in ordinary years. */
export function birthdayIn(birthDate?: string | null): number | null {
  const b = parseIso(birthDate);
  if (!b) return null;
  for (let i = 0; i < 7; i++) {
    const d = parseIso(plus(todayIso(), i))!;
    if (d.jm === b.jm && d.jd === Math.min(b.jd, jMonthLen(d.jy, b.jm))) return i;
  }
  return null;
}
export function ageOf(birthDate?: string | null): number | null {
  const b = parseIso(birthDate), t = parseIso(todayIso())!;
  return b ? t.jy - b.jy - (t.jm < b.jm || (t.jm === b.jm && t.jd < b.jd) ? 1 : 0) : null;
}
export function faDay(iso?: string | null): string {
  const j = parseIso(iso);
  return j ? `${faN(j.jd)} ${J_MONTHS[j.jm - 1]} ${faN(j.jy)}` : "";
}
const slash = (iso?: string | null) => { const j = parseIso(iso); return j ? `${j.jy}/${String(j.jm).padStart(2, "0")}/${String(j.jd).padStart(2, "0")}` : ""; };

export function lastSeen(u: User): string {
  if (!u.lastSeenAt) return "وارد نیست";
  if (isOnline(u)) return "آنلاین";
  const min = Math.floor((Date.now() - Date.parse(u.lastSeenAt)) / 60_000);
  if (min < 60) return `${faN(min)} دقیقه پیش`;
  if (min < 24 * 60) return `${faN(Math.floor(min / 60))} ساعت پیش`;
  return `${faN(Math.floor(min / 1440))} روز پیش`;
}

/** 989121234567 → 0912 123 4567 */
export const showPhone = (p: string) => p.replace(/^(?:\+?98|0)?(9\d{2})(\d{3})(\d{4})$/, "0$1 $2 $3");

export const MISSING = {
  birthDate: { label: "بدون تاریخ تولد", test: (u: User) => !u.birthDate },
  gender: { label: "بدون جنسیت", test: (u: User) => !u.gender },
  phone: { label: "بدون موبایل", test: (u: User) => !u.phone },
  department: { label: "بدون دپارتمان", test: (u: User) => !u.userDepartments?.length },
  card: { label: "بدون کارت حضور", test: (u: User) => !u.attendanceCardNo },
} as const;
export type MissingKey = keyof typeof MISSING;

/** The rows as a CSV that Excel opens with Persian text intact. */
export function usersCsv(list: User[]): string {
  const cell = (v: unknown) => {
    const s = String(v ?? "");
    return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; // a leading = + - @ would run as a formula
  };
  const rows = list.map(u => [
    u.firstName, u.lastName, u.phone, u.email, ROLES[u.role]?.label ?? u.role, u.userDepartments?.map(d => d.department?.name).filter(Boolean).join("، "),
    u.gender ? GENDERS[u.gender] : "", slash(u.birthDate), slash(u.cooperationStartDate), u.attendanceCardNo, u.disabled ? "غیرفعال" : "فعال",
  ]);
  const head = ["نام", "نام خانوادگی", "موبایل", "ایمیل", "نقش", "دپارتمان", "جنسیت", "تاریخ تولد", "شروع همکاری", "کد کارت", "وضعیت"];
  return "\ufeff" + [head, ...rows].map(r => r.map(cell).join(",")).join("\r\n");
}
