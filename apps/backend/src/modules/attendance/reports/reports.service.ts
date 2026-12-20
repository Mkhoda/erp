import { Injectable } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
// pdfkit is CommonJS; the compiled build has no default-import interop, so it is required.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const PDFDocument: new (opts?: any) => PDFKit.PDFDocument = require('pdfkit');
import { formatJalali, jMonthName, minutesOfDay, minutesToHHMM } from '../engine/jalali.util';
import { fa, findPersianFont } from './persian-pdf.util';

export const STATUS_FA: Record<string, string> = {
  PRESENT: 'حاضر',
  LATE: 'تاخیر',
  EARLY_LEAVE: 'تعجیل',
  ABSENT: 'غیبت',
  INCOMPLETE: 'ناقص',
  LEAVE: 'مرخصی',
  MISSION: 'ماموریت',
  REMOTE_WORK: 'دورکاری',
  HOLIDAY: 'تعطیل رسمی',
  COMPANY_HOLIDAY: 'تعطیل شرکت',
  WEEKEND: 'آخر هفته',
};

const timeOf = (d: Date | null) => (d ? minutesToHHMM(minutesOfDay(d)) : '—');

export interface ReportRow {
  user?: { firstName: string; lastName: string; attendanceCardNo?: string | null; department?: { name: string } | null } | null;
  gregDate: Date;
  firstCheckIn: Date | null;
  lastCheckOut: Date | null;
  workedMinutes: number;
  overtimeMinutes: number;
  delayMinutes: number;
  earlyLeaveMinutes: number;
  nightMinutes: number;
  status: string;
}

export interface ReportMeta {
  title: string;
  jYear?: number;
  jMonth?: number;
  departmentName?: string;
  personName?: string;
}

@Injectable()
export class ReportsService {
  // ── Excel (Persian renders natively) ──────────────────────────────────────
  async buildExcel(rows: ReportRow[], meta: ReportMeta): Promise<ExcelJS.Workbook> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('گزارش حضور و غیاب');
    ws.views = [{ rightToLeft: true }];

