/**
 * Extraction du texte d'un PDF avec pdf.js, entièrement en local (aucun CDN, aucun service
 * externe). Pas de reconnaissance de caractères (OCR) : un PDF scanné est signalé comme tel.
 */
import type * as PdfJsModule from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { MAX_ANALYZED_CHARS, type RawBlock } from '../analyzer/text';

export type PdfJs = Pick<typeof PdfJsModule, 'getDocument' | 'PermissionFlag'>;

export type PdfError = 'pdf-password' | 'pdf-protected' | 'pdf-no-text-layer' | 'pdf-invalid';

export interface PdfExtractionOk {
  ok: true;
  blocks: RawBlock[];
  pageCount: number;
  pagesRead: number;
  /** Pages lues sans texte exploitable (images seules). */
  pagesWithoutText: number[];
  /** Lecture arrêtée avant la fin (limite de pages ou de caractères). */
  truncated: boolean;
  title?: string;
}

export interface PdfExtractionError {
  ok: false;
  error: PdfError;
  /** Mot de passe fourni mais refusé. */
  wrongPassword?: boolean;
  pageCount?: number;
}

export type PdfExtraction = PdfExtractionOk | PdfExtractionError;

export interface PdfOptions {
  password?: string;
  maxPages?: number;
  maxChars?: number;
  onProgress?: (page: number, total: number) => void;
}

/** Au-delà, la lecture s'arrête et l'analyse est signalée comme partielle. */
export const MAX_PDF_PAGES = 400;
/** En dessous de ce nombre de caractères non blancs, une page est considérée sans texte. */
export const MIN_CHARS_PER_PAGE = 40;

interface Line {
  text: string;
  y: number;
  height: number;
}

function isTextItem(item: object): item is TextItem {
  return 'str' in item;
}

function nonSpaceLength(text: string): number {
  return text.replace(/\s+/g, '').length;
}

/** Regroupe les fragments de texte d'une page en lignes puis en paragraphes. */
export function pageBlocks(items: readonly object[], page: number): RawBlock[] {
  const lines: Line[] = [];
  let current: Line | null = null;
  for (const item of items) {
    if (!isTextItem(item)) continue;
    // Les fragments vides ne servent qu'à marquer une fin de ligne : leur position est
    // souvent celle de la ligne suivante, on l'ignore.
    if (item.str.length > 0) {
      const transform: readonly unknown[] = item.transform;
      const y = Number(transform[5] ?? 0);
      const height = Math.abs(item.height) || Math.abs(Number(transform[3] ?? 0)) || 10;
      current ??= { text: '', y, height };
      current.text += item.str;
      if (item.str.trim().length > 0) current.height = Math.max(current.height, height);
    }
    if (item.hasEOL && current) {
      lines.push(current);
      current = null;
    }
  }
  if (current) lines.push(current);

  const blocks: RawBlock[] = [];
  let paragraph: string[] = [];
  let previous: Line | null = null;
  const flush = () => {
    const text = paragraph.join(' ').replace(/\s+/g, ' ').trim();
    if (text.length > 0) blocks.push({ text, page });
    paragraph = [];
  };
  for (const line of lines) {
    const text = line.text.trim();
    if (text.length === 0) {
      flush();
      previous = line;
      continue;
    }
    if (previous) {
      const gap = Math.abs(previous.y - line.y);
      const tallest = Math.max(previous.height, line.height);
      // Nouveau paragraphe : grand interligne, ou changement de taille de police (titre).
      if (gap > 1.8 * tallest || Math.abs(previous.height - line.height) > 0.15 * tallest) flush();
    }
    paragraph.push(text);
    previous = line;
  }
  flush();
  return blocks;
}

function errorName(error: unknown): string {
  return typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
}

function errorCode(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? Number(error.code)
    : undefined;
}

export async function extractPdf(
  pdfjs: PdfJs,
  data: Uint8Array,
  options: PdfOptions = {},
): Promise<PdfExtraction> {
  const maxPages = options.maxPages ?? MAX_PDF_PAGES;
  const maxChars = options.maxChars ?? MAX_ANALYZED_CHARS;
  const params: Parameters<PdfJs['getDocument']>[0] = {
    // Copie : pdf.js transfère le tampon au worker.
    data: data.slice(),
    useWorkerFetch: false,
    useSystemFonts: false,
    disableFontFace: true,
    useWasm: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    enableXfa: false,
    stopAtErrors: false,
    disableAutoFetch: true,
    disableStream: true,
    disableRange: true,
    verbosity: 0,
  };
  if (options.password !== undefined) params.password = options.password;

  const task = pdfjs.getDocument(params);
  let pdf: Awaited<typeof task.promise>;
  try {
    pdf = await task.promise;
  } catch (error) {
    await task.destroy();
    if (errorName(error) === 'PasswordException') {
      return { ok: false, error: 'pdf-password', wrongPassword: errorCode(error) === 2 };
    }
    return { ok: false, error: 'pdf-invalid' };
  }

  try {
    const pageCount = pdf.numPages;
    const permissions = await pdf.getPermissions();
    if (
      permissions !== null &&
      !permissions.has(pdfjs.PermissionFlag.COPY) &&
      !permissions.has(pdfjs.PermissionFlag.COPY_FOR_ACCESSIBILITY)
    ) {
      return { ok: false, error: 'pdf-protected', pageCount };
    }

    const blocks: RawBlock[] = [];
    const pagesWithoutText: number[] = [];
    let chars = 0;
    let pagesRead = 0;
    let truncated = false;
    const last = Math.min(pageCount, maxPages);
    for (let number = 1; number <= last; number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      page.cleanup();
      const pageResult = pageBlocks(content.items, number);
      const pageChars = pageResult.reduce((sum, block) => sum + nonSpaceLength(block.text), 0);
      if (pageChars < MIN_CHARS_PER_PAGE) pagesWithoutText.push(number);
      blocks.push(...pageResult);
      pagesRead = number;
      chars += pageResult.reduce((sum, block) => sum + block.text.length + 1, 0);
      options.onProgress?.(number, last);
      if (chars > maxChars) {
        truncated = number < pageCount;
        break;
      }
    }
    if (pageCount > maxPages) truncated = true;

    if (pagesWithoutText.length === pagesRead) {
      return { ok: false, error: 'pdf-no-text-layer', pageCount };
    }
    const result: PdfExtractionOk = {
      ok: true,
      blocks,
      pageCount,
      pagesRead,
      pagesWithoutText,
      truncated,
    };
    const metadata = await pdf.getMetadata().catch(() => null);
    const info = metadata?.info as { Title?: unknown } | undefined;
    if (typeof info?.Title === 'string' && info.Title.trim().length > 0)
      result.title = info.Title.trim();
    return result;
  } finally {
    // Libère le document et arrête le worker de pdf.js.
    await task.destroy();
  }
}
