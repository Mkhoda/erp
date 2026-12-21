// Files the assistant makes for the user: PDF, Word, PowerPoint, Excel and images.
//
// Text models cannot write binary files, so a document request asks the model for a JSON spec
// (title + sections / sheets). The server turns that spec into the real file, stores it privately
// for the owner, and the reply carries an `artifact` block the chat renders as a download card.
// Images come from the gateway's /images/generations endpoint through the same storage.
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as fs from 'fs';
import { join } from 'path';
import { randomBytes } from 'crypto';
// pdfkit is a CommonJS module; the compiled build has no default-import interop, so it is required.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const PDFDocument: new (opts?: any) => any = require('pdfkit');
import * as ExcelJS from 'exceljs';
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } from 'docx';
// pptxgenjs exports the class itself (module.exports), so it is required rather than default-imported.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const PptxGenJS: new () => any = require('pptxgenjs');
import { fa, findPersianFont } from '../../attendance/reports/persian-pdf.util';
import { AiStreamService } from '../../ai-settings/ai-stream.service';

export type ArtifactFormat = 'pdf' | 'docx' | 'pptx' | 'xlsx';
export type Artifact = { id: string; name: string; mime: string; size: number; kind: 'file' | 'image' };

const MAKE = /بساز|بسازید|بنویس|بنویسید|تولید|ایجاد|درست کن|بده|بدید|بفرست|بفرستید|دانلود|خروجی|بکش|make|create|generate|write|export|draw/i;
const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  png: 'image/png',
  jpg: 'image/jpeg',
};
const FILE_NAME = /^[a-f0-9]{24}\.(pdf|docx|pptx|xlsx|png|jpg)$/;
// Image models in preference order; the first one the gateway lists is used.
const IMAGE_PREFERENCES = ['gemini/gemini-3.1-flash-image-preview', 'openrouter/black-forest-labs/flux.2-pro', 'gemini/gemini-3-pro-image-preview', 'openrouter/openai/gpt-5-image-mini'];

/** The office format a request asks for, or null. Office keywords need a creation verb (so "این گزارش را خلاصه کن" is not a file). */
export function detectFormat(text: string): ArtifactFormat | null {
  const t = (text || '').slice(0, 4000);
  if (!MAKE.test(t)) return null;
  if (/pptx|powerpoint|پاورپوینت|پاور ?پوینت|اسلاید/i.test(t)) return 'pptx';
  if (/docx|\bword\b|ورد|نامه|سند/i.test(t)) return 'docx';
  if (/xlsx|excel|اکسل/i.test(t)) return 'xlsx';
  if (/\bpdf\b|پی ?دی ?اف/i.test(t)) return 'pdf';
  return null;
}

/** Extra instruction for the model when a file is requested. */
export function artifactPrompt(format: ArtifactFormat): string {
  const common = 'Write the content in the language of the user (Persian by default). Be complete and well structured.';
  if (format === 'xlsx') {
    return `The user wants an Excel file. Reply with ONLY one \`\`\`json block, no other text, shaped as {"title":"...","sheets":[{"name":"...","rows":[["header1","header2"],["value1","value2"]]}]}. Use the first row as headers. ${common}`;
  }
  const pptx = format === 'pptx' ? ' Each section becomes one slide: keep 3 to 6 short bullets per slide.' : '';
  return `The user wants a ${format.toUpperCase()} file. Reply with ONLY one \`\`\`json block, no other text, shaped as {"title":"...","sections":[{"heading":"...","paragraphs":["..."],"bullets":["..."]}]}.${pptx} ${common}`;
}

/** The chat block that shows a stored file as a download card. */
export function artifactBlock(a: Artifact): string {
  return '```artifact\n' + JSON.stringify({ id: a.id, name: a.name, mime: a.mime, size: a.size, kind: a.kind }) + '\n```';
}

const cut = (v: unknown, n = 800) => String(v ?? '').slice(0, n);
const list = (v: unknown, max = 40) => (Array.isArray(v) ? v.slice(0, max).map((x) => cut(x)) : []);

/** Reads the JSON spec out of a model reply (the last ```json block, or the whole reply). */
export function parseSpec(reply: string): any | null {
  const blocks = [...reply.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1]);
  const candidates = [...blocks.reverse(), reply];
  for (const c of candidates) {
    const s = c.indexOf('{');
    const e = c.lastIndexOf('}');
    if (s < 0 || e <= s) continue;
    try { return JSON.parse(c.slice(s, e + 1)); } catch { /* try next */ }
  }
  return null;
}

