"use client";
import React from "react";
import { J_MONTHS, faN, jMonthLen, jalaliToGregorian, parseIso } from "../ui/jalali-calendar";

/** Day, month and year as three lists: a birth date is decades back, too far to page a calendar to. Value: Gregorian "YYYY-MM-DD" or "". */
export default function BirthDateField({ value, onChange }: { value?: string | null; onChange: (v: string) => void }) {
  const set = parseIso(value);
  const [part, setPart] = React.useState({ d: set?.jd ?? 0, m: set?.jm ?? 0, y: set?.jy ?? 0 });
  const thisYear = parseIso(new Date().toISOString())!.jy;

  function change(p: Partial<typeof part>) {
    const n = { ...part, ...p };
    if (n.m && n.y) n.d = Math.min(n.d, jMonthLen(n.y, n.m)); // ۳۱ مهر becomes ۳۰ مهر
    setPart(n);
    onChange(n.d && n.m && n.y ? jalaliToGregorian(n.y, n.m, n.d) : "");
  }
  const days = part.m ? jMonthLen(part.y || 1403, part.m) : 31;
  const some = part.d || part.m || part.y, all = part.d && part.m && part.y;
  return (
    <div>
      <div className="grid grid-cols-[1fr_1.4fr_1.2fr] gap-2">
        <select aria-label="روز تولد" value={part.d} onChange={e => change({ d: +e.target.value })} className="select-theme px-2.5! text-sm"><option value={0}>روز</option>{Array.from({ length: days }, (_, i) => <option key={i} value={i + 1}>{faN(i + 1)}</option>)}</select>
        <select aria-label="ماه تولد" value={part.m} onChange={e => change({ m: +e.target.value })} className="select-theme px-2.5! text-sm"><option value={0}>ماه</option>{J_MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
        <select aria-label="سال تولد" value={part.y} onChange={e => change({ y: +e.target.value })} className="select-theme px-2.5! text-sm"><option value={0}>سال</option>{Array.from({ length: 90 }, (_, i) => thisYear - 10 - i).map(y => <option key={y} value={y}>{faN(y)}</option>)}</select>
      </div>
      {some && !all ? <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">روز، ماه و سال را کامل کنید تا ذخیره شود</p> : null}
    </div>
  );
}
