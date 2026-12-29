import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import mammoth from 'mammoth';
import { createWorker, type Worker as TesseractWorker } from 'tesseract.js';
import {
  analyzeOfficialLetterText,
  type ExtractedPageText,
  type OutgoingAnalysisResult,
  type OutgoingExtractionMethod,
} from '../src/lib/outgoingActionParser.ts';

const execFileAsync = promisify(execFile);

export const MAX_OUTGOING_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_PDF_PAGES = 20;
const MAX_OCR_PAGES = 8;
const MIN_EMBEDDED_CHARS_PER_PAGE = 25;

const LOCAL_ARA_LANG_DIR = path.resolve(
  process.cwd(),
  'node_modules/@tesseract.js-data/ara/4.0.0_best_int',
);
const LOCAL_ARA_FILE = path.join(LOCAL_ARA_LANG_DIR, 'ara.traineddata.gz');

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.bmp',
  '.tif',
  '.tiff',
]);

let cachedOcrWorker: Promise<TesseractWorker> | null = null;

export interface ExternalBinariesStatus {
  convert: boolean;
  gs: boolean;
  missing: string[];
  checkedAt: string;
}

let cachedBinariesStatus: ExternalBinariesStatus | null = null;

async function hasBinary(bin: string): Promise<boolean> {
  try {
    await execFileAsync(bin, ['--version'], { timeout: 5_000, maxBuffer: 256 * 1024 });
    return true;
  } catch {
    return false;
  }
}

export async function checkExternalBinaries(force = false): Promise<ExternalBinariesStatus> {
  if (cachedBinariesStatus && !force) return cachedBinariesStatus;
  const [convertOk, gsOk] = await Promise.all([hasBinary('convert'), hasBinary('gs')]);
  const missing: string[] = [];
  if (!convertOk) missing.push('convert (ImageMagick)');
  if (!gsOk) missing.push('gs (Ghostscript)');
  cachedBinariesStatus = {
    convert: convertOk,
    gs: gsOk,
    missing,
    checkedAt: new Date().toISOString(),
  };
  if (missing.length > 0) {
    console.warn(
      `[outgoingExtractor] Missing external binary(ies): ${missing.join(', ')}. POST /api/outgoing/analyze will return 503.`,
    );
  }
  return cachedBinariesStatus;
}

export function getMissingOutgoingBinariesMessage(status: ExternalBinariesStatus): string | null {
  if (status.missing.length === 0) return null;
  return `خدمة تحليل الكتب الصادرة غير متاحة مؤقتاً لأن الأداة المطلوبة غير مثبّتة على الخادم: ${status.missing.join('، ')}.`;
}

async function getOfflineArabicWorker(): Promise<TesseractWorker> {
  if (!fs.existsSync(LOCAL_ARA_FILE)) {
    throw new Error('ملفات اللغة العربية المحلية للتعرف الضوئي (ara.traineddata.gz) غير متوفرة على الخادم.');
  }
  if (!cachedOcrWorker) {
    cachedOcrWorker = createWorker('ara', 1, {
      langPath: LOCAL_ARA_LANG_DIR,
      cacheMethod: 'none',
      gzip: true,
      logger: () => {
        // Silence noisy stdout progress logs
      },
      errorHandler: (err) => {
        // Prevent tesseract.js from throwing an uncaughtException inside onMessage;
        // the pending recognize() promise is already rejected by the worker.
        console.warn(
          '[outgoingExtractor] OCR worker rejected:',
          err instanceof Error ? err.message : String(err),
        );
      },
    }).catch((err) => {
      cachedOcrWorker = null;
      throw err;
    });
  }
  return cachedOcrWorker;
}