@Injectable()
export class ArtifactsService {
  private root(userId: string) { return join(process.cwd(), 'private-uploads', 'ai-generated', userId); }

  constructor(private readonly stream: AiStreamService) {}

  /** Builds the file for a spec and stores it. Throws a Persian message when the spec is unusable. */
  async fromReply(userId: string, format: ArtifactFormat, reply: string): Promise<Artifact> {
    const spec = parseSpec(reply);
    if (!spec || typeof spec !== 'object') throw new BadRequestException('ساختار فایل در پاسخ مدل پیدا نشد؛ دوباره تولید کنید.');
    const title = cut(spec.title || 'document', 120).trim() || 'document';
    const buf = format === 'xlsx' ? await this.buildXlsx(spec) : format === 'pptx' ? await this.buildPptx(title, spec) : format === 'docx' ? await this.buildDocx(title, spec) : await this.buildPdf(title, spec);
    return this.save(userId, buf, format, title, 'file');
  }

  /** Generates one image with the first available image model of the gateway. */
  async makeImage(userId: string, provider: any, prompt: string): Promise<Artifact> {
    const available = await this.stream.routerModels(provider);
    const models = IMAGE_PREFERENCES.filter((m) => available.has(m));
    if (!models.length) throw new BadRequestException('هیچ مدل تولید تصویر روی مسیریاب فعال نیست.');
    // Try each image model in order: one can be out of quota while the next works.
    const errors: string[] = [];
    for (const model of models) {
      try {
        const { buf, ext } = await this.stream.generateImage(provider, model, prompt);
        return this.save(userId, buf, ext, prompt.slice(0, 40) || 'image', 'image');
      } catch (e: any) {
        errors.push(`${model}: ${String(e?.message || e).slice(0, 120)}`);
      }
    }
    throw new BadRequestException(`تولید تصویر ناموفق بود — ${errors.join(' | ')}`.slice(0, 900));
  }

  /** The stored file for the owner only. */
  read(userId: string, file: string): { buf: Buffer; mime: string } {
    if (!FILE_NAME.test(file)) throw new NotFoundException('فایل یافت نشد');
    const p = join(this.root(userId), file);
    if (!fs.existsSync(p)) throw new NotFoundException('فایل یافت نشد');
    return { buf: fs.readFileSync(p), mime: MIME[file.split('.').pop() as string] };
  }

