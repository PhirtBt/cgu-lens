/**
 * Chargement de pdf.js dans le panneau : bibliothèque et worker sont fournis par l'extension
 * (aucun CDN). Le worker de pdf.js lit le fichier hors du fil principal.
 */
import * as pdfjs from 'pdfjs-dist';
import { extractPdf, type PdfExtraction, type PdfOptions } from '../pdf/extract';
import { MAX_DOC_BYTES } from '../shared/limits';

let configured = false;

function configure(): void {
  if (configured) return;
  pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('pdf.worker.min.mjs');
  configured = true;
}

export function readPdf(data: Uint8Array, options: PdfOptions = {}): Promise<PdfExtraction> {
  configure();
  return extractPdf(pdfjs, data, options);
}

/** Taille maximale d'un PDF relu ou choisi (au-delà : message explicite, pas d'analyse). */
export const MAX_PDF_BYTES = MAX_DOC_BYTES;

export function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function looksLikePdf(bytes: Uint8Array): boolean {
  // Signature « %PDF- » dans les 1 024 premiers octets (tolérance prévue par la norme).
  const head = String.fromCharCode(...bytes.subarray(0, 1024));
  return head.includes('%PDF-');
}