export function detectFileKind(
  fileName: string,
  buffer: Buffer,
): { kind: 'pdf' | 'docx' | 'doc' | 'image'; ext: string } | { error: string } {
  const safeName = path.basename(String(fileName || '').trim());
  const ext = path.extname(safeName).toLowerCase();

  if (ext === '.doc') {
    return {
      error:
        'ملفات Word القديمة بصيغة (.doc) غير مدعومة محلياً. يرجى حفظ الملف بصيغة (.docx) أو تصديره كـ PDF وإعادة إرفاقه.',
    };
  }

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      error:
        'صيغة الملف غير مدعومة. الصيغ المقبولة: PDF وWord (.docx) والصور (PNG, JPG, WEBP, BMP, TIFF).',
    };
  }

  if (buffer.length === 0) {
    return { error: 'الملف المرفق فارغ.' };
  }
  if (buffer.length > MAX_OUTGOING_FILE_BYTES) {
    return { error: 'حجم الملف يتجاوز الحد المسموح به (15 ميجابايت).' };
  }

  // Magic byte validation to reject spoofed extensions
  if (ext === '.pdf') {
    const header = buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      return { error: 'الملف لا يبدو ملف PDF صالحاً.' };
    }
    return { kind: 'pdf', ext };
  }

  if (ext === '.docx') {
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07);
    if (!isZip) {
      return { error: 'الملف لا يبدو مستند Word (.docx) صالحاً.' };
    }
    return { kind: 'docx', ext };
  }

  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isJpg =
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  const isBmp =
    buffer.length >= 2 &&
    buffer[0] === 0x42 &&
    buffer[1] === 0x4d;
  const isTiff =
    buffer.length >= 4 &&
    ((buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00) ||
      (buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a));

  if (!isPng && !isJpg && !isWebp && !isBmp && !isTiff) {
    return { error: 'الملف لا يبدو صورة صالحة.' };
  }

  return { kind: 'image', ext };
}

function countMeaningfulChars(text: string): number {
  const matches = String(text || '').match(/[\p{L}\p{N}]/gu);
  return matches ? matches.length : 0;
}

function makeTempWorkDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sadeed-outgoing-'));
}

function cleanupTempWorkDir(dir: string | null): void {
  if (!dir) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors on already-removed temp dir
  }
}

async function preprocessImageForArabicOcr(
  inputPath: string,
  outputPath: string,
): Promise<string> {
  try {
    await execFileAsync(
      'convert',
      [
        inputPath,
        '-colorspace',
        'Gray',
        '-normalize',
        '-sharpen',
        '0x1.0',
        outputPath,
      ],
      { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 },
    );
    if (fs.existsSync(outputPath)) {
      return outputPath;
    }
  } catch {
    // ImageMagick optional; fall back cleanly to original image path
  }
  return inputPath;
}

async function runOfflineOcrOnImageFile(
  imagePath: string,
): Promise<{ text: string; confidence: number }> {
  const worker = await getOfflineArabicWorker();
  const { data } = await worker.recognize(imagePath);
  return {
    text: String(data?.text || '').trim(),
    confidence: typeof data?.confidence === 'number' ? Math.round(data.confidence) : 0,
  };
}

async function extractPdfTextPages(
  buffer: Buffer,
): Promise<{ pages: ExtractedPageText[]; totalPages: number }> {
  // Dynamic import keeps legacy build cleanly typed in Node ESM
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  try {
    const totalPages = Math.min(pdfDoc.numPages, MAX_PDF_PAGES);
    const pages: ExtractedPageText[] = [];

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();

      // Reconstruct reading order by grouping text items sharing the same Y baseline
      const rows = new Map<number, Array<{ x: number; str: string }>>();
      for (const rawItem of textContent.items) {
        const item = rawItem as { str?: string; transform?: number[] };
        if (!item || typeof item.str !== 'string') continue;
        const cleanStr = item.str.trim();
        if (!cleanStr) continue;
        const x = Array.isArray(item.transform) ? item.transform[4] : 0;
        const y = Array.isArray(item.transform) ? Math.round(item.transform[5] / 4) * 4 : 0;
        if (!rows.has(y)) rows.set(y, []);
        rows.get(y)!.push({ x, str: cleanStr });
      }

      const sortedRows = Array.from(rows.entries()).sort((a, b) => b[0] - a[0]);
      const lineTexts = sortedRows.map(([, cells]) => {
        // Right-to-left line reconstruction for Arabic documents
        const hasArabic = cells.some((c) => /[\u0600-\u06FF]/.test(c.str));
        const ordered = cells
          .slice()
          .sort((a, b) => (hasArabic ? b.x - a.x : a.x - b.x));
        return ordered.map((c) => c.str).join(' ');
      });

      pages.push({
        pageNumber: pageNum,
        text: lineTexts.join('\n').trim(),
        method: 'text',
      });
    }

    return { pages, totalPages: pdfDoc.numPages };
  } finally {
    await loadingTask.destroy();
  }
}

async function rasterizePdfPageToPng(
  pdfPath: string,
  pageNumber: number,
  outPngPath: string,
): Promise<void> {
  await execFileAsync(
    'gs',
    [
      '-dSAFER',
      '-dBATCH',
      '-dNOPAUSE',
      '-dQUIET',
      '-sDEVICE=pnggray',
      '-r220',
      `-dFirstPage=${pageNumber}`,
      `-dLastPage=${pageNumber}`,
      `-sOutputFile=${outPngPath}`,
      pdfPath,
    ],
    { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 },
  );
}

