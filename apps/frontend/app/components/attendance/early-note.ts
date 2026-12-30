const fa = (s: string) => s.replace(/[0-9]/g, d => "۰۱۲۳۴۵۶۷۸۹"[+d]);
const hm = (m: number) => fa(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`);

/**
 * What an early exit cost the person and whether they still have to do something: the question everyone asks when they
 * see «تعجیل». `needsRequest` = the group keeps automatic leave provisional until a request is filed.
 */
export function earlyExitNote(r: any, needsRequest: boolean, hasRequest = false): { text: string; tone: "ok" | "info" | "todo" } | null {
  if (r.excusedMinutes > 0 && !r.earlyLeaveMinutes) return { text: `${hm(r.excusedMinutes)} خروج زودتر مجاز؛ از مرخصی کم نشد`, tone: "ok" };
  if (!(r.earlyLeaveMinutes > 0) || r.status === "LEAVE") return null;
  if (r.autoConvertedLeave && r.leaveMinutes > 0) {
    return needsRequest && !hasRequest
      ? { text: `${hm(r.leaveMinutes)} موقتاً از مرخصی کم شد؛ درخواست مرخصی ساعتی ثبت کنید`, tone: "todo" }
      : { text: `${hm(r.leaveMinutes)} از مرخصی کم شد؛ درخواست جدا لازم نیست`, tone: "info" };
  }
  if (r.deficitMinutes > 0) return { text: `${hm(r.deficitMinutes)} کسری کارکرد شد؛ از مرخصی کم نشده است`, tone: "info" };
  return null;
}
export const NOTE_TONE = { ok: "text-brand-700 dark:text-brand-400", info: "text-theme-muted", todo: "text-orange-600" } as const;
