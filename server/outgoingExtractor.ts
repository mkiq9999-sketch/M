import {
  execFile,
} from 'child_process';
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
let ocrTaskMutexQueue: Promise<void> = Promise.resolve();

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

  if (ext === '.pdf') {
    const header = buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      return { error: 'الملف لا يبدو ملف PDF صالحاً.' };
    }
    return { kind: 'pdf', ext };
  }

  if (ext === '.docx') {
    const header = buffer.subarray(0, 4);
    // PK\x03\x04 zip magic bytes for docx
    if (buffer.length < 4 || header[0] !== 0x50 || header[1] !== 0x4b || header[2] !== 0x03 || header[3] !== 0x04) {
      return { error: 'ملف Word (.docx) تالف أو غير صالح.' };
    }
    return { kind: 'docx', ext };
  }

  // Image magic bytes check
  if (ext === '.png' && (buffer.length < 8 || buffer[0] !== 0x89 || buffer[1] !== 0x50)) {
    return { error: 'ملف صورة PNG تالف أو غير صالح.' };
  }
  if ((ext === '.jpg' || ext === '.jpeg') && (buffer.length < 3 || buffer[0] !== 0xff || buffer[1] !== 0xd8)) {
    return { error: 'ملف صورة JPEG تالف أو غير صالح.' };
  }

  return { kind: 'image', ext };
}

function countMeaningfulChars(text: string): number {
  return String(text || '').replace(/[\s\-_.,/()0-9]/g, '').length;
}

function makeTempWorkDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sadeed-outgoing-'));
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // Ignore on non-POSIX
  }
  return dir;
}

function cleanupTempWorkDir(dir: string | null): void {
  if (!dir) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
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

/**
  * Serialized async FIFO mutex queue wrapping worker.recognize() across concurrent requests
  * with automatic worker reset and termination on error.
  */
async function runOfflineOcrOnImageFile(
  imagePath: string,
): Promise<{ text: string; confidence: number }> {
  let releaseQueue!: () => void;
  const nextTaskPromise = new Promise<void>((resolve) => {
    releaseQueue = resolve;
  });
  const prevQueue = ocrTaskMutexQueue;
  ocrTaskMutexQueue = nextTaskPromise;

  await prevQueue;

  try {
    const worker = await getOfflineArabicWorker();
    const { data } = await worker.recognize(imagePath);
    return {
      text: String(data?.text || '').trim(),
      confidence: typeof data?.confidence === 'number' ? Math.round(data.confidence) : 0,
    };
  } catch (err) {
    // Reset cached worker so next request initializes a fresh worker instance
    if (cachedOcrWorker) {
      const oldWorkerPromise = cachedOcrWorker;
      cachedOcrWorker = null;
      try {
        const w = await oldWorkerPromise;
        await w.terminate();
      } catch {
        // Ignore termination error on broken worker
      }
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`فشل التعرف الضوئي (OCR) محلياً: ${msg}`);
  } finally {
    releaseQueue();
  }
}

async function extractPdfTextPages(
  buffer: Buffer,
): Promise<{ pages: ExtractedPageText[]; totalPages: number }> {
  try {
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
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`تعذّر قراءة ملف PDF: ${msg}`);
  }
}

async function rasterizePdfPageToPng(
  pdfPath: string,
  pageNumber: number,
  outPngPath: string,
): Promise<void> {
  try {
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
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`تعذّر تحويل صفحة PDF رقم (${pageNumber}) إلى صورة عبر Ghostscript: ${msg}`);
  }
}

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
      try {
        const extracted = await mammoth.extractRawText({ buffer });
        const text = String(extracted.value || '').trim();
        const pages: ExtractedPageText[] = [{ pageNumber: 1, text, method: 'text' }];
        return analyzeOfficialLetterText(pages, safeName, 'docx_text', Date.now() - startMs);
      } catch (docxErr) {
        const msg = docxErr instanceof Error ? docxErr.message : String(docxErr);
        throw new Error(`تعذّر استخراج النص من ملف Word (.docx): ${msg}`);
      }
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
