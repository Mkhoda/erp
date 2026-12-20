import * as fs from 'fs';
import * as path from 'path';

/**
 * Text for pdfkit. Persian/Arabic text is passed through unchanged: pdfkit lays text out
 * with fontkit, which joins the letters (initial/medial/final forms) and orders right-to-left
 * runs visually by itself. Reshaping or reversing the string here would apply both twice and
 * draw the letters garbled, so this must stay a plain pass-through.
 */
export function fa(text: string | number | null | undefined): string {
  return text == null ? '' : String(text);
}

const FONT_CANDIDATES = [
  path.join(process.cwd(), 'apps/frontend/public/fonts/ttf/IRANSansWeb.ttf'),
  path.join(process.cwd(), '../frontend/public/fonts/ttf/IRANSansWeb.ttf'),
  path.join(__dirname, '../../../../../frontend/public/fonts/ttf/IRANSansWeb.ttf'),
];

export function findPersianFont(): string | null {
  for (const p of FONT_CANDIDATES) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  return null;
}