    ws.columns = [
      { header: 'ردیف', key: 'i', width: 6 },
      { header: 'نام و نام خانوادگی', key: 'name', width: 24 },
      { header: 'کد کارت', key: 'card', width: 12 },
      { header: 'دپارتمان', key: 'dept', width: 18 },
      { header: 'تاریخ', key: 'date', width: 13 },
      { header: 'ورود', key: 'in', width: 9 },
      { header: 'خروج', key: 'out', width: 9 },
      { header: 'کارکرد', key: 'worked', width: 10 },
      { header: 'اضافه‌کار', key: 'ot', width: 10 },
      { header: 'تاخیر', key: 'delay', width: 9 },
      { header: 'تعجیل', key: 'early', width: 9 },
      { header: 'شب‌کاری', key: 'night', width: 9 },
      { header: 'وضعیت', key: 'status', width: 12 },
    ];
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).alignment = { horizontal: 'center' };

    rows.forEach((r, idx) => {
      ws.addRow({
        i: idx + 1,
        name: r.user ? `${r.user.firstName} ${r.user.lastName}` : '—',
        card: r.user?.attendanceCardNo || '—',
        dept: r.user?.department?.name || '—',
        date: formatJalali(r.gregDate),
        in: timeOf(r.firstCheckIn),
        out: timeOf(r.lastCheckOut),
        worked: minutesToHHMM(r.workedMinutes),
        ot: minutesToHHMM(r.overtimeMinutes),
        delay: minutesToHHMM(r.delayMinutes),
        early: minutesToHHMM(r.earlyLeaveMinutes),
        night: minutesToHHMM(r.nightMinutes),
        status: STATUS_FA[r.status] || r.status,
      });
    });

    // Totals row
    const sum = (k: keyof ReportRow) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    const total = ws.addRow({
      name: 'جمع کل',
      worked: minutesToHHMM(sum('workedMinutes')),
      ot: minutesToHHMM(sum('overtimeMinutes')),
      delay: minutesToHHMM(sum('delayMinutes')),
      early: minutesToHHMM(sum('earlyLeaveMinutes')),
      night: minutesToHHMM(sum('nightMinutes')),
    });
    total.font = { bold: true };
    ws.eachRow((row) => (row.alignment = { ...row.alignment, vertical: 'middle', horizontal: 'center' }));
    return wb;
  }

  // ── PDF: portrait A4. Summary cards first (for the filtered data), then the day table
  // without the name column, with a totals row. Long periods continue on the next page
  // with the header repeated; every page is numbered.
  buildPdf(rows: ReportRow[], meta: ReportMeta): PDFKit.PDFDocument {
    const doc = new PDFDocument({
      size: 'A4', margin: 30, bufferPages: true, info: { Title: meta.title },
    });
    const fontPath = findPersianFont();
    if (fontPath) {
      doc.registerFont('fa', fontPath);
      doc.font('fa');
    }

    const L = 30;
    const W = doc.page.width - 60;
    const R = L + W;
    const pageH = doc.page.height;

    // ── Letterhead
    let sub = meta.jYear && meta.jMonth ? `${jMonthName(meta.jMonth)} ${meta.jYear}` : '';
    if (meta.departmentName) sub += `  |  ${meta.departmentName}`;
    if (meta.personName) sub += `  |  ${meta.personName}`;
    doc.fillColor('#111827').fontSize(16).text(fa(meta.title), L, 28, { width: W, align: 'center', lineBreak: false });
    if (sub) doc.fillColor('#4b5563').fontSize(9.5).text(fa(sub), L, 50, { width: W, align: 'center', lineBreak: false });
    doc.moveTo(L, 70).lineTo(R, 70).lineWidth(1.5).strokeColor('#1e3a8a').stroke();
    doc.lineWidth(1);

    // ── Summary cards (computed from the same rows the table shows)
    const sum = (k: keyof ReportRow) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    const countStatus = (s: string) => rows.filter((r) => r.status === s).length;
    const cards: { label: string; value: string }[] = [
      { label: 'روزهای ثبت‌شده', value: String(rows.length) },
      { label: 'روزهای حضور', value: String(rows.filter((r) => r.workedMinutes > 0).length) },
      { label: 'کارکرد کل', value: minutesToHHMM(sum('workedMinutes')) },
      { label: 'اضافه‌کار کل', value: minutesToHHMM(sum('overtimeMinutes')) },
      { label: 'تاخیر کل', value: minutesToHHMM(sum('delayMinutes')) },
      { label: 'تعجیل کل', value: minutesToHHMM(sum('earlyLeaveMinutes')) },
      { label: 'شب‌کاری کل', value: minutesToHHMM(sum('nightMinutes')) },
      { label: 'غیبت', value: String(countStatus('ABSENT')) },
    ];
    const cardGap = 8;
    const cardW = (W - 3 * cardGap) / 4;
    const cardH = 44;
    const cardTop = 80;
    cards.forEach((c, i) => {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const x = R - (col + 1) * cardW - col * cardGap;
      const y = cardTop + row * (cardH + cardGap);
      doc.roundedRect(x, y, cardW, cardH, 5).lineWidth(0.8).strokeColor('#cbd5e1').stroke();
      doc.lineWidth(1);
      doc.fillColor('#6b7280').fontSize(8).text(fa(c.label), x, y + 7, { width: cardW, align: 'center', lineBreak: false });
      doc.fillColor('#111827').fontSize(13).text(fa(c.value), x, y + 21, { width: cardW, align: 'center', lineBreak: false });
    });

    // ── Day table (no name column; the name is in the subtitle)
    const cols = [
      { key: 'date', w: 75, label: 'تاریخ' },
      { key: 'status', w: 70, label: 'وضعیت' },
      { key: 'in', w: 55, label: 'ورود' },
      { key: 'out', w: 55, label: 'خروج' },
      { key: 'worked', w: 62, label: 'کارکرد' },
      { key: 'ot', w: 62, label: 'اضافه‌کار' },
      { key: 'delay', w: 52, label: 'تاخیر' },
      { key: 'early', w: 52, label: 'تعجیل' },
      { key: 'night', w: 52, label: 'شب‌کاری' },
    ];
    const headH = 18;
    const rowH = 15;
    const tableTop = cardTop + 2 * (cardH + cardGap) + 10;
    const bottomLimit = pageH - 70;

    const drawRow = (cells: Record<string, string>, kind: 'header' | 'body' | 'total', y: number) => {
      const h = kind === 'header' ? headH : rowH;
      let x = R;
      for (const c of cols) {
        x -= c.w;
        const fill = kind === 'header' ? '#eef2ff' : kind === 'total' ? '#f3f4f6' : '#ffffff';
        doc.rect(x, y, c.w, h).fillAndStroke(fill, '#d1d5db');
        doc.fillColor(kind === 'header' ? '#1e3a8a' : '#111827')
          .fontSize(kind === 'header' ? 8.5 : 8)
          .text(fa(cells[c.key] ?? ''), x + 2, y + (kind === 'header' ? 5 : 4), {
            width: c.w - 4, align: 'center', lineBreak: false,
          });
      }
      return y + h;
    };
    const headerCells = Object.fromEntries(cols.map((c) => [c.key, c.label]));

    let y = drawRow(headerCells, 'header', tableTop);
    for (const r of rows) {
      if (y + rowH > bottomLimit) {
        doc.addPage();
        y = drawRow(headerCells, 'header', 30);
      }
      y = drawRow({
        date: formatJalali(r.gregDate),
        status: STATUS_FA[r.status] || r.status,
        in: timeOf(r.firstCheckIn),
        out: timeOf(r.lastCheckOut),
        worked: minutesToHHMM(r.workedMinutes),
        ot: minutesToHHMM(r.overtimeMinutes),
        delay: minutesToHHMM(r.delayMinutes),
        early: minutesToHHMM(r.earlyLeaveMinutes),
        night: minutesToHHMM(r.nightMinutes),
      }, 'body', y);
    }
    if (y + rowH > bottomLimit) {
      doc.addPage();
      y = drawRow(headerCells, 'header', 30);
    }
    drawRow({
      date: 'جمع',
      worked: minutesToHHMM(sum('workedMinutes')),
      ot: minutesToHHMM(sum('overtimeMinutes')),
      delay: minutesToHHMM(sum('delayMinutes')),
      early: minutesToHHMM(sum('earlyLeaveMinutes')),
      night: minutesToHHMM(sum('nightMinutes')),
    }, 'total', y);

    // ── Page numbers on every page
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.fillColor('#6b7280').fontSize(8)
        .text(fa(`صفحه ${i - range.start + 1} از ${range.count}`), L, pageH - 50, { width: W, align: 'center', lineBreak: false });
    }

    // Caller pipes to the response and invokes doc.end().
    return doc;
  }
}