/**
 * Fully local, zero-AI, zero-network document text extraction & analysis.
 */
export async function extractAndAnalyzeOutgoingDocument(
  fileName: string,
  buffer: Buffer,
): Promise<OutgoingAnalysisResult> {
  const startMs = Date.now();
  const safeName = path.basename(String(fileName || 'document').trim()).slice(0, 180);
  const kindInfo = detectFileKind(safeName, buffer);
  if ('error' in kindInfo) {
    throw new Error(kindInfo.error);
  }

  let tempDir: string | null = null;

  try {
    if (kindInfo.kind === 'docx') {
      const extracted = await mammoth.extractRawText({ buffer });
      const text = String(extracted.value || '').trim();
      const pages: ExtractedPageText[] = [{ pageNumber: 1, text, method: 'text' }];
      return analyzeOfficialLetterText(pages, safeName, 'docx_text', Date.now() - startMs);
    }

    if (kindInfo.kind === 'image') {
      tempDir = makeTempWorkDir();
      const inputPath = path.join(tempDir, `input${kindInfo.ext}`);
      const prepPath = path.join(tempDir, 'preprocessed.png');
      fs.writeFileSync(inputPath, buffer, { mode: 0o600 });

      const targetPath = await preprocessImageForArabicOcr(inputPath, prepPath);
      const ocr = await runOfflineOcrOnImageFile(targetPath);
      const pages: ExtractedPageText[] = [
        {
          pageNumber: 1,
          text: ocr.text,
          method: 'ocr',
          ocrConfidence: ocr.confidence,
        },
      ];
      return analyzeOfficialLetterText(pages, safeName, 'image_ocr', Date.now() - startMs);
    }

    // PDF: first extract embedded text directly, then run local OCR ONLY on scanned/empty pages
    const { pages: textPages, totalPages } = await extractPdfTextPages(buffer);
    const scannedPageIndices: number[] = [];

    textPages.forEach((p, idx) => {
      if (countMeaningfulChars(p.text) < MIN_EMBEDDED_CHARS_PER_PAGE) {
        scannedPageIndices.push(idx);
      }
    });

    if (scannedPageIndices.length === 0) {
      return analyzeOfficialLetterText(textPages, safeName, 'pdf_text', Date.now() - startMs);
    }

    // Rasterize scanned pages locally via Ghostscript and OCR them with offline Arabic traineddata
    tempDir = makeTempWorkDir();
    const pdfPath = path.join(tempDir, 'input.pdf');
    fs.writeFileSync(pdfPath, buffer, { mode: 0o600 });

    const ocrLimitIndices = scannedPageIndices.slice(0, MAX_OCR_PAGES);
    const mergedPages = textPages.slice();

    for (const idx of ocrLimitIndices) {
      const pageNumber = mergedPages[idx].pageNumber;
      const pngPath = path.join(tempDir, `page-${pageNumber}.png`);
      await rasterizePdfPageToPng(pdfPath, pageNumber, pngPath);
      if (fs.existsSync(pngPath)) {
        const ocr = await runOfflineOcrOnImageFile(pngPath);
        mergedPages[idx] = {
          pageNumber,
          text: ocr.text,
          method: 'ocr',
          ocrConfidence: ocr.confidence,
        };
      }
    }

    const usedText = mergedPages.some((p) => p.method === 'text' && countMeaningfulChars(p.text) >= MIN_EMBEDDED_CHARS_PER_PAGE);
    const usedOcr = mergedPages.some((p) => p.method === 'ocr');
    const method: OutgoingExtractionMethod =
      usedText && usedOcr ? 'mixed' : usedOcr ? 'pdf_ocr' : 'pdf_text';

    const result = analyzeOfficialLetterText(mergedPages, safeName, method, Date.now() - startMs);
    if (totalPages > MAX_PDF_PAGES) {
      result.warnings.push(`يحتوي الملف على (${totalPages}) صفحة؛ تم تحليل أول (${MAX_PDF_PAGES}) صفحة محلياً.`);
    }
    if (scannedPageIndices.length > MAX_OCR_PAGES) {
      result.warnings.push(`تم تطبيق OCR المحلي على أول (${MAX_OCR_PAGES}) صفحات ممسوحة ضوئياً.`);
    }
    return result;
  } finally {
    cleanupTempWorkDir(tempDir);
  }
}

export async function terminateOfflineOcrWorker(): Promise<void> {
  if (!cachedOcrWorker) return;
  try {
    const worker = await cachedOcrWorker;
    await worker.terminate();
  } catch {
    // Ignore teardown errors
  } finally {
    cachedOcrWorker = null;
  }
}