  private save(userId: string, buf: Buffer, ext: string, title: string, kind: 'file' | 'image'): Artifact {
    const dir = this.root(userId);
    fs.mkdirSync(dir, { recursive: true });
    const id = `${randomBytes(12).toString('hex')}.${ext}`;
    fs.writeFileSync(join(dir, id), buf);
    const safe = title.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 80) || 'file';
    return { id, name: `${safe}.${ext}`, mime: MIME[ext], size: buf.length, kind };
  }

  // ── builders ───────────────────────────────────────────────────────────────

  private sections(spec: any) {
    return (Array.isArray(spec.sections) ? spec.sections : []).slice(0, 60).map((s: any) => ({
      heading: cut(s?.heading, 200), paragraphs: list(s?.paragraphs, 30), bullets: list(s?.bullets),
    }));
  }

  // A4 report: coloured header band with the title, section headings with an accent bar,
  // thin separators between sections and page numbers in the footer.
  private buildPdf(title: string, spec: any): Promise<Buffer> {
    const font = findPersianFont();
    const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true, info: { Title: title } });
    if (font) doc.font(font);
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

    const L = 50;
    const W = doc.page.width - 100;
    const R = L + W;
    const H = doc.page.height;
    const BLUE = '#1e3a8a';
    const INK = '#1f2937';

    // Header band (first page)
    doc.rect(0, 0, doc.page.width, 92).fill(BLUE);
    doc.fillColor('#ffffff').fontSize(20).text(fa(title), L, 26, { width: W, align: 'right', height: 36, ellipsis: true });
    doc.fillColor(INK);
    doc.y = 118;
    doc.x = L;

    for (const s of this.sections(spec)) {
      if (s.heading) {
        if (doc.y > H - 140) doc.addPage();
        const y = doc.y;
        doc.fillColor(BLUE).fontSize(14).text(fa(s.heading), L, y, { width: W, align: 'right' });
        const endY = doc.y;
        doc.rect(R + 6, y + 2, 4, endY - y - 4).fill('#f59e0b');
        doc.fillColor(INK);
        doc.moveDown(0.3);
      }
      for (const p of s.paragraphs) {
        doc.fontSize(11).fillColor(INK).text(fa(p), L, doc.y, { width: W, align: 'right', lineGap: 4 });
        doc.moveDown(0.5);
      }
      for (const b of s.bullets) {
        doc.fontSize(11).fillColor(INK).text(fa(`• ${b}`), L, doc.y, { width: W, align: 'right', lineGap: 3 });
        doc.moveDown(0.2);
      }
      doc.moveDown(0.5);
      if (doc.y < H - 80) {
        doc.moveTo(L, doc.y).lineTo(R, doc.y).lineWidth(0.5).strokeColor('#e5e7eb').stroke();
        doc.moveDown(0.8);
      }
    }

    // Page numbers: the footer sits inside the bottom margin, so the margin is lifted while drawing it.
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const m = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc.fillColor('#6b7280').fontSize(8)
        .text(fa(`صفحه ${i - range.start + 1} از ${range.count}`), L, H - 34, { width: W, align: 'center', lineBreak: false });
      doc.page.margins.bottom = m;
    }
    doc.end();
    return done;
  }

  private async buildDocx(title: string, spec: any): Promise<Buffer> {
    const rtl = (text: string, o: { bold?: boolean; size?: number } = {}) => new TextRun({ text, rightToLeft: true, bold: o.bold, size: o.size, font: { name: 'Tahoma', cs: 'Tahoma' } });
    const children: Paragraph[] = [new Paragraph({ heading: HeadingLevel.TITLE, bidirectional: true, alignment: AlignmentType.RIGHT, children: [rtl(title, { bold: true, size: 40 })] })];
    for (const s of this.sections(spec)) {
      if (s.heading) children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, bidirectional: true, alignment: AlignmentType.RIGHT, children: [rtl(s.heading, { bold: true, size: 28 })] }));
      for (const p of s.paragraphs) children.push(new Paragraph({ bidirectional: true, alignment: AlignmentType.RIGHT, spacing: { after: 160 }, children: [rtl(p, { size: 22 })] }));
      for (const b of s.bullets) children.push(new Paragraph({ bidirectional: true, alignment: AlignmentType.RIGHT, bullet: { level: 0 }, children: [rtl(b, { size: 22 })] }));
    }
    const doc = new Document({ creator: 'سامانه جامع ارزش', title, sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } }, children }] });
    return Buffer.from(await Packer.toBuffer(doc));
  }

  private async buildPptx(title: string, spec: any): Promise<Buffer> {
    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    pres.title = title;
    const cover = pres.addSlide();
    cover.background = { color: '0F3460' };
    cover.addText(title, { x: 0.6, y: 2.6, w: 12.1, h: 1.6, fontSize: 40, bold: true, color: 'FFFFFF', align: 'right', rtlMode: true, fontFace: 'Tahoma' });
    for (const s of this.sections(spec)) {
      const slide = pres.addSlide();
      slide.background = { color: 'F8F9FA' };
      slide.addText(s.heading || title, { x: 0.6, y: 0.4, w: 12.1, h: 1.0, fontSize: 30, bold: true, color: '0F3460', align: 'right', rtlMode: true, fontFace: 'Tahoma' });
      const lines = [...s.bullets, ...s.paragraphs].slice(0, 8);
      if (lines.length) {
        slide.addText(lines.map((t) => ({ text: t, options: { bullet: { code: '25CF' }, breakLine: true } })), {
          x: 0.6, y: 1.6, w: 12.1, h: 5.2, fontSize: 20, color: '2C3E50', align: 'right', valign: 'top', rtlMode: true, fontFace: 'Tahoma', paraSpaceAfter: 10,
        });
      }
    }
    const out = await pres.write({ outputType: 'nodebuffer' });
    return Buffer.from(out as ArrayBuffer);
  }

  private async buildXlsx(spec: any): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.created = new Date();
    const sheets = (Array.isArray(spec.sheets) ? spec.sheets : []).slice(0, 20);
    if (!sheets.length) throw new BadRequestException('جدولی در پاسخ مدل پیدا نشد؛ دوباره تولید کنید.');
    for (const sh of sheets) {
      const ws = wb.addWorksheet(cut(sh?.name || 'Sheet', 31).replace(/[\\/?*[\]:]/g, ' ') || 'Sheet', { views: [{ rightToLeft: true }] });
      const rows = (Array.isArray(sh?.rows) ? sh.rows : []).slice(0, 5000);
      rows.forEach((r: any[], i: number) => {
        const row = ws.addRow((Array.isArray(r) ? r : []).slice(0, 60).map((v) => (typeof v === 'number' ? v : cut(v, 500))));
        if (i === 0) { row.font = { bold: true }; }
      });
      ws.columns.forEach((c) => { c.width = 18; });
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}
